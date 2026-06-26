const ROOT_TERMS = /\b(r[eễe]\s*y[eếe]u|bo re|b[oộ]\s*r[eễ]|ra r[eễe]|ch[aậ]m\s*ra\s*r[eễe]|ph[uụ]c\s*h[oồ]i|sau\s*m[uư]a|ng[aậ]p|waterlog)/i;

export const CTZ_PRODUCT_COPY_GUIDANCE = [
  "Start from the farmer's real crop problem, not from a generic product slogan.",
  "Use the product name, crop context, approved claims, usage instructions, warnings, CTZ CTA, and hashtags.",
  "Prefer problem-led Vietnamese titles such as 'Cay sau rieng re yeu thi cham lai tu dau?'.",
  "Use cautious support wording: ho tro, gop phan, dong hanh, trong chuong trinh cham soc.",
  "Do not invent dosage, timing, ingredient percentages, disease cure, guaranteed recovery, or yield claims.",
  "Always include label guidance and PPE/safety reminders when product-use content is created.",
  "For image prompts, keep CTZ brand recognition visible and make the crop context practical for Vietnamese farmers.",
].join("\n");

function clean(value = "") {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function first(list = [], fallback = "") {
  return Array.isArray(list) && list.length ? clean(list[0]) : fallback;
}

export function inferCropContext({ brief = "", product = {} } = {}) {
  const text = `${brief} ${product.name || ""} ${(product.audience || []).join(" ")}`.toLocaleLowerCase("vi");
  if (/s[ầa]u\s*ri[êe]ng|sau\s*rieng|durian/.test(text)) return "sầu riêng";
  if (/c[aà]\s*ph[êe]|ca\s*phe|coffee/.test(text)) return "cà phê";
  if (/h[oồ]\s*ti[êe]u|ho\s*tieu|pepper/.test(text)) return "hồ tiêu";
  if (/l[uú]a|rice/.test(text)) return "lúa";
  if (/rau|vegetable/.test(text)) return "rau màu";
  return "cây trồng";
}

export function inferFieldProblem({ brief = "" } = {}) {
  const text = clean(brief).toLocaleLowerCase("vi");
  if (ROOT_TERMS.test(text)) return "rễ yếu";
  if (/v[aà]ng\s*l[aá]|ch[aậ]m\s*l[oớ]n|xu[oố]ng\s*s[uứ]c/.test(text)) return "cây xuống sức";
  if (/sau\s*thu\s*ho[aạ]ch|post[\s-]?harvest/.test(text)) return "cần phục hồi sau thu hoạch";
  if (/m[uư]a|ng[aậ]p|[uú]ng/.test(text)) return "stress sau mưa";
  return "";
}

export function buildProblemLedTitle({ product, crop, problem, isConcept = false } = {}) {
  if (isConcept) return `[CONCEPT NỘI BỘ] ${product?.name || "CTZ"}`;
  if (crop === "sầu riêng" && problem === "rễ yếu") return "Cây sầu riêng rễ yếu thì chăm lại từ đâu?";
  if (crop === "sầu riêng" && problem) return `Vườn sầu riêng ${problem}: nhà vườn nên lưu ý gì?`;
  if (problem) return `${crop[0]?.toLocaleUpperCase("vi") || "C"}${crop.slice(1)} ${problem}: bà con nên bắt đầu từ đâu?`;
  return `${product?.name || "CTZ"}: hỗ trợ chăm sóc ${crop}`;
}

export function buildProductLedCreativeDraft({
  product = {},
  brief = "",
  brand = {},
  platforms = ["tiktok"],
  isConcept = false,
} = {}) {
  const crop = inferCropContext({ brief, product });
  const problem = inferFieldProblem({ brief });
  const title = buildProblemLedTitle({ product, crop, problem, isConcept });
  const claim = first(product.approvedClaims, product.shortDescription || "hỗ trợ trong chương trình chăm sóc cây trồng");
  const usage = clean(product.usageInstructions) || "Sử dụng đúng hướng dẫn trên nhãn và tài liệu kỹ thuật đã được phê duyệt.";
  const warning = first(product.warnings, brand.mandatoryDisclaimer || "Đọc kỹ nhãn; dùng đúng liều lượng và trang bị bảo hộ phù hợp.");
  const cta = clean(brand.defaultCta) || "Liên hệ đội ngũ CTZ để được tư vấn theo nhu cầu thực tế.";
  const hashtags = [...new Set([...(brand.defaultHashtags || ["#CTZ", "#NongNghiep"]), ...(product.hashtags || [])])];
  const packageCue = String(product.name || "").toLowerCase().includes("ct root prime")
    ? "For CT Root Prime packaging, preserve a white 5-liter jerrycan, white cap upper left, molded handle upper right, large white label with dark-green curved lower band, CT shield logo, large dark-green CT ROOT PRIME text, root illustration near the bottom center, and 5 LIT text lower right when packaging is visible."
    : "";
  const comboProducts = product.comboProducts || [];
  const comboLine = comboProducts.length > 1
    ? `\n\nBộ sản phẩm liên quan: ${comboProducts.map((item) => item.name).join(", ")}.`
    : "";
  const problemLine = problem
    ? `Khi ${crop} có dấu hiệu ${problem}, bà con nên kiểm tra điều kiện vườn, độ ẩm vùng rễ và sức sinh trưởng của cây trước khi điều chỉnh chương trình chăm sóc.`
    : `Với ${crop}, việc quan sát vườn thường xuyên giúp bà con chọn đúng thời điểm chăm sóc và hỗ trợ cây.`;
  const caption = [
    problemLine,
    `${product.name || "Sản phẩm CTZ"} đồng hành cùng nhà vườn với vai trò ${claim}.${comboLine}`,
    `Hướng dẫn: ${usage}`,
    `Lưu ý: ${warning}`,
    cta,
  ].join("\n\n");
  const imagePrompt = [
    `Create a realistic vertical 9:16 CTZ agricultural marketing image for ${product.name || "CTZ product"}.`,
    `Crop context: Vietnamese ${crop} orchard or field; farmer-friendly root-zone care situation when relevant.`,
    `Farmer problem context: ${problem || clean(brief) || "practical crop care need"}.`,
    `Approved product role only: ${claim}.`,
    "Show clear CTZ brand presence and product packaging as the main subject; keep the visual credible for Vietnamese farmers.",
    packageCue,
    "Do not invent product label details, dosage text, scan-code marks, third-party seal-like marks, ingredient panels, or detailed packaging artwork. If an approved packshot is unavailable, keep packaging conservative with only CTZ and the product name readable.",
    "Keep the durian/root-zone scene positive and commercial: no uprooted trees, scary exposed root masses, dead roots, decaying soil, dark muddy holes, or horror-like plant anatomy. Prefer healthy durian orchard after rain, clean soil, mulch, drainage line, farmer inspecting soil moisture, and soft natural light.",
    "Do not render long captions, hashtags, phone numbers, scannable codes, dosage, unapproved efficacy claims, or exaggerated before/after results inside the image.",
  ].join("\n");
  const platformVariants = Object.fromEntries((platforms || ["tiktok"]).map((platform) => [
    platform,
    {
      title,
      caption: `${caption}\n\n${hashtags.join(" ")}`,
    },
  ]));

  return {
    title,
    angle: problem ? `${crop} - ${problem}` : `${crop} - product support`,
    caption,
    hashtags,
    imagePrompt,
    complianceNotes: ["Generated from approved product facts with cautious support wording."],
    platformVariants,
  };
}

export function buildCampaignComplianceText(campaign = {}) {
  return [
    campaign.title,
    campaign.caption,
    ...(campaign.hashtags || []),
    campaign.aiCreative?.imagePrompt,
    ...Object.values(campaign.variants || {}).flatMap((variant) => [variant.title, variant.caption]),
  ].filter(Boolean).join(" ");
}
