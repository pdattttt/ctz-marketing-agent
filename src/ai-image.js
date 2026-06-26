export const AI_IMAGE_PROVIDER = "openai";

export function base64ToBlob(base64, mimeType = "image/png") {
  const binary = atob(String(base64 || ""));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new Blob([bytes], { type: mimeType });
}

export function mapAiImagesToRenderedAssets({ images = [], mediaType = "image", platform = "tiktok" } = {}) {
  const totalSlides = images.length || 1;
  return images.map((image, index) => {
    const mimeType = image.mimeType || "image/png";
    const extension = mimeType.includes("webp") ? "webp" : mimeType.includes("jpeg") || mimeType.includes("jpg") ? "jpg" : "png";
    return {
      assetType: "image",
      mediaType,
      platform,
      slideIndex: image.slideIndex ?? index,
      totalSlides,
      mimeType,
      blob: base64ToBlob(image.b64Json, mimeType),
      fileName: image.fileName || `ai-image-${String(index + 1).padStart(2, "0")}.${extension}`,
      aiProvider: image.provider || AI_IMAGE_PROVIDER,
      aiModel: image.model || "",
      aiPrompt: image.prompt || "",
      creativeSchemaVersion: image.creativeSchemaVersion || null,
      revisedPrompt: image.revisedPrompt || "",
    };
  });
}

export function normalizeCreativePayload(payload = {}, platforms = []) {
  const title = String(payload.title || "").trim();
  const caption = String(payload.caption || "").trim();
  const hashtags = Array.isArray(payload.hashtags)
    ? payload.hashtags.map((item) => String(item).trim()).filter(Boolean)
    : [];
  const platformVariants = payload.platformVariants && typeof payload.platformVariants === "object"
    ? payload.platformVariants
    : {};

  if (!title) throw new Error("AI creative response is missing a title.");
  if (!caption) throw new Error("AI creative response is missing a caption.");
  if (!hashtags.length) throw new Error("AI creative response is missing hashtags.");

  return {
    schemaVersion: Number(payload.schemaVersion || 1),
    analysis: payload.analysis && typeof payload.analysis === "object" ? payload.analysis : null,
    title,
    caption,
    hashtags,
    imagePrompt: String(payload.imagePrompt || "").trim(),
    complianceNotes: Array.isArray(payload.complianceNotes)
      ? payload.complianceNotes.map((item) => String(item).trim()).filter(Boolean)
      : [],
    platformVariants: Object.fromEntries(platforms.map((platform) => {
      const variant = platformVariants[platform] || {};
      return [platform, {
        title: String(variant.title || title).trim(),
        caption: String(variant.caption || `${caption}\n\n${hashtags.join(" ")}`).trim(),
      }];
    })),
  };
}

export function applyCreativeToCampaign(campaign, creativePayload) {
  const creative = normalizeCreativePayload(creativePayload, campaign.platforms || []);
  const variants = Object.fromEntries((campaign.platforms || []).map((platform) => {
    const existing = campaign.variants?.[platform] || { platform };
    const creativeVariant = creative.platformVariants[platform] || {};
    return [platform, {
      ...existing,
      title: creativeVariant.title || creative.title,
      caption: creativeVariant.caption || `${creative.caption}\n\n${creative.hashtags.join(" ")}`,
    }];
  }));

  return {
    ...campaign,
    title: creative.title,
    caption: creative.caption,
    hashtags: creative.hashtags,
    variants,
    aiCreative: {
      schemaVersion: creative.schemaVersion,
      analysis: creative.analysis,
      imagePrompt: creative.imagePrompt,
      complianceNotes: creative.complianceNotes,
    },
  };
}
