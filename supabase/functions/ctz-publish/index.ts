import { corsHeaders, json } from "../_shared/cors.ts";
import { decryptTokenPayload } from "../_shared/crypto.ts";
import { metaGraphVersion } from "../_shared/providers.ts";
import { adminClient, requireUser } from "../_shared/supabase.ts";

async function publishFacebook(account: any, token: any, campaign: any, mediaUrl: string, mediaType: string) {
  const accessToken = token.access_token;
  if (mediaType === "image") {
    const response = await fetch(`https://graph.facebook.com/${metaGraphVersion}/${account.external_account_id}/photos`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: mediaUrl, caption: campaign.content_payload.caption, access_token: accessToken }),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(`FACEBOOK_PUBLISH_FAILED:${JSON.stringify(payload)}`);
    return { externalId: payload.post_id || payload.id };
  }
  const startResponse = await fetch(`https://graph.facebook.com/${metaGraphVersion}/${account.external_account_id}/video_reels`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ upload_phase: "start", access_token: accessToken }),
  });
  const startPayload = await startResponse.json();
  if (!startResponse.ok || !startPayload.video_id) throw new Error(`FACEBOOK_REEL_START_FAILED:${JSON.stringify(startPayload)}`);
  const uploadResponse = await fetch(`https://rupload.facebook.com/video-upload/${metaGraphVersion}/${startPayload.video_id}`, {
    method: "POST",
    headers: { Authorization: `OAuth ${accessToken}`, file_url: mediaUrl },
  });
  const uploadPayload = await uploadResponse.json();
  if (!uploadResponse.ok || uploadPayload.success === false) throw new Error(`FACEBOOK_REEL_UPLOAD_FAILED:${JSON.stringify(uploadPayload)}`);
  const finishResponse = await fetch(`https://graph.facebook.com/${metaGraphVersion}/${account.external_account_id}/video_reels`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      upload_phase: "finish",
      video_id: startPayload.video_id,
      video_state: "PUBLISHED",
      description: campaign.content_payload.caption,
      access_token: accessToken,
    }),
  });
  const finishPayload = await finishResponse.json();
  if (!finishResponse.ok || finishPayload.success === false) throw new Error(`FACEBOOK_REEL_FINISH_FAILED:${JSON.stringify(finishPayload)}`);
  return { externalId: startPayload.video_id };
}

async function publishTikTok(token: any, campaign: any, mediaUrl: string, asset: any, visibility: string) {
  const creatorResponse = await fetch("https://open.tiktokapis.com/v2/post/publish/creator_info/query/", {
    method: "POST",
    headers: { Authorization: `Bearer ${token.access_token}`, "Content-Type": "application/json; charset=UTF-8" },
  });
  const creatorPayload = await creatorResponse.json();
  if (!creatorResponse.ok || creatorPayload.error?.code !== "ok") {
    throw new Error(`TIKTOK_CREATOR_INFO_FAILED:${JSON.stringify(creatorPayload)}`);
  }
  const privacyOptions = creatorPayload.data?.privacy_level_options || ["SELF_ONLY"];
  const requestedPrivacy = visibility === "public" ? "PUBLIC_TO_EVERYONE" : "SELF_ONLY";
  const privacyLevel = privacyOptions.includes(requestedPrivacy) ? requestedPrivacy : "SELF_ONLY";
  const mediaType = asset.asset_type;
  const endpoint = mediaType === "image"
    ? "https://open.tiktokapis.com/v2/post/publish/content/init/"
    : "https://open.tiktokapis.com/v2/post/publish/video/init/";
  let mediaBytes: ArrayBuffer | null = null;
  if (mediaType === "video") {
    const mediaResponse = await fetch(mediaUrl);
    if (!mediaResponse.ok) throw new Error("TIKTOK_MEDIA_DOWNLOAD_FAILED");
    mediaBytes = await mediaResponse.arrayBuffer();
  }
  const body = mediaType === "image"
    ? {
        post_info: {
          title: campaign.title,
          description: campaign.content_payload.caption,
          privacy_level: privacyLevel,
          disable_comment: false,
          auto_add_music: true,
          brand_content_toggle: false,
          brand_organic_toggle: true,
        },
        source_info: { source: "PULL_FROM_URL", photo_images: [mediaUrl], photo_cover_index: 0 },
        post_mode: "DIRECT_POST",
        media_type: "PHOTO",
      }
    : {
        post_info: {
          title: campaign.content_payload.caption,
          privacy_level: privacyLevel,
          disable_duet: false,
          disable_comment: false,
          disable_stitch: false,
          brand_content_toggle: false,
          brand_organic_toggle: true,
          is_aigc: true,
        },
        source_info: {
          source: "FILE_UPLOAD",
          video_size: mediaBytes!.byteLength,
          chunk_size: mediaBytes!.byteLength,
          total_chunk_count: 1,
        },
      };
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { Authorization: `Bearer ${token.access_token}`, "Content-Type": "application/json; charset=UTF-8" },
    body: JSON.stringify(body),
  });
  const payload = await response.json();
  if (!response.ok || payload.error?.code !== "ok") throw new Error(`TIKTOK_PUBLISH_FAILED:${JSON.stringify(payload)}`);
  if (mediaType === "video") {
    const uploadResponse = await fetch(payload.data.upload_url, {
      method: "PUT",
      headers: {
        "Content-Type": asset.mime_type || "video/mp4",
        "Content-Length": String(mediaBytes!.byteLength),
        "Content-Range": `bytes 0-${mediaBytes!.byteLength - 1}/${mediaBytes!.byteLength}`,
      },
      body: mediaBytes,
    });
    if (!uploadResponse.ok) throw new Error(`TIKTOK_VIDEO_UPLOAD_FAILED:${await uploadResponse.text()}`);
  }
  return { externalId: payload.data.publish_id };
}

async function publishYouTube(token: any, campaign: any, mediaUrl: string, visibility: string, mimeType = "video/mp4") {
  const mediaResponse = await fetch(mediaUrl);
  if (!mediaResponse.ok) throw new Error("YOUTUBE_MEDIA_DOWNLOAD_FAILED");
  const media = await mediaResponse.arrayBuffer();
  const metadata = {
    snippet: {
      title: campaign.title.slice(0, 100),
      description: campaign.content_payload.caption,
      categoryId: "22",
    },
    status: { privacyStatus: visibility === "public" ? "public" : "unlisted", selfDeclaredMadeForKids: false },
  };
  const boundary = `ctz_${crypto.randomUUID()}`;
  const prefix = new TextEncoder().encode(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
  );
  const suffix = new TextEncoder().encode(`\r\n--${boundary}--`);
  const body = new Uint8Array(prefix.length + media.byteLength + suffix.length);
  body.set(prefix, 0);
  body.set(new Uint8Array(media), prefix.length);
  body.set(suffix, prefix.length + media.byteLength);
  const response = await fetch("https://www.googleapis.com/upload/youtube/v3/videos?part=snippet,status&uploadType=multipart", {
    method: "POST",
    headers: { Authorization: `Bearer ${token.access_token}`, "Content-Type": `multipart/related; boundary=${boundary}` },
    body,
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(`YOUTUBE_PUBLISH_FAILED:${JSON.stringify(payload)}`);
  return { externalId: payload.id, providerUrl: `https://www.youtube.com/watch?v=${payload.id}` };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const admin = adminClient();
  try {
    const user = await requireUser(req);
    const { action = "create", jobId, campaignId, socialAccountId, mediaAssetId, visibility = "public" } = await req.json();
    const { data: profile } = await admin.from("ctz_profiles").select("role").eq("user_id", user.id).single();
    if (!["admin", "publisher"].includes(profile?.role)) return json({ error: "PUBLISHER_REQUIRED" }, 403);

    let job: any;
    if (action === "retry") {
      const { data, error } = await admin.from("ctz_publishing_jobs").select("*").eq("id", jobId).single();
      if (error) throw error;
      if (data.status !== "failed") return json({ error: "ONLY_FAILED_JOB_CAN_RETRY" }, 409);
      job = data;
    } else {
      const [{ data: campaign, error: campaignError }, { data: account, error: accountError }, { data: asset, error: assetError }] = await Promise.all([
        admin.from("ctz_campaigns").select("*, ctz_product_dossiers!inner(status,sync_status)").eq("id", campaignId).single(),
        admin.from("ctz_social_accounts").select("*").eq("id", socialAccountId).single(),
        admin.from("ctz_product_assets").select("*").eq("id", mediaAssetId).eq("status", "ready").single(),
      ]);
      if (campaignError || accountError || assetError) throw campaignError || accountError || assetError;
      if (campaign.generation_mode !== "existing_product") return json({ error: "RND_PRODUCT_CANNOT_PUBLISH" }, 409);
      if (campaign.status !== "ready" || campaign.ctz_product_dossiers.status !== "approved" || campaign.ctz_product_dossiers.sync_status !== "synced") {
        return json({ error: "CAMPAIGN_NOT_PUBLISHABLE" }, 409);
      }
      if (account.platform === "youtube" && asset.asset_type !== "video") return json({ error: "YOUTUBE_REQUIRES_READY_VIDEO" }, 409);
      if (account.status !== "connected" || (account.token_expires_at && new Date(account.token_expires_at) <= new Date())) {
        return json({ error: "SOCIAL_ACCOUNT_LOGIN_REQUIRED" }, 409);
      }
      const idempotencyKey = `${campaign.id}:${campaign.version}:${account.platform}`;
      const { data, error } = await admin.from("ctz_publishing_jobs").upsert({
        campaign_id: campaign.id,
        campaign_version: campaign.version,
        social_account_id: account.id,
        platform: account.platform,
        idempotency_key: idempotencyKey,
        visibility,
        media_asset_ids: [asset.id],
        created_by: user.id,
      }, { onConflict: "idempotency_key", ignoreDuplicates: true }).select().single();
      if (error) {
        const { data: existing } = await admin.from("ctz_publishing_jobs").select("*").eq("idempotency_key", idempotencyKey).single();
        return json({ job: existing, duplicate: true });
      }
      job = data;
    }

    const [{ data: campaign }, { data: account }, { data: encryptedPayload }, { data: asset }] = await Promise.all([
      admin.from("ctz_campaigns").select("*").eq("id", job.campaign_id).single(),
      admin.from("ctz_social_accounts").select("*").eq("id", job.social_account_id).single(),
      admin.rpc("ctz_read_social_token", { p_social_account_id: job.social_account_id }),
      admin.from("ctz_product_assets").select("*").eq("id", job.media_asset_ids[0]).single(),
    ]);
    if (!campaign || !account || !encryptedPayload || !asset) throw new Error("PUBLISH_DEPENDENCY_MISSING");
    const token = await decryptTokenPayload(encryptedPayload);
    const { data: signed, error: signedError } = await admin.storage.from(asset.storage_bucket).createSignedUrl(asset.storage_path, 3600);
    if (signedError) throw signedError;

    await admin.from("ctz_publishing_jobs").update({ status: "processing" }).eq("id", job.id);
    const attemptNumber = Number(job.retry_count || 0) + 1;
    try {
      let result;
      if (account.platform === "facebook") result = await publishFacebook(account, token, campaign, signed.signedUrl, asset.asset_type);
      else if (account.platform === "tiktok") result = await publishTikTok(token, campaign, signed.signedUrl, asset, job.visibility);
      else {
        if (asset.asset_type !== "video") return json({ error: "YOUTUBE_SHORTS_REQUIRES_VIDEO" }, 409);
        result = await publishYouTube(token, campaign, signed.signedUrl, job.visibility, asset.mime_type || "video/mp4");
      }
      await admin.from("ctz_publishing_attempts").insert({
        job_id: job.id, attempt_number: attemptNumber, succeeded: true, response_summary: result,
      });
      const { data: completed } = await admin.from("ctz_publishing_jobs").update({
        status: "published",
        provider_post_id: result.externalId,
        provider_url: result.providerUrl || null,
        retry_count: attemptNumber,
        published_at: new Date().toISOString(),
      }).eq("id", job.id).select().single();
      return json({ job: completed, duplicate: false });
    } catch (error) {
      const message = error instanceof Error ? error.message : "PUBLISH_FAILED";
      await admin.from("ctz_publishing_attempts").insert({
        job_id: job.id, attempt_number: attemptNumber, succeeded: false, error_code: message.split(":")[0], error_message: message.slice(0, 1000),
      });
      await admin.from("ctz_publishing_jobs").update({
        status: "failed", retry_count: attemptNumber, last_error_code: message.split(":")[0], last_error_message: message.slice(0, 1000),
      }).eq("id", job.id);
      throw error;
    }
  } catch (error) {
    console.error("ctz-publish", error instanceof Error ? error.message : error);
    const message = error instanceof Error ? error.message : "UNKNOWN_ERROR";
    return json({ error: message === "AUTH_REQUIRED" ? message : "PUBLISH_OPERATION_FAILED" }, message === "AUTH_REQUIRED" ? 401 : 500);
  }
});
