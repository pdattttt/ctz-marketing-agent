import { corsHeaders, json } from "../_shared/cors.ts";
import { encryptTokenPayload, pkceChallenge, sha256 } from "../_shared/crypto.ts";
import {
  buildAuthorizeUrl,
  discoverAccounts,
  exchangeCode,
  Platform,
  providerConfig,
} from "../_shared/providers.ts";
import { adminClient, requireUser } from "../_shared/supabase.ts";

function route(req: Request) {
  const parts = new URL(req.url).pathname.split("/").filter(Boolean);
  const functionIndex = parts.indexOf("ctz-oauth");
  return {
    platform: parts[functionIndex + 1] as Platform,
    action: parts[functionIndex + 2] || "",
  };
}

function isPlatform(value: string): value is Platform {
  return ["facebook", "tiktok", "youtube"].includes(value);
}

async function requireAdminProfile(admin: ReturnType<typeof adminClient>, req: Request) {
  const user = await requireUser(req);
  const { data: profile, error } = await admin
    .from("ctz_profiles")
    .select("role,active")
    .eq("user_id", user.id)
    .eq("active", true)
    .maybeSingle();
  if (error) throw new Error(`PROFILE_LOOKUP_FAILED:${error.message}`);
  if (profile?.role !== "admin") {
    throw new Error(`ADMIN_REQUIRED:${profile?.role || "missing_profile"}`);
  }
  return user;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const admin = adminClient();
  try {
    const { platform, action } = route(req);
    if (!isPlatform(platform)) return json({ error: "UNSUPPORTED_PLATFORM" }, 400);

    if (action === "start" && req.method === "GET") {
      const user = await requireAdminProfile(admin, req);
      const appOrigin = Deno.env.get("CTZ_APP_ORIGIN")!;
      const requestedRedirect = new URL(req.url).searchParams.get("redirect_to");
      const redirectTo = requestedRedirect && new URL(requestedRedirect).origin === new URL(appOrigin).origin
        ? requestedRedirect
        : `${appOrigin}/?oauth=${platform}`;
      const state = crypto.randomUUID();
      const verifier = crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", "");
      const challenge = await pkceChallenge(verifier);
      const { error } = await admin.from("ctz_oauth_states").insert({
        state_hash: await sha256(state),
        platform,
        user_id: user.id,
        redirect_to: redirectTo,
        code_verifier: verifier,
        expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
      });
      if (error) throw error;
      return json({ authorizeUrl: buildAuthorizeUrl(platform, state, challenge) });
    }

    if (action === "callback" && req.method === "GET") {
      const url = new URL(req.url);
      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      if (!code || !state) return json({ error: "OAUTH_CALLBACK_INVALID" }, 400);
      const stateHash = await sha256(state);
      const { data: oauthState, error: stateError } = await admin
        .from("ctz_oauth_states")
        .delete()
        .eq("state_hash", stateHash)
        .gt("expires_at", new Date().toISOString())
        .select()
        .single();
      if (stateError || !oauthState) return json({ error: "OAUTH_STATE_INVALID_OR_EXPIRED" }, 400);

      const token = await exchangeCode(platform, code, oauthState.code_verifier || undefined);
      const accounts = await discoverAccounts(platform, token);
      for (const account of accounts) {
        const expiresIn = Number(token.expires_in || 3600);
        const requiredScopes = [...providerConfig[platform].scopes];
        const grantedScopes = account.scopes || [];
        const missingScopes = requiredScopes.filter((scope) => !grantedScopes.includes(scope));
        const { data: socialAccount, error: accountError } = await admin
          .from("ctz_social_accounts")
          .upsert({
            platform,
            external_account_id: account.externalId,
            display_name: account.displayName,
            account_type: account.accountType,
            status: missingScopes.length ? "missing_permission" : "connected",
            granted_scopes: grantedScopes,
            missing_scopes: missingScopes,
            token_expires_at: new Date(Date.now() + expiresIn * 1000).toISOString(),
            provider_metadata: account.metadata,
            connected_by: oauthState.user_id,
            connected_at: new Date().toISOString(),
          }, { onConflict: "platform,external_account_id" })
          .select()
          .single();
        if (accountError) throw accountError;

        const encryptedPayload = await encryptTokenPayload({
          ...token,
          access_token: account.accessToken || token.access_token,
        });
        const { data: tokenSecretId, error: secretError } = await admin.rpc("ctz_store_social_token", {
          p_social_account_id: socialAccount.id,
          p_encrypted_payload: encryptedPayload,
        });
        if (secretError) throw secretError;
        await admin.from("ctz_social_accounts").update({ token_secret_id: tokenSecretId }).eq("id", socialAccount.id);
      }
      return Response.redirect(`${oauthState.redirect_to}${oauthState.redirect_to.includes("?") ? "&" : "?"}oauth=${platform}&status=connected`, 302);
    }

    if (action === "disconnect" && req.method === "POST") {
      const user = await requireUser(req);
      const body = await req.json();
      const { data: profile } = await admin.from("ctz_profiles").select("role").eq("user_id", user.id).single();
      if (profile?.role !== "admin") return json({ error: "ADMIN_REQUIRED" }, 403);
      const { error } = await admin.from("ctz_social_accounts")
        .update({ status: "disconnected", token_secret_id: null, token_expires_at: null })
        .eq("id", body.socialAccountId)
        .eq("platform", platform);
      if (error) throw error;
      await admin.rpc("ctz_delete_social_token", { p_social_account_id: body.socialAccountId });
      return json({ disconnected: true });
    }

    return json({ error: "NOT_FOUND" }, 404);
  } catch (error) {
    console.error("ctz-oauth", error instanceof Error ? error.message : error);
    const message = error instanceof Error ? error.message : "UNKNOWN_ERROR";
    if (message === "AUTH_REQUIRED") return json({ error: message }, 401);
    if (message.startsWith("ADMIN_REQUIRED")) return json({ error: "ADMIN_REQUIRED", detail: message }, 403);
    if (message.includes("_CLIENT_ID_MISSING") || message.includes("_APP_SECRETS_MISSING")) return json({ error: message }, 409);
    if (message.startsWith("PROFILE_LOOKUP_FAILED")) return json({ error: "PROFILE_LOOKUP_FAILED", detail: message }, 500);
    return json({ error: "OAUTH_OPERATION_FAILED", detail: message }, 500);
  }
});
