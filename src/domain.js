import { validateContentRules } from "./content-rules.js";
import { buildCampaignComplianceText, buildProductLedCreativeDraft } from "./product-copy.js";

export const PRODUCT_STATUSES = ["draft", "technical_reviewed", "approved", "expired"];
export const CAMPAIGN_STATUSES = {
  DRAFT: "draft",
  MARKETING_APPROVED: "marketing_approved",
  READY: "ready",
  PUBLISHED: "published",
  FAILED: "failed",
};

const PLATFORM_RULES = {
  tiktok: { captionLimit: 2200, titleLimit: 90, format: "9:16 · 1080×1920", label: "TikTok" },
  facebook: { captionLimit: 63206, titleLimit: 255, format: "4:5 · 1080×1350", label: "Facebook" },
  youtube: { captionLimit: 5000, titleLimit: 100, format: "9:16 · 1080×1920", label: "YouTube Shorts" },
};

export function createId(prefix = "ctz") {
  if (prefix === "campaign" && globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function isProductPublishable(product) {
  return product?.status === "approved" &&
    product?.syncStatus === "synced" &&
    product?.mode === "existing_product" &&
    Array.isArray(product.approvedClaims) &&
    product.approvedClaims.length > 0 &&
    Boolean(product.approvedBy && product.approvedAt);
}

export function normalizeText(value = "") {
  return String(value).replace(/\s+/g, " ").trim();
}

export function analyzeMediaPrompt({ prompt = "", requestedMedia = "video", fallbackDurationSeconds = 30 } = {}) {
  const normalized = normalizeText(prompt).toLocaleLowerCase("vi");
  const warnings = [];
  const explicitVideo = /\b(video|clip|shorts?|reels?|tiktok)\b/i.test(normalized);
  const explicitImage = /\b(ảnh|hình|image|photo|poster|cuộn)\b/i.test(normalized);
  const mediaType = requestedMedia === "video"
    ? "video"
    : "image";

  const imageMatch = normalized.match(/(?:tạo|làm|render|xuất)?\s*(\d{1,2})\s*(?:tấm\s*)?(?:ảnh|hình|image|photo|poster|slide)/i) ||
    normalized.match(/(?:ảnh|hình|image|photo|poster|slide)\s*(?:số lượng|khoảng|tầm|là)?\s*(\d{1,2})/i);
  let imageCount = 1;
  if (imageMatch) imageCount = Number(imageMatch[1]);
  if (mediaType !== "video") {
    if (imageCount < 1) imageCount = 1;
    if (imageCount > 6) {
      warnings.push("Số lượng ảnh trong prompt hơi lớn; CTZ giới hạn 6 ảnh để demo chạy ổn định.");
      imageCount = 6;
    }
    if (explicitVideo && !explicitImage) {
      warnings.push("Prompt có nhắc video nhưng bạn đang chọn tạo ảnh; CTZ ưu tiên lựa chọn tạo ảnh.");
    }
  }

  const durationMatch = normalized.match(/(\d{1,3})\s*(?:giây|s\b|sec|second|seconds)/i) ||
    normalized.match(/(\d{1,2})\s*(?:phút|minute|minutes)/i);
  let durationSeconds = Number(fallbackDurationSeconds || 30);
  if (durationMatch) {
    durationSeconds = Number(durationMatch[1]);
    if (/(?:phút|minute|minutes)/i.test(durationMatch[0])) durationSeconds *= 60;
  }
  if (mediaType === "video") {
    if (durationSeconds < 5) {
      warnings.push("Thời lượng video quá ngắn; CTZ dùng tối thiểu 5 giây.");
      durationSeconds = 5;
    }
    if (durationSeconds > 45) {
      warnings.push("Thời lượng video quá dài cho demo local; CTZ giới hạn 45 giây.");
      durationSeconds = 45;
    }
    if (explicitImage && !explicitVideo) {
      warnings.push("Prompt có nhắc ảnh nhưng bạn đang chọn tạo video; CTZ ưu tiên lựa chọn tạo video.");
    }
  }

  return {
    mediaType,
    imageCount,
    durationSeconds,
    warnings,
  };
}

export function checkCompliance(text, product, platforms = []) {
  const normalized = normalizeText(text).toLocaleLowerCase("vi");
  const forbidden = product?.forbiddenClaims || [];
  const productViolations = forbidden.filter((claim) =>
    normalized.includes(normalizeText(claim).toLocaleLowerCase("vi"))
  );
  const platformRules = validateContentRules({ platforms, text });
  const violations = [
    ...productViolations,
    ...platformRules.violations.map((violation) => violation.message),
  ];
  return {
    passed: violations.length === 0,
    violations,
    warnings: [
      ...(product?.warnings?.length ? [...product.warnings] : []),
      ...platformRules.warnings.map((warning) => warning.message),
    ],
  };
}

export function buildComboProduct(primaryProduct, comboProducts = []) {
  const products = [primaryProduct, ...comboProducts].filter(Boolean);
  const uniqueProducts = [...new Map(products.map((product) => [product.id, product])).values()];
  if (uniqueProducts.length <= 1) return primaryProduct;
  const names = uniqueProducts.map((product) => product.name);
  const representative = uniqueProducts[0];
  return {
    ...representative,
    name: `Combo ${names.join(" + ")}`,
    comboProducts: uniqueProducts.map((product) => ({
      id: product.id,
      dossierId: product.dossierId,
      dossierVersion: product.version || 1,
      name: product.name,
      sku: product.sku,
      category: product.category,
      approvedClaims: product.approvedClaims || [],
      usageInstructions: product.usageInstructions || "",
      warnings: product.warnings || [],
      syncStatus: product.syncStatus,
      status: product.status,
    })),
    approvedClaims: [...new Set(uniqueProducts.flatMap((product) => product.approvedClaims || []))],
    forbiddenClaims: [...new Set(uniqueProducts.flatMap((product) => product.forbiddenClaims || []))],
    warnings: [...new Set(uniqueProducts.flatMap((product) => product.warnings || []))],
    hashtags: [...new Set(uniqueProducts.flatMap((product) => product.hashtags || []))],
    usageInstructions: uniqueProducts
      .map((product) => `${product.name}: ${product.usageInstructions || "Su dung theo huong dan tren nhan."}`)
      .join("\n"),
  };
}

function campaignAngle(goal) {
  const angles = {
    awareness: "Giới thiệu giải pháp rõ ràng, dễ nhớ",
    education: "Hướng dẫn sử dụng đúng theo hồ sơ sản phẩm",
    launch: "Ra mắt sản phẩm với điểm nổi bật đã được phê duyệt",
    conversion: "Khuyến khích khách hàng liên hệ để được tư vấn",
  };
  return angles[goal] || angles.awareness;
}

function generateCampaignLegacy({
  product,
  comboProducts = [],
  brief,
  goal = "awareness",
  platforms = ["tiktok"],
  generationMode = product?.mode || "existing_product",
  mediaType = "video",
  brand = {},
}) {
  const isConcept = generationMode === "new_product";
  const campaignProduct = buildComboProduct(product, comboProducts);
  const validationProducts = campaignProduct?.comboProducts?.length ? comboProducts : [product];
  if (!isConcept && validationProducts.some((item) => !isProductPublishable(item))) {
    throw new Error("Sản phẩm chưa có hồ sơ được duyệt nên không thể tạo nội dung xuất bản.");
  }

  const safeBrief = normalizeText(brief);
  const claim = product.approvedClaims?.[0] || product.shortDescription || "Concept sản phẩm đang phát triển";
  const usage = product.usageInstructions || "Thông tin sử dụng đang chờ bộ phận kỹ thuật hoàn thiện.";
  const warning = product.warnings?.[0] || "Nội dung concept nội bộ, không dùng để quảng cáo hoặc hướng dẫn sử dụng.";
  const hook = isConcept ? `[CONCEPT NỘI BỘ] ${product.name}` : `${product.name}: ${claim}`;
  const baseCaption = [
    hook,
    safeBrief ? safeBrief : campaignAngle(goal),
    `Hướng dẫn: ${usage}`,
    `Lưu ý: ${warning}`,
    brand.defaultCta || "Liên hệ đội ngũ CTZ để được tư vấn theo nhu cầu thực tế.",
  ].join("\n\n");
  const hashtags = [...new Set([...(brand.defaultHashtags || ["#CTZ", "#NongNghiep"]), ...(product.hashtags || [])])];
  const isImageMedia = mediaType === "image";
  const script = isImageMedia ? [] : [
    `0–03s · Hook: “${hook}”`,
    `03–10s · Cận cảnh bao bì và điểm nổi bật: ${claim}`,
    `10–18s · Hướng dẫn trên màn hình: ${usage}`,
    `18–24s · Cảnh báo an toàn: ${warning}`,
    "24–30s · CTA: Liên hệ để được tư vấn.",
  ];

  const variants = Object.fromEntries(platforms.map((platform) => {
    const rule = PLATFORM_RULES[platform];
    const title = platform === "youtube" ? hook.slice(0, rule.titleLimit) : hook;
    const caption = `${baseCaption}\n\n${hashtags.join(" ")}`.slice(0, rule.captionLimit);
    return [platform, { platform, title, caption, format: rule.format, label: rule.label }];
  }));

  const compliance = checkCompliance(
    Object.values(variants).map((item) => `${item.title} ${item.caption}`).join(" "),
    product,
    platforms
  );

  return {
    id: createId("campaign"),
    productId: product.id,
    dossierId: product.dossierId,
    dossierVersion: product.version || 1,
    generationMode,
    sourceSnapshot: structuredClone({
      productId: product.id,
      dossierId: product.dossierId,
      dossierVersion: product.version || 1,
      name: product.name,
      sku: product.sku,
      approvedClaims: product.approvedClaims || [],
      usageInstructions: product.usageInstructions || "",
      warnings: product.warnings || [],
      syncStatus: product.syncStatus,
      status: product.status,
    }),
    productName: product.name,
    brief: safeBrief,
    goal,
    platforms,
    mediaType,
    title: hook,
    caption: baseCaption,
    hashtags,
    script,
    variants,
    compliance,
    internalOnly: isConcept,
    status: CAMPAIGN_STATUSES.DRAFT,
    approvals: { boss: null, marketing: null, technical: null },
    version: 1,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export function generateCampaign({
  product,
  comboProducts = [],
  brief,
  goal = "awareness",
  platforms = ["tiktok"],
  generationMode = product?.mode || "existing_product",
  mediaType = "video",
  brand = {},
}) {
  const isConcept = generationMode === "new_product";
  const campaignProduct = buildComboProduct(product, comboProducts);
  const isCombo = (campaignProduct.comboProducts || []).length > 1;
  const validationProducts = isCombo ? comboProducts : [product];
  if (!isConcept && validationProducts.some((item) => !isProductPublishable(item))) {
    throw new Error("Sản phẩm chưa có hồ sơ được duyệt nên không thể tạo nội dung xuất bản.");
  }

  const safeBrief = normalizeText(brief);
  const claim = campaignProduct.approvedClaims?.[0] || campaignProduct.shortDescription || "Concept san pham dang phat trien";
  const usage = campaignProduct.usageInstructions || "Thong tin su dung dang cho bo phan ky thuat hoan thien.";
  const warning = campaignProduct.warnings?.[0] || "Noi dung concept noi bo, khong dung de quang cao hoac huong dan su dung.";
  const creativeDraft = buildProductLedCreativeDraft({
    product: campaignProduct,
    brief: safeBrief ? safeBrief : campaignAngle(goal),
    brand,
    platforms,
    isConcept,
  });
  const hook = creativeDraft.title;
  const baseCaption = creativeDraft.caption;
  const hashtags = creativeDraft.hashtags;
  const isImageMedia = mediaType === "image";
  const script = isImageMedia ? [] : [
    `0-03s - Hook: "${hook}"`,
    `03-10s - Can canh bao bi va diem noi bat: ${claim}`,
    `10-18s - Huong dan tren man hinh: ${usage}`,
    `18-24s - Canh bao an toan: ${warning}`,
    "24-30s - CTA: Lien he de duoc tu van.",
  ];

  const variants = Object.fromEntries(platforms.map((platform) => {
    const rule = PLATFORM_RULES[platform];
    const draftVariant = creativeDraft.platformVariants[platform] || {};
    const title = platform === "youtube" ? (draftVariant.title || hook).slice(0, rule.titleLimit) : (draftVariant.title || hook);
    const caption = (draftVariant.caption || `${baseCaption}\n\n${hashtags.join(" ")}`).slice(0, rule.captionLimit);
    return [platform, { platform, title, caption, format: rule.format, label: rule.label }];
  }));

  const campaign = {
    id: createId("campaign"),
    productId: product.id,
    dossierId: product.dossierId,
    dossierVersion: product.version || 1,
    productIds: isCombo ? campaignProduct.comboProducts.map((item) => item.id) : [product.id],
    comboProductIds: isCombo ? campaignProduct.comboProducts.map((item) => item.id) : [],
    generationMode,
    sourceSnapshot: structuredClone({
      productId: product.id,
      dossierId: product.dossierId,
      dossierVersion: product.version || 1,
      name: campaignProduct.name,
      sku: product.sku,
      approvedClaims: campaignProduct.approvedClaims || [],
      usageInstructions: campaignProduct.usageInstructions || "",
      warnings: campaignProduct.warnings || [],
      syncStatus: product.syncStatus,
      status: product.status,
      comboProducts: campaignProduct.comboProducts || [],
    }),
    productName: campaignProduct.name,
    brief: safeBrief,
    goal,
    platforms,
    mediaType,
    title: hook,
    caption: baseCaption,
    hashtags,
    script,
    variants,
    aiCreative: {
      schemaVersion: 1,
      imagePrompt: creativeDraft.imagePrompt,
      complianceNotes: creativeDraft.complianceNotes,
    },
    compliance: { passed: true, violations: [], warnings: [] },
    internalOnly: isConcept,
    status: CAMPAIGN_STATUSES.DRAFT,
    approvals: { boss: null, marketing: null, technical: null },
    version: 1,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  campaign.compliance = checkCompliance(buildCampaignComplianceText(campaign), campaignProduct, platforms);
  return campaign;
}

export function approveCampaign(campaign, stage, actor) {
  if (!["boss", "marketing", "technical"].includes(stage)) throw new Error("Bước duyệt không hợp lệ.");
  if (!campaign.compliance?.passed) throw new Error("Nội dung còn vi phạm kiểm tra tuân thủ.");
  if (stage === "boss" && campaign.generationMode === "new_product") {
    throw new Error("Concept sản phẩm mới chỉ dùng nội bộ và không thể duyệt xuất bản.");
  }
  if (stage === "technical" && !campaign.approvals.marketing) {
    throw new Error("Cần duyệt marketing trước khi duyệt kỹ thuật/pháp lý.");
  }
  if (stage === "technical" && campaign.generationMode === "new_product") {
    throw new Error("Concept sản phẩm mới chỉ dùng nội bộ và không thể duyệt xuất bản.");
  }
  if (campaign.status === CAMPAIGN_STATUSES.PUBLISHED) {
    throw new Error("Không thể duyệt lại nội dung đã đăng.");
  }

  const next = structuredClone(campaign);
  const approval = { actor, at: new Date().toISOString(), version: next.version };
  next.approvals[stage] = approval;
  if (stage === "boss") {
    next.approvals.marketing = approval;
    next.approvals.technical = approval;
    next.status = CAMPAIGN_STATUSES.READY;
  } else {
    next.status = stage === "technical" ? CAMPAIGN_STATUSES.READY : CAMPAIGN_STATUSES.MARKETING_APPROVED;
  }
  next.updatedAt = new Date().toISOString();
  return next;
}

export function editCampaign(campaign, changes) {
  if (campaign.status === CAMPAIGN_STATUSES.PUBLISHED) {
    throw new Error("Hãy tạo phiên bản mới thay vì sửa nội dung đã đăng.");
  }
  const next = structuredClone(campaign);
  Object.assign(next, changes);
  next.version += 1;
  next.approvals = { boss: null, marketing: null, technical: null };
  next.status = CAMPAIGN_STATUSES.DRAFT;
  next.updatedAt = new Date().toISOString();
  return next;
}

export function canPublish(campaign, connection, platform = "tiktok") {
  if (!campaign) return { allowed: false, reason: "Không tìm thấy chiến dịch." };
  if (campaign.generationMode === "new_product" || campaign.internalOnly) {
    return { allowed: false, reason: "Concept sản phẩm đang phát triển không được phép xuất bản." };
  }
  if (campaign.sourceSnapshot?.syncStatus !== "synced" || campaign.sourceSnapshot?.status !== "approved") {
    return { allowed: false, reason: "Hồ sơ sản phẩm chưa đồng bộ hoặc chưa được phê duyệt." };
  }
  const bossApproval = campaign.approvals?.boss;
  if (!bossApproval && (!campaign.approvals?.marketing || !campaign.approvals?.technical)) {
    return { allowed: false, reason: "Chiến dịch cần Boss duyệt trước khi xuất bản." };
  }
  if ((bossApproval && bossApproval.version !== campaign.version) ||
      (!bossApproval && (
        campaign.approvals.marketing.version !== campaign.version ||
        campaign.approvals.technical.version !== campaign.version
      ))) {
    return { allowed: false, reason: "Phê duyệt không còn khớp với phiên bản hiện tại." };
  }
  if (!campaign.compliance?.passed) return { allowed: false, reason: "Kiểm tra tuân thủ chưa đạt." };
  if (!connection?.connected) return { allowed: false, reason: `Chưa kết nối ${platform}.` };
  if (connection.expiresAt && new Date(connection.expiresAt) <= new Date()) {
    return { allowed: false, reason: "Phiên kết nối đã hết hạn. Vui lòng kết nối lại." };
  }
  return { allowed: true, reason: "" };
}

export function enqueuePublication({ campaign, platform, connection, existingJobs = [] }) {
  const permission = canPublish(campaign, connection, platform);
  if (!permission.allowed) throw new Error(permission.reason);
  if (!campaign.platforms.includes(platform)) throw new Error("Chiến dịch không có phiên bản cho nền tảng này.");

  const idempotencyKey = `${campaign.id}:${campaign.version}:${platform}`;
  const duplicate = existingJobs.find((job) =>
    job.idempotencyKey === idempotencyKey && ["queued", "processing", "published"].includes(job.status)
  );
  if (duplicate) return { job: duplicate, duplicate: true };

  return {
    duplicate: false,
    job: {
      id: createId("publish"),
      idempotencyKey,
      campaignId: campaign.id,
      campaignVersion: campaign.version,
      platform,
      visibility: connection.audited ? "public" : "private",
      status: "queued",
      attempts: 0,
      createdAt: new Date().toISOString(),
    },
  };
}

export function isReadyMediaAsset(asset, platform = "youtube") {
  if (!asset) return false;
  const assetPlatform = asset.platform || asset.providerPlatform;
  const status = asset.status || "ready";
  const type = asset.media_type || asset.mediaType || asset.asset_type;
  if (status !== "ready") return false;
  if (assetPlatform && assetPlatform !== platform) return false;
  if (platform === "youtube") return type === "video" || asset.asset_type === "video";
  return ["image", "carousel", "video"].includes(type) || ["image", "video"].includes(asset.asset_type);
}

export function canPublishWithMedia(campaign, connection, mediaAsset, platform = "youtube") {
  const base = canPublish(campaign, connection, platform);
  if (!base.allowed) return base;
  if (!isReadyMediaAsset(mediaAsset, platform)) {
    return {
      allowed: false,
      reason: platform === "youtube" ? "Cần media video ready để đăng YouTube." : "Cần media ready để đăng nền tảng này.",
    };
  }
  return { allowed: true, reason: "" };
}

export function canEditCampaign(role) {
  return ["admin", "marketing", "technical_legal"].includes(role);
}

export function canDeleteCampaign(campaign, role) {
  return ["admin", "marketing"].includes(role) && campaign?.status !== CAMPAIGN_STATUSES.PUBLISHED;
}

export function processDemoPublication(job) {
  return {
    ...job,
    status: "published",
    attempts: job.attempts + 1,
    externalId: `demo_${Math.random().toString(36).slice(2, 12)}`,
    publishedAt: new Date().toISOString(),
  };
}

export function createAuditEvent(action, actor, details = {}) {
  return {
    id: createId("audit"),
    action,
    actor,
    details,
    at: new Date().toISOString(),
  };
}

export function statusLabel(status) {
  return ({
    draft: "Bản nháp",
    marketing_approved: "Đã duyệt marketing",
    ready: "Sẵn sàng đăng",
    published: "Đã đăng",
    failed: "Đăng lỗi",
    technical_reviewed: "Đã duyệt kỹ thuật",
    approved: "Đã phê duyệt",
    expired: "Hết hiệu lực",
    archived: "Đã lưu trữ",
  })[status] || status;
}
