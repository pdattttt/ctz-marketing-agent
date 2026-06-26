const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";
const PRODUCT_COPY_GUIDANCE = [
  "Start from the farmer's real crop problem, not from a generic product slogan.",
  "Use cautious support wording only: ho tro, gop phan, dong hanh, trong chuong trinh cham soc.",
  "For durian/root problems, make the scene suitable for Vietnamese durian growers inspecting root-zone care.",
  "Do not invent dosage, timing, ingredient percentages, disease cure, guaranteed recovery, or yield claims.",
].join(" ");

export const PRODUCT_IDENTITY_GUIDANCE = [
  "Product identity is strict: do not invent package shape, label layout, label claims, dosage text, scan-code marks, third-party seal-like marks, machine-readable codes, icons, or ingredient panels.",
  "If an approved product packshot/reference URL is supplied, treat it as the only source of truth for packaging appearance and keep the product name/brand consistent with it.",
  "If no approved packshot/reference is supplied, show a conservative white CTZ-branded 5-liter jerrycan placeholder with only the CTZ brand mark and product name; keep label text minimal and intentionally not legible beyond CTZ and the product name.",
  "Never create a new detailed label design for the product.",
].join(" ");

function productIdentityCue(product = {}, campaign = {}) {
  const name = String(product?.name || campaign?.productName || "").toLowerCase();
  if (!name.includes("ct root prime")) return "";
  return "CT Root Prime package cues: white 5-liter jerrycan, white cap on the upper left, molded handle on the upper right, large white label, dark-green curved lower band, CT shield logo, large dark-green CT ROOT PRIME text, root illustration near the bottom center, and 5 LIT text at the lower right.";
}

export const FARM_SCENE_GUIDANCE = [
  "The farm scene must feel positive, clean, and commercial, not alarming.",
  "Do not show uprooted trees, exposed scary root masses, dead roots, horror-like roots, diseased close-ups, decaying soil, dark muddy holes, or dramatic damage scenes.",
  "For durian root-zone care, show a healthy Vietnamese durian orchard after rain, clean soil surface, gentle mulch, drainage line, farmer inspecting soil moisture, or subtle healthy fine roots only if natural and not disturbing.",
  "Keep the product packshot on a clean wooden plank, crate, or dry soil edge; background should support the product, not overpower it.",
].join(" ");

export function resolveGeminiConfig(env = process.env) {
  return {
    apiKey: env.GEMINI_API_KEY || env.GOOGLE_API_KEY || "",
    textModel: env.CTZ_GEMINI_TEXT_MODEL || "gemini-2.5-flash",
    imageModel: env.CTZ_GEMINI_IMAGE_MODEL || "gemini-3.1-flash-image",
    imageMimeType: env.CTZ_GEMINI_IMAGE_MIME_TYPE || "image/jpeg",
    videoModel: env.CTZ_GEMINI_VIDEO_MODEL || "veo-3.1-generate-preview",
    videoPollAttempts: Number(env.CTZ_GEMINI_VIDEO_POLL_ATTEMPTS || 30),
    videoPollMs: Number(env.CTZ_GEMINI_VIDEO_POLL_MS || 10000),
  };
}

export function geminiProviderAvailable(env = process.env) {
  return Boolean(resolveGeminiConfig(env).apiKey);
}

export function buildCtzGeminiPrompt({ product, campaign, mediaPlan, brand, bossPrompt = "", assetIndex = 0 } = {}) {
  const claims = (product?.approvedClaims || []).join("; ") || product?.shortDescription || "approved CTZ product facts only";
  const warnings = (product?.warnings || []).join("; ") || "follow the approved label and safety guidance";
  const referenceImage = product?.imageUrl || product?.packshotUrl || campaign?.sourceSnapshot?.imageUrl || "";
  const comboProducts = product?.comboProducts || campaign?.sourceSnapshot?.comboProducts || [];
  const comboLine = comboProducts.length > 1
    ? `Combo products to show together: ${comboProducts.map((item) => `${item.name}${item.sku ? ` (${item.sku})` : ""}`).join("; ")}.`
    : "";
  const format = mediaPlan?.mediaType === "video"
    ? `Create an ${mediaPlan.durationSeconds || 8}-second vertical marketing video concept.`
    : `Create image ${assetIndex + 1} of ${mediaPlan?.imageCount || 1} as a vertical 9:16 marketing visual.`;

  return [
    "You are CTZ Marketing Studio creating agricultural fertilizer and crop protection marketing media.",
    format,
    `Product: ${product?.name || campaign?.productName || "CTZ product"}.`,
    comboLine,
    `Approved claims to respect: ${claims}.`,
    `Safety/warning boundaries: ${warnings}.`,
    referenceImage
      ? `Approved product packshot/reference URL for packaging fidelity: ${referenceImage}. Use it as the source of truth for package appearance.`
      : "No approved product packshot/reference URL is available for this generation.",
    `Boss request in Vietnamese: ${bossPrompt || campaign?.brief || ""}.`,
    `CTZ product-copy direction: ${PRODUCT_COPY_GUIDANCE}`,
    `CTZ product-identity direction: ${PRODUCT_IDENTITY_GUIDANCE}`,
    productIdentityCue(product, campaign),
    `CTZ farm-scene direction: ${FARM_SCENE_GUIDANCE}`,
    campaign?.aiCreative?.analysis
      ? `Structured creative analysis from Gemini copy step:\n${JSON.stringify(campaign.aiCreative.analysis, null, 2)}`
      : "",
    campaign?.aiCreative?.imagePrompt
      ? `Approved AI image brief from Gemini copy step: ${campaign.aiCreative.imagePrompt}`
      : "",
    `Campaign title for context only: ${campaign?.title || ""}.`,
    `Campaign caption for context only: ${String(campaign?.caption || "").slice(0, 700)}.`,
    "Default CTZ image style: realistic product packshot photography, front-facing fertilizer/crop-protection packaging in the foreground, placed on a natural farm surface such as a wooden plank or clean soil edge, with the relevant Vietnamese crop field or orchard softly blurred in the background.",
    comboProducts.length > 1 ? "For combo campaigns, show all selected product packages together in one balanced packshot arrangement, side by side or slight stagger, with every package clearly visible and not cropped or hidden." : "",
    "Use natural morning or late-afternoon sunlight, shallow depth of field, crisp product silhouette, premium commercial agriculture photo quality, and a vertical composition suitable for TikTok/Facebook product posts.",
    "Keep the product packaging as the main subject. Do not make a poster, infographic, flyer, banner, mockup card, or typography-led ad.",
    "The campaign title, caption, hashtags, and script are posting metadata only. Do not render them as text inside the image or video frames.",
    "Do not add headlines, captions, hashtags, subtitles, slogans, phone numbers, scan-code marks, call-to-action text, or invented Vietnamese copy inside the visual.",
    "Do not invent product packaging or a detailed label. Do not render dosage, claims, seals, scan-code marks, machine-readable codes, or small label text that was not supplied as approved product artwork.",
    "If product packaging is visible, keep it front-facing, clean, and conservative; exact product identity matters more than decorative label detail.",
    "Use the approved claims only as visual direction and compliance boundaries, not as on-image text.",
    "Use a realistic Vietnamese agricultural context, clean CTZ product-focused composition, compliant wording, no exaggerated efficacy claims, and no unsafe pesticide handling.",
    "Quality target: premium agricultural product advertisement, bright natural color, clean root-zone care mood, no frightening plant anatomy.",
  ].filter(Boolean).join("\n");
}

async function parseJsonResponse(response, fallbackMessage) {
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = payload.error?.message || payload.error || fallbackMessage;
    throw new Error(message);
  }
  return payload;
}

function isImageBlock(value) {
  if (!value || typeof value !== "object") return false;
  const mimeType = value.mime_type || value.mimeType || value.mime || value.media_type || "";
  return typeof value.data === "string" &&
    (value.type === "image" || String(mimeType).startsWith("image/"));
}

function extractText(value, output = []) {
  if (!value || output.length >= 5) return output;
  if (typeof value === "string") return output;
  if (Array.isArray(value)) {
    value.forEach((item) => extractText(item, output));
    return output;
  }
  if (typeof value !== "object") return output;
  for (const key of ["text", "output_text", "outputText"]) {
    if (typeof value[key] === "string" && value[key].trim()) output.push(value[key].trim());
  }
  Object.values(value).forEach((item) => extractText(item, output));
  return output;
}

function extractGeminiText(payload = {}) {
  return extractText(payload).join("\n").trim();
}

function parseJsonText(text = "", fallbackMessage = "GEMINI_CREATIVE_INVALID_JSON") {
  const cleaned = String(text || "")
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) return JSON.parse(match[0]);
    throw new Error(fallbackMessage);
  }
}

function creativeSchemaInstruction(platforms = ["tiktok"]) {
  const uniquePlatforms = [...new Set(platforms.length ? platforms : ["tiktok"])];
  return {
    analysis: {
      crop: "string",
      seasonWeather: "string",
      fieldProblem: "string",
      farmerConcern: "string",
      audience: "string",
      productIdentity: "string",
      sceneDo: ["string"],
      sceneAvoid: ["string"],
      composition: "string",
      complianceBoundaries: ["string"],
    },
    title: "string",
    caption: "string",
    hashtags: ["#CTZ"],
    platformVariants: Object.fromEntries(uniquePlatforms.map((platform) => [platform, {
      title: "string",
      caption: "string",
    }])),
    imagePrompt: "string",
    complianceNotes: ["string"],
  };
}

export async function generateGeminiCreative({
  product,
  campaign,
  brand,
  mediaPlan,
  bossPrompt = "",
  platforms = ["tiktok"],
  env = process.env,
  fetchImpl = fetch,
} = {}) {
  const config = resolveGeminiConfig(env);
  if (!config.apiKey) throw new Error("GEMINI_API_KEY_MISSING");

  const prompt = [
    "You are CTZ Creative Engine for Vietnamese agricultural product marketing.",
    "Analyze the Boss request. Do not copy the Boss prompt into the caption.",
    "Return only valid JSON with exactly this shape:",
    JSON.stringify(creativeSchemaInstruction(platforms)),
    "",
    "Content rules:",
    "- Start from crop, region/season, field issue, and farmer concern.",
    "- Fill analysis first. It is the bridge from Boss prompt to Gemini image generation.",
    "- analysis.sceneDo should describe what the image should show; analysis.sceneAvoid should block disturbing or off-brand visuals.",
    "- imagePrompt must be derived from analysis, product identity rules, farm scene rules, and approved product facts.",
    "- Use only approved product claims, usage instructions, warnings, CTZ CTA, and hashtags.",
    "- Use cautious support wording such as ho tro, gop phan, dong hanh, trong chuong trinh cham soc.",
    "- Do not invent dosage, timing, ingredient percentages, disease cure, guaranteed recovery, or yield claims.",
    `- Product identity rules: ${PRODUCT_IDENTITY_GUIDANCE}`,
    productIdentityCue(product, campaign) ? `- ${productIdentityCue(product, campaign)}` : "",
    `- Farm scene rules: ${FARM_SCENE_GUIDANCE}`,
    `- Approved packshot/reference URL if available: ${product?.imageUrl || product?.packshotUrl || ""}`,
    "- Always include label guidance and PPE/safety reminders when product-use content is created.",
    "- imagePrompt must describe the visual for AI media generation, not a caption.",
    "",
    `Boss request: ${bossPrompt || campaign?.brief || ""}`,
    `Requested media: ${mediaPlan?.mediaType || "image"}; image count: ${mediaPlan?.imageCount || 1}.`,
    `Platforms: ${platforms.join(", ")}`,
    `Brand: ${brand?.name || "CTZ"}`,
    `Brand tone: ${brand?.toneOfVoice || ""}`,
    `Default CTA: ${brand?.defaultCta || ""}`,
    `Mandatory disclaimer: ${brand?.mandatoryDisclaimer || ""}`,
    `Product: ${product?.name || campaign?.productName || "CTZ product"}`,
    `Category: ${product?.category || ""}`,
    `Approved claims: ${(product?.approvedClaims || []).join("; ")}`,
    `Forbidden claims: ${(product?.forbiddenClaims || []).join("; ")}`,
    `Usage instructions: ${product?.usageInstructions || ""}`,
    `Warnings: ${(product?.warnings || []).join("; ")}`,
    `Product hashtags: ${(product?.hashtags || []).join(" ")}`,
  ].join("\n");

  const response = await fetchImpl(`${GEMINI_BASE_URL}/models/${config.textModel}:generateContent`, {
    method: "POST",
    headers: {
      "x-goog-api-key": config.apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: "application/json",
      },
    }),
  });
  const payload = await parseJsonResponse(response, "GEMINI_CREATIVE_FAILED");
  const text = extractGeminiText(payload);
  if (!text) throw new Error("GEMINI_CREATIVE_EMPTY");
  return parseJsonText(text);
}

export function extractGeminiImage(payload = {}) {
  const direct = payload.output_image || payload.outputImage;
  if (isImageBlock(direct)) return direct;

  const stack = [payload.output, payload.steps, payload.candidates, payload.response, payload].filter(Boolean);
  const seen = new Set();
  while (stack.length) {
    const value = stack.shift();
    if (!value || seen.has(value)) continue;
    if (typeof value === "object") seen.add(value);
    if (isImageBlock(value)) return value;
    if (Array.isArray(value)) {
      stack.push(...value);
    } else if (typeof value === "object") {
      const inline = value.inline_data || value.inlineData;
      if (inline?.data) {
        return {
          type: "image",
          data: inline.data,
          mime_type: inline.mime_type || inline.mimeType || "image/jpeg",
        };
      }
      stack.push(...Object.values(value));
    }
  }
  return null;
}

function describeGeminiImagePayload(payload) {
  const keys = Object.keys(payload || {}).slice(0, 12).join(", ") || "no top-level keys";
  const texts = extractText(payload).slice(0, 2).join(" ");
  return texts ? `GEMINI_IMAGE_EMPTY: ${texts.slice(0, 240)}` : `GEMINI_IMAGE_EMPTY: response keys ${keys}`;
}

export async function generateGeminiImage({ prompt, env = process.env, fetchImpl = fetch } = {}) {
  const config = resolveGeminiConfig(env);
  if (!config.apiKey) throw new Error("GEMINI_API_KEY_MISSING");

  const response = await fetchImpl(`${GEMINI_BASE_URL}/interactions`, {
    method: "POST",
    headers: {
      "x-goog-api-key": config.apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: config.imageModel,
      input: [{ type: "text", text: prompt }],
      response_format: {
        type: "image",
        mime_type: config.imageMimeType,
        aspect_ratio: "9:16",
      },
    }),
  });
  const payload = await parseJsonResponse(response, "GEMINI_IMAGE_FAILED");
  const image = extractGeminiImage(payload);
  if (!image?.data) throw new Error(describeGeminiImagePayload(payload));
  return {
    provider: "gemini",
    model: config.imageModel,
    mimeType: image.mime_type || image.mimeType || config.imageMimeType,
    b64Json: image.data,
    revisedPrompt: payload.output_text || payload.outputText || "",
  };
}

function videoUriFromOperation(payload) {
  return payload.response?.generateVideoResponse?.generatedSamples?.[0]?.video?.uri ||
    payload.response?.generatedVideos?.[0]?.video?.uri ||
    payload.response?.generated_videos?.[0]?.video?.uri ||
    "";
}

export async function generateGeminiVideo({ prompt, env = process.env, fetchImpl = fetch, wait = globalThis.setTimeout } = {}) {
  const config = resolveGeminiConfig(env);
  if (!config.apiKey) throw new Error("GEMINI_API_KEY_MISSING");

  const createResponse = await fetchImpl(`${GEMINI_BASE_URL}/models/${config.videoModel}:predictLongRunning`, {
    method: "POST",
    headers: {
      "x-goog-api-key": config.apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      instances: [{ prompt }],
      parameters: {
        aspectRatio: "9:16",
      },
    }),
  });
  let operation = await parseJsonResponse(createResponse, "GEMINI_VIDEO_START_FAILED");
  if (!operation.name) throw new Error("GEMINI_VIDEO_OPERATION_MISSING");

  for (let attempt = 0; attempt < config.videoPollAttempts; attempt += 1) {
    if (operation.done) break;
    await new Promise((resolve) => wait(resolve, config.videoPollMs));
    const pollResponse = await fetchImpl(`${GEMINI_BASE_URL}/${operation.name}`, {
      headers: { "x-goog-api-key": config.apiKey },
    });
    operation = await parseJsonResponse(pollResponse, "GEMINI_VIDEO_POLL_FAILED");
  }

  if (!operation.done) throw new Error("GEMINI_VIDEO_NOT_READY");
  const videoUri = videoUriFromOperation(operation);
  if (!videoUri) throw new Error("GEMINI_VIDEO_URI_MISSING");

  const downloadResponse = await fetchImpl(videoUri, {
    headers: { "x-goog-api-key": config.apiKey },
  });
  if (!downloadResponse.ok) throw new Error("GEMINI_VIDEO_DOWNLOAD_FAILED");
  const bytes = Buffer.from(await downloadResponse.arrayBuffer());
  return {
    provider: "gemini-veo",
    model: config.videoModel,
    mimeType: "video/mp4",
    bytes,
  };
}
