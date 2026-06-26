import { describe, expect, it } from "vitest";
import { validateContentRules, validatePlatformContentRules } from "../src/content-rules.js";
import { checkCompliance } from "../src/domain.js";

describe("platform content rules", () => {
  it("blocks forbidden TikTok cosmetic claims", () => {
    const result = validatePlatformContentRules({
      platform: "tiktok",
      text: "Sản phẩm hỗ trợ trị viêm và chữa bệnh nhanh.",
    });

    expect(result.passed).toBe(false);
    expect(result.violations.map((item) => item.term)).toContain("trị viêm");
    expect(result.violations.map((item) => item.term)).toContain("chữa bệnh");
  });

  it("warns for risky TikTok wording without hard-blocking", () => {
    const result = validatePlatformContentRules({
      platform: "tiktok",
      text: "Mua ngay trong live để nhận ưu đãi.",
    });

    expect(result.passed).toBe(true);
    expect(result.violations).toHaveLength(0);
    expect(result.warnings.map((item) => item.term)).toContain("mua ngay");
  });

  it("blocks off-platform and sensitive TikTok information", () => {
    const result = validateContentRules({
      platforms: ["tiktok"],
      text: "Nhắn Zalo hoặc quét QR để nhận tư vấn.",
    });

    expect(result.passed).toBe(false);
    expect(result.violations.map((item) => item.rule)).toContain("blocked_platform_mention");
    expect(result.violations.map((item) => item.rule)).toContain("sensitive_information");
  });

  it("adds platform violations to campaign compliance", () => {
    const compliance = checkCompliance("Caption TikTok nói trị viêm.", {
      forbiddenClaims: [],
      warnings: [],
    }, ["tiktok"]);

    expect(compliance.passed).toBe(false);
    expect(compliance.violations.join(" ")).toContain("trị viêm");
  });
});
