import { corsHeaders, json } from "../_shared/cors.ts";
import { adminClient, requireUser } from "../_shared/supabase.ts";

type CreativeRequest = {
  prompt?: string;
  mediaType?: "image";
  imageCount?: number;
  platform?: string;
  platforms?: string[];
  campaign?: Record<string, unknown>;
  product?: Record<string, unknown>;
  brand?: Record<string, unknown>;
};

const PLATFORM_RULES: Record<string, { titleLimit: number; captionLimit: number }> = {
  tiktok: { titleLimit: 90, captionLimit: 2200 },
  facebook: { titleLimit: 255, captionLimit: 63206 },
  youtube: { titleLimit: 100, captionLimit: 5000 },
};

const CTZ_PRODUCT_COPY_GUIDANCE = [
  "Start from the farmer's real crop problem, not from a generic product slogan.",
  "Use the product name, crop context, approved claims, usage instructions, warnings, CTZ CTA, and hashtags.",
  "Prefer problem-led Vietnamese titles such as 'Cay sau rieng re yeu thi cham lai tu dau?'.",
  "Use cautious support wording: ho tro, gop phan, dong hanh, trong chuong trinh cham soc.",
  "Do not invent dosage, timing, ingredient percentages, disease cure, guaranteed recovery, or yield claims.",
  "Always include label guidance and PPE/safety reminders when product-use content is created.",
  "For image prompts, keep CTZ brand recognition visible and make the crop context practical for Vietnamese farmers.",
].join("\n");

const CTZ_PRODUCT_IDENTITY_GUIDANCE = [
  "Product identity is strict: do not invent package shape, label layout, label claims, dosage text, scan-code marks, third-party seal-like marks, machine-readable codes, icons, or ingredient panels.",
  "If an approved product packshot/reference URL is supplied, treat it as the only source of truth for packaging appearance and keep the product name/brand consistent with it.",
  "If no approved packshot/reference is supplied, show a conservative white CTZ-branded 5-liter jerrycan placeholder with only the CTZ brand mark and product name; keep label text minimal and intentionally not legible beyond CTZ and the product name.",
  "Never create a new detailed label design for the product.",
].join("\n");

const CTZ_FARM_SCENE_GUIDANCE = [
  "The farm scene must feel positive, clean, and commercial, not alarming.",
  "Do not show uprooted trees, exposed scary root masses, dead roots, horror-like roots, diseased close-ups, decaying soil, dark muddy holes, or dramatic damage scenes.",
  "For durian root-zone care, show a healthy Vietnamese durian orchard after rain, clean soil surface, gentle mulch, drainage line, farmer inspecting soil moisture, or subtle healthy fine roots only if natural and not disturbing.",
  "Keep the product packshot on a clean wooden plank, crate, or dry soil edge; background should support the product, not overpower it.",
].join("\n");

function productIdentityCue(product: Record<string, unknown> = {}, campaign: Record<string, unknown> = {}) {
  const name = String(product.name || campaign.productName || "").toLowerCase();
  if (!name.includes("ct root prime")) return "";
  return "CT Root Prime package cues: white 5-liter jerrycan, white cap on the upper left, molded handle on the upper right, large white label, dark-green curved lower band, CT shield logo, large dark-green CT ROOT PRIME text, root illustration near the bottom center, and 5 LIT text at the lower right.";
}

type ContentRuleViolation = {
  platform: string;
  severity: "block" | "warn";
  rule: string;
  term: string;
  message: string;
};

const PLATFORM_CONTENT_RULES: Record<string, {
  label: string;
  forbiddenTerms: string[];
  riskyTerms: string[];
  blockedPlatformMentions: string[];
  preferredCtas: string[];
  sensitivePatterns: Array<{ label: string; pattern: RegExp }>;
}> = {
  tiktok: {
    label: "TikTok",
    forbiddenTerms: [
      "kháng viêm",
      "giảm viêm",
      "trị viêm",
      "điều trị",
      "chữa bệnh",
      "dứt điểm",
      "diệt virus",
      "trị nám vĩnh viễn",
      "trắng da thần tốc",
      "mọc tóc",
      "giảm cân",
      "xóa sẹo",
    ],
    riskyTerms: [
      "100% tự nhiên",
      "tuyệt đối an toàn",
      "chất lượng tuyệt hảo",
      "hàng đầu",
      "số 1",
      "duy nhất",
      "tốt nhất",
      "rẻ nhất thị trường",
      "sale sốc",
      "giảm kịch sàn",
      "ưu đãi lớn nhất",
      "mua ngay",
    ],
    blockedPlatformMentions: ["facebook", "shopee", "lazada", "zalo"],
    preferredCtas: [
      "Anh chị tham khảo góc màn hình",
      "Cơ hội trải nghiệm giải pháp mới",
    ],
    sensitivePatterns: [
      { label: "SĐT", pattern: /(?:\+?84|0)(?:[\s.-]?\d){8,10}\b/i },
      { label: "STK", pattern: /\b(?:stk|số tài khoản|so tai khoan)\s*[:\-]?\s*\d{6,20}\b/i },
      { label: "CCCD", pattern: /\b(?:cccd|căn cước|can cuoc)\s*[:\-]?\s*\d{9,12}\b/i },
      { label: "QR/Mã vạch", pattern: /\b(?:qr|mã qr|ma qr|mã vạch|ma vach|barcode)\b/i },
    ],
  },
};

const CREATIVE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    title: { type: "string" },
    caption: { type: "string" },
    hashtags: { type: "array", items: { type: "string" } },
    platformVariants: {
      type: "object",
      additionalProperties: false,
      properties: {
        tiktok: {
          type: "object",
          additionalProperties: false,
          properties: { title: { type: "string" }, caption: { type: "string" } },
          required: ["title", "caption"],
        },
        facebook: {
          type: "object",
          additionalProperties: false,
          properties: { title: { type: "string" }, caption: { type: "string" } },
          required: ["title", "caption"],
        },
        youtube: {
          type: "object",
          additionalProperties: false,
          properties: { title: { type: "string" }, caption: { type: "string" } },
          required: ["title", "caption"],
        },
      },
      required: ["tiktok", "facebook", "youtube"],
    },
    imagePrompt: { type: "string" },
    complianceNotes: { type: "array", items: { type: "string" } },
  },
  required: ["title", "caption", "hashtags", "platformVariants", "imagePrompt", "complianceNotes"],
};

async function requireRole(req: Request, roles: string[]) {
  const user = await requireUser(req);
  const admin = adminClient();
  const { data: profile } = await admin
    .from("ctz_profiles")
    .select("role")
    .eq("user_id", user.id)
    .eq("active", true)
    .single();
  if (!profile || !roles.includes(profile.role)) throw new Error("INSUFFICIENT_PERMISSION");
  return { user, admin, role: profile.role };
}

function list(value: unknown) {
  return Array.isArray(value) ? value.map(String).map((item) => item.trim()).filter(Boolean) : [];
}

function clampImageCount(value: unknown, mediaType = "image") {
  const count = Number(value || 1);
  return Math.max(1, Math.min(Number.isFinite(count) ? count : 1, 6));
}

function normalizeText(value = "") {
  return String(value).replace(/\s+/g, " ").trim().toLocaleLowerCase("vi");
}

function findForbiddenClaims(creative: Record<string, unknown>, product: Record<string, unknown>) {
  const forbidden = list(product.forbiddenClaims);
  const text = normalizeText([
    creative.title,
    creative.caption,
    creative.imagePrompt,
    ...(list(creative.hashtags)),
    ...Object.values((creative.platformVariants || {}) as Record<string, { title?: string; caption?: string }>)
      .flatMap((variant) => [variant.title, variant.caption]),
  ].join(" "));
  return forbidden.filter((claim) => text.includes(normalizeText(claim)));
}

function creativeText(creative: Record<string, unknown>) {
  return [
    creative.title,
    creative.caption,
    creative.imagePrompt,
    ...(list(creative.hashtags)),
    ...Object.values((creative.platformVariants || {}) as Record<string, { title?: string; caption?: string }>)
      .flatMap((variant) => [variant.title, variant.caption]),
  ].filter(Boolean).join(" ");
}

function includesRuleTerm(text: string, term: string) {
  return normalizeText(text).includes(normalizeText(term));
}

function validatePlatformContentRules(platform: string, text: string) {
  const rules = PLATFORM_CONTENT_RULES[platform];
  if (!rules) return { violations: [] as ContentRuleViolation[], warnings: [] as ContentRuleViolation[] };
  const normalized = normalizeText(text);
  const violations: ContentRuleViolation[] = [];
  const warnings: ContentRuleViolation[] = [];

  for (const term of rules.forbiddenTerms) {
    if (includesRuleTerm(normalized, term)) {
      violations.push({
        platform,
        severity: "block",
        rule: "forbidden_term",
        term,
        message: `${rules.label}: không dùng "${term}".`,
      });
    }
  }
  for (const term of rules.blockedPlatformMentions) {
    if (includesRuleTerm(normalized, term)) {
      violations.push({
        platform,
        severity: "block",
        rule: "blocked_platform_mention",
        term,
        message: `${rules.label}: không nhắc nền tảng "${term}".`,
      });
    }
  }
  for (const { label, pattern } of rules.sensitivePatterns) {
    if (pattern.test(text)) {
      violations.push({
        platform,
        severity: "block",
        rule: "sensitive_information",
        term: label,
        message: `${rules.label}: không để lộ ${label}.`,
      });
    }
  }
  for (const term of rules.riskyTerms) {
    if (includesRuleTerm(normalized, term)) {
      warnings.push({
        platform,
        severity: "warn",
        rule: "risky_term",
        term,
        message: `${rules.label}: nên thay "${term}" bằng diễn đạt trung tính hơn.`,
      });
    }
  }

  return { violations, warnings };
}

function validateContentRules(creative: Record<string, unknown>, platforms: string[]) {
  const text = creativeText(creative);
  const uniquePlatforms = [...new Set(platforms)].filter((platform) => PLATFORM_CONTENT_RULES[platform]);
  const results = uniquePlatforms.map((platform) => validatePlatformContentRules(platform, text));
  return {
    violations: results.flatMap((result) => result.violations),
    warnings: results.flatMap((result) => result.warnings),
  };
}

function extractResponseText(payload: Record<string, unknown>) {
  if (typeof payload.output_text === "string") return payload.output_text;
  const output = Array.isArray(payload.output) ? payload.output : [];
  for (const item of output as Array<Record<string, unknown>>) {
    const content = Array.isArray(item.content) ? item.content : [];
    for (const part of content as Array<Record<string, unknown>>) {
      if (typeof part.text === "string") return part.text;
      if (typeof part.output_text === "string") return part.output_text;
    }
  }
  return "";
}

function buildLegacyImagePrompt(body: CreativeRequest) {
  const product = body.product || {};
  const campaign = body.campaign || {};
  const brand = body.brand || {};
  const approvedClaims = list(product.approvedClaims);
  const warnings = list(product.warnings);
  const hashtags = list(campaign.hashtags).length ? list(campaign.hashtags) : list(product.hashtags);
  const mode = product.mode === "new_product" ? "internal R&D concept" : "approved product marketing";

  return [
    "Create a polished vertical 9:16 product marketing image for CTZ.",
    `Mode: ${mode}.`,
    `Product name: ${String(product.name || campaign.productName || "CTZ product")}.`,
    `Product category: ${String(product.category || "agriculture product")}.`,
    product.imageUrl || product.packshotUrl
      ? `Approved product packshot/reference URL: ${String(product.imageUrl || product.packshotUrl)}. Use it as the source of truth for packaging appearance.`
      : "No approved product packshot/reference URL is available; do not invent a detailed label.",
    `Campaign title: ${String(campaign.title || "")}.`,
    `User brief in Vietnamese: ${String(body.prompt || campaign.brief || "")}.`,
    `Allowed claims only: ${approvedClaims.join("; ") || "use only generic product introduction, no efficacy claims"}.`,
    `Mandatory caution: ${warnings[0] || String(brand.mandatoryDisclaimer || "Follow approved label instructions.")}.`,
    `Caption context: ${String(campaign.caption || "").slice(0, 900)}.`,
    `Hashtags context: ${hashtags.join(" ")}.`,
    "Visual direction: premium, realistic packshot-style agricultural product ad, clean studio lighting, Vietnamese market, trustworthy, not exaggerated.",
    `Product identity direction: ${CTZ_PRODUCT_IDENTITY_GUIDANCE}`,
    productIdentityCue(product, campaign),
    `Farm scene direction: ${CTZ_FARM_SCENE_GUIDANCE}`,
    "Do not invent dosage, disease cure, yield increase, chemical safety, third-party credential, or legal claims.",
    "Avoid tiny text. If product packaging appears, render only CTZ and the product name as readable text unless exact approved artwork is supplied.",
    "Leave safe space for CTZ to display title, caption, and hashtags in the app UI.",
  ].join("\n");
}

function buildCreativeContext(body: CreativeRequest) {
  const product = body.product || {};
  const campaign = body.campaign || {};
  const brand = body.brand || {};
  const platforms = (body.platforms?.length ? body.platforms : [body.platform || "tiktok"])
    .filter((platform) => PLATFORM_RULES[platform]);
  const rules = Object.fromEntries(platforms.map((platform) => [platform, PLATFORM_RULES[platform]]));
  const contentRules = Object.fromEntries(platforms
    .filter((platform) => PLATFORM_CONTENT_RULES[platform])
    .map((platform) => {
      const rule = PLATFORM_CONTENT_RULES[platform];
      return [platform, {
        forbiddenTerms: rule.forbiddenTerms,
        riskyTerms: rule.riskyTerms,
        blockedPlatformMentions: rule.blockedPlatformMentions,
        preferredCtas: rule.preferredCtas,
        sensitiveInformation: rule.sensitivePatterns.map((item) => item.label),
      }];
    }));

  return {
    language: "Vietnamese",
    requestedMedia: body.mediaType || "image",
    imageCount: clampImageCount(body.imageCount, body.mediaType),
    platforms,
    platformRules: rules,
    platformContentRules: contentRules,
    userBrief: String(body.prompt || campaign.brief || ""),
    product: {
      name: product.name,
      category: product.category,
      mode: product.mode,
      approvedClaims: list(product.approvedClaims),
      forbiddenClaims: list(product.forbiddenClaims),
      usageInstructions: product.usageInstructions || "",
      warnings: list(product.warnings),
      hashtags: list(product.hashtags),
      referenceImageUrl: product.imageUrl || product.packshotUrl || "",
    },
    productCopyGuidance: CTZ_PRODUCT_COPY_GUIDANCE,
    productIdentityGuidance: CTZ_PRODUCT_IDENTITY_GUIDANCE,
    productIdentityCue: productIdentityCue(product, campaign),
    farmSceneGuidance: CTZ_FARM_SCENE_GUIDANCE,
    brand: {
      name: brand.name || "CTZ",
      toneOfVoice: brand.toneOfVoice || "",
      defaultCta: brand.defaultCta || "",
      defaultHashtags: list(brand.defaultHashtags),
      mandatoryDisclaimer: brand.mandatoryDisclaimer || "",
    },
  };
}

async function generateCreativeCopy(openaiKey: string, body: CreativeRequest) {
  const model = Deno.env.get("CTZ_COPY_MODEL") || "gpt-4.1-mini";
  const context = buildCreativeContext(body);
  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${openaiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      input: [
        {
          role: "system",
          content: [
            "You are CTZ Creative Engine for regulated agricultural product marketing.",
            "Return only JSON matching the provided schema.",
            CTZ_PRODUCT_COPY_GUIDANCE,
            CTZ_PRODUCT_IDENTITY_GUIDANCE,
            CTZ_FARM_SCENE_GUIDANCE,
            "Use only approved claims, usage instructions, warnings, brand CTA and provided product facts.",
            "Do not invent dosage, cure, yield increase, safety, third-party credential, legal, or performance claims.",
            "The imagePrompt must not ask the image model to invent a new label design or detailed product packaging.",
            "Obey platformContentRules exactly: avoid forbidden terms, blocked platform mentions, sensitive information, and risky exaggerated wording.",
            "For TikTok CTA, prefer neutral wording such as asking viewers to reference the screen corner instead of direct purchase commands.",
            "Keep visual text minimal; the generated image should not contain long copy.",
          ].join("\n"),
        },
        { role: "user", content: JSON.stringify(context) },
      ],
      text: {
        format: {
          type: "json_schema",
          name: "ctz_creative",
          schema: CREATIVE_SCHEMA,
          strict: true,
        },
      },
    }),
  });
  const payload = await response.json();
  if (!response.ok) {
    console.error("openai creative copy failed", payload?.error?.message || payload);
    throw new Error("OPENAI_CREATIVE_COPY_FAILED");
  }
  const text = extractResponseText(payload);
  if (!text) throw new Error("OPENAI_CREATIVE_COPY_EMPTY");
  let creative;
  try {
    creative = JSON.parse(text);
  } catch {
    throw new Error("OPENAI_CREATIVE_COPY_INVALID_JSON");
  }
  return { creative, model };
}

async function generateImages(openaiKey: string, {
  prompt,
  mediaType,
  imageCount,
  creativeSchemaVersion,
}: {
  prompt: string;
  mediaType: "image";
  imageCount: number;
  creativeSchemaVersion?: number;
}) {
  const model = Deno.env.get("CTZ_IMAGE_MODEL") || "gpt-image-2";
  const size = Deno.env.get("CTZ_IMAGE_SIZE") || "1024x1536";
  const quality = Deno.env.get("CTZ_IMAGE_QUALITY") || "medium";
  const outputFormat = Deno.env.get("CTZ_IMAGE_FORMAT") || "png";
  const response = await fetch("https://api.openai.com/v1/images/generations", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${openaiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      prompt,
      n: imageCount,
      size,
      quality,
      output_format: outputFormat,
    }),
  });
  const payload = await response.json();
  if (!response.ok) {
    console.error("openai image generation failed", payload?.error?.message || payload);
    throw new Error("OPENAI_IMAGE_GENERATION_FAILED");
  }
  const images = (payload.data || []).map((item: Record<string, unknown>, index: number) => ({
    b64Json: item.b64_json,
    revisedPrompt: item.revised_prompt || "",
    mimeType: `image/${outputFormat === "jpg" ? "jpeg" : outputFormat}`,
    fileName: `ai-image-${String(index + 1).padStart(2, "0")}.${outputFormat === "jpeg" ? "jpg" : outputFormat}`,
    slideIndex: index,
    totalSlides: imageCount,
    provider: "openai",
    model,
    prompt,
    creativeSchemaVersion: creativeSchemaVersion || null,
  })).filter((item: Record<string, unknown>) => item.b64Json);
  return { images, model, size, quality };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const url = new URL(req.url);
    const action = url.pathname.split("/").filter(Boolean).at(-1);
    if (!["image", "creative"].includes(action || "") || req.method !== "POST") return json({ error: "NOT_FOUND" }, 404);

    const openaiKey = Deno.env.get("OPENAI_API_KEY");
    if (!openaiKey) return json({ error: "OPENAI_API_KEY_MISSING", fallbackAllowed: false }, 409);

    const { user, admin } = await requireRole(req, ["admin", "marketing", "technical_legal"]);
    const body = await req.json() as CreativeRequest;
    const mediaType = "image";
    const imageCount = clampImageCount(body.imageCount, mediaType);

    if (action === "image") {
      const imagePrompt = buildLegacyImagePrompt(body);
      const result = await generateImages(openaiKey, {
        prompt: imagePrompt,
        mediaType,
        imageCount,
      });
      await admin.from("ctz_audit_log").insert({
        actor_id: user.id,
        action: "ai.image.generated",
        target_type: "campaign",
        target_id: String((body.campaign?.id as string | undefined) || ""),
        details: {
          provider: "openai",
          model: result.model,
          size: result.size,
          quality: result.quality,
          imageCount: result.images.length,
          mediaType,
        },
      });
      return json({ provider: "openai", ...result });
    }

    const { creative, model: copyModel } = await generateCreativeCopy(openaiKey, body);
    const violations = findForbiddenClaims(creative, body.product || {});
    if (violations.length) {
      return json({
        error: "AI_CREATIVE_COMPLIANCE_FAILED",
        violations: violations.map((term) => ({
          platform: "product",
          severity: "block",
          rule: "product_forbidden_claim",
          term,
          message: `Hồ sơ sản phẩm cấm dùng "${term}".`,
        })),
        fallbackAllowed: false,
      }, 409);
    }
    const targetPlatforms = (body.platforms?.length ? body.platforms : [body.platform || "tiktok"])
      .filter((platform) => PLATFORM_RULES[platform]);
    const contentRuleResult = validateContentRules(creative, targetPlatforms);
    if (contentRuleResult.violations.length) {
      return json({
        error: "CONTENT_RULE_VIOLATION",
        violations: contentRuleResult.violations,
        fallbackAllowed: false,
      }, 409);
    }
    if (contentRuleResult.warnings.length) {
      creative.complianceNotes = [
        ...list(creative.complianceNotes),
        ...contentRuleResult.warnings.map((warning) => warning.message),
      ];
    }
    const creativeSchemaVersion = Number(creative.schemaVersion || 1);
    const imagePrompt = [
      creative.imagePrompt,
      "Create a complete realistic AI-generated marketing image, not a reusable template.",
      "Show CTZ brand/product recognition and the relevant crop problem context from the user's brief.",
      CTZ_PRODUCT_IDENTITY_GUIDANCE,
      productIdentityCue(body.product || {}, body.campaign || {}),
      CTZ_FARM_SCENE_GUIDANCE,
      "No fake third-party seal-like marks, no exaggerated efficacy claims, no long readable text blocks.",
    ].filter(Boolean).join("\n");
    const imageResult = await generateImages(openaiKey, {
      prompt: imagePrompt,
      mediaType,
      imageCount,
      creativeSchemaVersion,
    });

    await admin.from("ctz_audit_log").insert({
      actor_id: user.id,
      action: "ai.creative.generated",
      target_type: "campaign",
      target_id: String((body.campaign?.id as string | undefined) || ""),
      details: {
        provider: "openai",
        copyModel,
        imageModel: imageResult.model,
        imageCount: imageResult.images.length,
        mediaType,
        creativeSchemaVersion,
      },
    });

    return json({
      provider: "openai",
      copyModel,
      imageModel: imageResult.model,
      size: imageResult.size,
      quality: imageResult.quality,
      creative: {
        schemaVersion: creativeSchemaVersion,
        ...creative,
        imagePrompt,
      },
      images: imageResult.images,
    });
  } catch (error) {
    console.error("ctz-ai", error instanceof Error ? error.message : error);
    const message = error instanceof Error ? error.message : "UNKNOWN_ERROR";
    const status = message === "AUTH_REQUIRED" ? 401 : message === "INSUFFICIENT_PERMISSION" ? 403 : 500;
    return json({ error: status === 500 ? message : message, fallbackAllowed: false }, status);
  }
});
