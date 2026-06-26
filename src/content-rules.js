export const PLATFORM_CONTENT_RULES = {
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

export function normalizeRuleText(value = "") {
  return String(value).replace(/\s+/g, " ").trim().toLocaleLowerCase("vi");
}

function textIncludesTerm(text, term) {
  return normalizeRuleText(text).includes(normalizeRuleText(term));
}

export function validatePlatformContentRules({ platform = "tiktok", text = "" } = {}) {
  const rules = PLATFORM_CONTENT_RULES[platform];
  if (!rules) return { passed: true, violations: [], warnings: [] };

  const normalized = normalizeRuleText(text);
  const forbidden = rules.forbiddenTerms
    .filter((term) => textIncludesTerm(normalized, term))
    .map((term) => ({
      platform,
      severity: "block",
      rule: "forbidden_term",
      term,
      message: `${rules.label}: không dùng "${term}".`,
    }));

  const blockedPlatforms = rules.blockedPlatformMentions
    .filter((term) => textIncludesTerm(normalized, term))
    .map((term) => ({
      platform,
      severity: "block",
      rule: "blocked_platform_mention",
      term,
      message: `${rules.label}: không nhắc nền tảng "${term}".`,
    }));

  const sensitive = rules.sensitivePatterns
    .filter(({ pattern }) => pattern.test(text))
    .map(({ label }) => ({
      platform,
      severity: "block",
      rule: "sensitive_information",
      term: label,
      message: `${rules.label}: không để lộ ${label}.`,
    }));

  const warnings = rules.riskyTerms
    .filter((term) => textIncludesTerm(normalized, term))
    .map((term) => ({
      platform,
      severity: "warn",
      rule: "risky_term",
      term,
      message: `${rules.label}: nên thay "${term}" bằng diễn đạt trung tính hơn.`,
    }));

  const violations = [...forbidden, ...blockedPlatforms, ...sensitive];
  return {
    passed: violations.length === 0,
    violations,
    warnings,
  };
}

export function validateContentRules({ platforms = [], text = "" } = {}) {
  const uniquePlatforms = [...new Set(platforms)].filter((platform) => PLATFORM_CONTENT_RULES[platform]);
  const results = uniquePlatforms.map((platform) => validatePlatformContentRules({ platform, text }));
  const violations = results.flatMap((result) => result.violations);
  const warnings = results.flatMap((result) => result.warnings);
  return {
    passed: violations.length === 0,
    violations,
    warnings,
  };
}
