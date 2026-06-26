export type Platform = "facebook" | "tiktok" | "youtube";
export const metaGraphVersion = Deno.env.get("CTZ_META_GRAPH_VERSION") || "v23.0";

export const providerConfig = {
  facebook: {
    authorizeUrl: `https://www.facebook.com/${metaGraphVersion}/dialog/oauth`,
    tokenUrl: `https://graph.facebook.com/${metaGraphVersion}/oauth/access_token`,
    scopes: ["pages_show_list", "pages_read_engagement", "pages_manage_posts"],
  },
  tiktok: {
    authorizeUrl: "https://www.tiktok.com/v2/auth/authorize/",
    tokenUrl: "https://open.tiktokapis.com/v2/oauth/token/",
    scopes: ["user.info.basic", "video.publish", "video.upload"],
  },
  youtube: {
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    scopes: ["https://www.googleapis.com/auth/youtube.upload", "https://www.googleapis.com/auth/youtube.readonly"],
  },
} as const;

export function providerSecrets(platform: Platform) {
  if (platform === "facebook") {
    return { clientId: Deno.env.get("CTZ_META_APP_ID"), clientSecret: Deno.env.get("CTZ_META_APP_SECRET") };
  }
  if (platform === "tiktok") {
    return { clientId: Deno.env.get("CTZ_TIKTOK_CLIENT_KEY"), clientSecret: Deno.env.get("CTZ_TIKTOK_CLIENT_SECRET") };
  }
  return { clientId: Deno.env.get("CTZ_GOOGLE_CLIENT_ID"), clientSecret: Deno.env.get("CTZ_GOOGLE_CLIENT_SECRET") };
}

export function oauthCallbackUrl(platform: Platform) {
  const publicUrl = Deno.env.get("CTZ_SUPABASE_PUBLIC_URL") ||
    Deno.env.get("SUPABASE_PUBLIC_URL") ||
    Deno.env.get("SUPABASE_URL");
  return `${publicUrl}/functions/v1/ctz-oauth/${platform}/callback`;
}

export function buildAuthorizeUrl(platform: Platform, state: string, codeChallenge?: string) {
  const provider = providerConfig[platform];
  const secrets = providerSecrets(platform);
  if (!secrets.clientId) throw new Error(`${platform.toUpperCase()}_CLIENT_ID_MISSING`);
  const params = new URLSearchParams({
    client_id: secrets.clientId,
    redirect_uri: oauthCallbackUrl(platform),
    response_type: "code",
    state,
  });
  if (platform === "facebook") params.set("scope", provider.scopes.join(","));
  if (platform === "tiktok") {
    params.set("client_key", secrets.clientId);
    params.delete("client_id");
    params.set("scope", provider.scopes.join(","));
  }
  if (platform === "youtube") {
    params.set("scope", provider.scopes.join(" "));
    params.set("access_type", "offline");
    params.set("prompt", "consent");
  }
  if (codeChallenge && platform !== "facebook") {
    params.set("code_challenge", codeChallenge);
    params.set("code_challenge_method", "S256");
  }
  return `${provider.authorizeUrl}?${params}`;
}

export async function exchangeCode(platform: Platform, code: string, codeVerifier?: string) {
  const provider = providerConfig[platform];
  const secrets = providerSecrets(platform);
  if (!secrets.clientId || !secrets.clientSecret) throw new Error(`${platform.toUpperCase()}_APP_SECRETS_MISSING`);
  const body = new URLSearchParams({
    code,
    redirect_uri: oauthCallbackUrl(platform),
    grant_type: "authorization_code",
  });
  if (platform === "tiktok") body.set("client_key", secrets.clientId);
  else body.set("client_id", secrets.clientId);
  body.set("client_secret", secrets.clientSecret);
  if (codeVerifier) body.set("code_verifier", codeVerifier);
  const response = await fetch(provider.tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const payload = await response.json();
  if (!response.ok || payload.error) throw new Error(`TOKEN_EXCHANGE_FAILED:${JSON.stringify(payload)}`);
  return payload;
}

export async function discoverAccounts(platform: Platform, token: Record<string, unknown>) {
  const accessToken = String(token.access_token || "");
  if (platform === "facebook") {
    const response = await fetch(`https://graph.facebook.com/${metaGraphVersion}/me/accounts?fields=id,name,access_token,tasks&access_token=${encodeURIComponent(accessToken)}`);
    const payload = await response.json();
    if (!response.ok) throw new Error(`FACEBOOK_ACCOUNT_DISCOVERY_FAILED:${JSON.stringify(payload)}`);
    return (payload.data || []).map((page: Record<string, unknown>) => ({
      externalId: page.id,
      displayName: page.name,
      accountType: "page",
      accessToken: page.access_token,
      scopes: page.tasks || [],
      metadata: { tasks: page.tasks || [] },
    }));
  }
  if (platform === "tiktok") {
    const response = await fetch("https://open.tiktokapis.com/v2/user/info/?fields=open_id,union_id,avatar_url,display_name", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const payload = await response.json();
    if (!response.ok || payload.error?.code !== "ok") throw new Error(`TIKTOK_ACCOUNT_DISCOVERY_FAILED:${JSON.stringify(payload)}`);
    const user = payload.data.user;
    return [{
      externalId: user.open_id,
      displayName: user.display_name,
      accountType: "creator",
      accessToken,
      scopes: String(token.scope || "").split(","),
      metadata: { unionId: user.union_id, avatarUrl: user.avatar_url },
    }];
  }
  const response = await fetch("https://www.googleapis.com/youtube/v3/channels?part=id,snippet&mine=true", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(`YOUTUBE_ACCOUNT_DISCOVERY_FAILED:${JSON.stringify(payload)}`);
  return (payload.items || []).map((channel: Record<string, any>) => ({
    externalId: channel.id,
    displayName: channel.snippet.title,
    accountType: "channel",
    accessToken,
    scopes: providerConfig.youtube.scopes,
    metadata: { thumbnail: channel.snippet.thumbnails?.default?.url },
  }));
}
