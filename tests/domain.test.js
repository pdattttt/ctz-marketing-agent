import { describe, expect, it } from "vitest";
import {
  buildCampaignComplianceText,
  buildProductLedCreativeDraft,
} from "../src/product-copy.js";

import {
  approveCampaign,
  analyzeMediaPrompt,
  canDeleteCampaign,
  canEditCampaign,
  canPublish,
  checkCompliance,
  editCampaign,
  enqueuePublication,
  generateCampaign,
  canPublishWithMedia,
  isReadyMediaAsset,
  isProductPublishable,
} from "../src/domain.js";

const approvedProduct = {
  id: "approved-product",
  dossierId: "dossier-approved",
  name: "CTZ Safe",
  mode: "existing_product",
  status: "approved",
  syncStatus: "synced",
  version: 3,
  approvedBy: "Kỹ thuật",
  approvedAt: "2026-06-20T00:00:00.000Z",
  approvedClaims: ["Hỗ trợ quy trình chăm sóc cây trồng"],
  forbiddenClaims: ["cam kết 100%", "an toàn tuyệt đối"],
  usageInstructions: "Sử dụng đúng hướng dẫn trên nhãn.",
  warnings: ["Đọc kỹ nhãn và trang bị bảo hộ."],
  hashtags: ["#CTZSafe"],
};

const connection = {
  connected: true,
  audited: false,
  expiresAt: new Date(Date.now() + 60_000).toISOString(),
};

function readyCampaign() {
  let campaign = generateCampaign({
    product: approvedProduct,
    brief: "Giới thiệu gần gũi",
    platforms: ["tiktok"],
  });
  campaign = approveCampaign(campaign, "boss", "Boss");
  return campaign;
}

describe("product content guardrails", () => {
  it("turns CT Root Prime durian root prompts into problem-led copy", () => {
    const draft = buildProductLedCreativeDraft({
      product: {
        name: "CT Root Prime",
        approvedClaims: ["Hỗ trợ bộ rễ trong chương trình chăm sóc cây trồng"],
        usageInstructions: "Sử dụng đúng hướng dẫn trên nhãn và tài liệu kỹ thuật đã được phê duyệt.",
        warnings: ["Đọc kỹ nhãn; dùng đúng liều lượng và trang bị bảo hộ phù hợp."],
        hashtags: ["#CTRootPrime"],
      },
      brief: "Cây sầu riêng rễ yếu thì làm sao sau mưa kéo dài",
      platforms: ["tiktok"],
    });

    expect(draft.title).toBe("Cây sầu riêng rễ yếu thì chăm lại từ đâu?");
    expect(draft.caption).toContain("CT Root Prime");
    expect(draft.caption).toContain("Hỗ trợ bộ rễ");
    expect(draft.imagePrompt).toContain("sầu riêng");
    expect(draft.imagePrompt).toContain("Do not invent product label details");
    expect(draft.hashtags).toContain("#CTRootPrime");
  });

  it("only accepts a fully approved product dossier", () => {
    expect(isProductPublishable(approvedProduct)).toBe(true);
    expect(isProductPublishable({ ...approvedProduct, status: "draft" })).toBe(false);
    expect(isProductPublishable({ ...approvedProduct, approvedClaims: [] })).toBe(false);
    expect(isProductPublishable({ ...approvedProduct, syncStatus: "conflict" })).toBe(false);
    expect(isProductPublishable({ ...approvedProduct, mode: "new_product" })).toBe(false);
  });

  it("blocks campaign generation for an unapproved product", () => {
    expect(() => generateCampaign({
      product: { ...approvedProduct, status: "draft" },
      brief: "Tạo bài quảng bá",
      platforms: ["tiktok"],
    })).toThrow(/chưa có hồ sơ được duyệt/i);
  });

  it("detects forbidden claims", () => {
    expect(checkCompliance("Sản phẩm cam kết 100% hiệu quả", approvedProduct))
      .toEqual(expect.objectContaining({ passed: false, violations: ["cam kết 100%"] }));
  });

  it("generates content from approved claims with mandatory safety text", () => {
    const campaign = generateCampaign({
      product: approvedProduct,
      brief: "Tạo video 30 giây",
      platforms: ["tiktok", "youtube"],
    });
    expect(campaign.caption).toContain(approvedProduct.approvedClaims[0]);
    expect(campaign.caption).toContain(approvedProduct.warnings[0]);
    expect(campaign.variants.tiktok.format).toContain("9:16");
    expect(campaign.compliance.passed).toBe(true);
    expect(campaign.dossierVersion).toBe(3);
    expect(campaign.sourceSnapshot.syncStatus).toBe("synced");
  });

  it("generates image content with title, caption and hashtags but no video script", () => {
    const campaign = generateCampaign({
      product: approvedProduct,
      brief: "Tạo 3 ảnh giới thiệu sản phẩm",
      platforms: ["facebook"],
      mediaType: "image",
    });
    expect(campaign.title).toContain(approvedProduct.name);
    expect(campaign.caption).toContain(approvedProduct.approvedClaims[0]);
    expect(campaign.hashtags).toContain("#CTZSafe");
    expect(campaign.script).toEqual([]);
    expect(campaign.mediaType).toBe("image");
    expect(campaign.aiCreative.imagePrompt).toContain(approvedProduct.name);
  });

  it("includes the AI image prompt in campaign compliance text", () => {
    const campaign = generateCampaign({
      product: approvedProduct,
      brief: "Tạo ảnh giới thiệu sản phẩm",
      platforms: ["tiktok"],
      mediaType: "image",
    });
    campaign.aiCreative.imagePrompt = `Visual direction: ${approvedProduct.forbiddenClaims[0]} phuc hoi.`;
    const compliance = checkCompliance(buildCampaignComplianceText(campaign), approvedProduct, ["tiktok"]);
    expect(compliance.passed).toBe(false);
    expect(compliance.violations).toContain(approvedProduct.forbiddenClaims[0]);
  });


  it("generates a combo campaign from multiple approved products", () => {
    const secondProduct = {
      ...approvedProduct,
      id: "approved-product-2",
      dossierId: "dossier-approved-2",
      name: "CTZ Root",
      sku: "ROOT-01",
      approvedClaims: ["Ho tro bo re"],
      hashtags: ["#CTZRoot"],
    };
    const campaign = generateCampaign({
      product: approvedProduct,
      comboProducts: [approvedProduct, secondProduct],
      brief: "Tao anh combo san pham tren vuon sau rieng",
      platforms: ["tiktok"],
      mediaType: "image",
    });
    expect(campaign.productName).toContain("Combo");
    expect(campaign.comboProductIds).toEqual(["approved-product", "approved-product-2"]);
    expect(campaign.sourceSnapshot.comboProducts).toHaveLength(2);
    expect(campaign.caption).toContain("CTZ Root");
    expect(campaign.hashtags).toContain("#CTZRoot");
    expect(campaign.compliance.passed).toBe(true);
  });

  it("allows an R&D concept but marks it internal-only", () => {
    const campaign = generateCampaign({
      product: {
        ...approvedProduct,
        id: "rnd",
        dossierId: "rnd-dossier",
        mode: "new_product",
        status: "draft",
        syncStatus: "pending_export",
        approvedClaims: [],
      },
      brief: "Tạo concept bao bì",
      generationMode: "new_product",
      platforms: ["tiktok"],
    });
    expect(campaign.internalOnly).toBe(true);
    expect(campaign.title).toContain("CONCEPT NỘI BỘ");
    expect(canPublish(campaign, connection).reason).toMatch(/không được phép xuất bản/i);
  });
});

describe("Boss approval workflow", () => {
  it("marks a compliant approved-product campaign ready when Boss approves it", () => {
    const campaign = readyCampaign();
    expect(campaign.status).toBe("ready");
    expect(campaign.approvals.boss).toEqual(expect.objectContaining({
      actor: "Boss",
      version: campaign.version,
    }));
    expect(canPublish(campaign, connection).allowed).toBe(true);
  });

  it("requires marketing approval before technical approval", () => {
    const campaign = generateCampaign({
      product: approvedProduct,
      brief: "Tạo video",
      platforms: ["tiktok"],
    });
    expect(() => approveCampaign(campaign, "technical", "Kỹ thuật")).toThrow(/marketing trước/i);
  });

  it("never technically approves an R&D concept", () => {
    let campaign = generateCampaign({
      product: { ...approvedProduct, mode: "new_product", status: "draft", syncStatus: "pending_export" },
      brief: "Concept nội bộ",
      generationMode: "new_product",
      platforms: ["tiktok"],
    });
    campaign = approveCampaign(campaign, "marketing", "Marketing");
    expect(() => approveCampaign(campaign, "technical", "Kỹ thuật")).toThrow(/chỉ dùng nội bộ/i);
  });

  it("resets Boss approval after editing and increments the version", () => {
    const campaign = readyCampaign();
    const edited = editCampaign(campaign, { title: "Tiêu đề mới" });
    expect(edited.version).toBe(campaign.version + 1);
    expect(edited.approvals).toEqual({ boss: null, marketing: null, technical: null });
    expect(edited.status).toBe("draft");
  });

  it("does not publish without Boss approval", () => {
    const draft = generateCampaign({
      product: approvedProduct,
      brief: "Tạo video",
      platforms: ["tiktok"],
    });
    expect(canPublish(draft, connection).allowed).toBe(false);
  });
});

describe("safe publishing queue", () => {
  it("stops when the connection token is expired", () => {
    const expired = { ...connection, expiresAt: "2020-01-01T00:00:00.000Z" };
    expect(canPublish(readyCampaign(), expired)).toEqual(expect.objectContaining({
      allowed: false,
      reason: expect.stringMatching(/hết hạn/i),
    }));
  });

  it("uses private visibility for an unaudited TikTok app", () => {
    const { job } = enqueuePublication({
      campaign: readyCampaign(),
      platform: "tiktok",
      connection,
      existingJobs: [],
    });
    expect(job.visibility).toBe("private");
  });

  it("returns the existing job instead of enqueueing a duplicate", () => {
    const campaign = readyCampaign();
    const first = enqueuePublication({ campaign, platform: "tiktok", connection, existingJobs: [] });
    const second = enqueuePublication({
      campaign,
      platform: "tiktok",
      connection,
      existingJobs: [{ ...first.job, status: "published" }],
    });
    expect(second.duplicate).toBe(true);
    expect(second.job.id).toBe(first.job.id);
  });

  it("isolates a platform job by campaign version and platform", () => {
    const campaign = readyCampaign();
    const tiktok = enqueuePublication({ campaign, platform: "tiktok", connection, existingJobs: [] });
    const nextVersion = { ...campaign, version: 2 };
    nextVersion.approvals = {
      marketing: { actor: "M", at: "", version: 2 },
      technical: { actor: "T", at: "", version: 2 },
    };
    const next = enqueuePublication({
      campaign: nextVersion,
      platform: "tiktok",
      connection,
      existingJobs: [{ ...tiktok.job, status: "published" }],
    });
    expect(next.duplicate).toBe(false);
    expect(next.job.idempotencyKey).not.toBe(tiktok.job.idempotencyKey);
  });

  it("blocks YouTube publishing without a ready video asset", () => {
    expect(canPublishWithMedia(readyCampaign(), connection, null, "youtube")).toEqual(expect.objectContaining({
      allowed: false,
      reason: expect.stringMatching(/video ready/i),
    }));
    expect(isReadyMediaAsset({ asset_type: "image", status: "ready", platform: "youtube" }, "youtube")).toBe(false);
  });

  it("allows YouTube publishing with a ready local video asset", () => {
    const media = {
      id: "asset-video",
      asset_type: "video",
      media_type: "video",
      status: "ready",
      platform: "youtube",
      mime_type: "video/webm",
    };
    expect(isReadyMediaAsset(media, "youtube")).toBe(true);
    expect(canPublishWithMedia(readyCampaign(), connection, media, "youtube").allowed).toBe(true);
  });
});

describe("AI media prompt analysis", () => {
  it("keeps multi-image prompts as image media with a bounded count", () => {
    expect(analyzeMediaPrompt({
      prompt: "Tạo 5 ảnh cuộn giới thiệu sản phẩm",
      requestedMedia: "image",
    })).toEqual(expect.objectContaining({
      mediaType: "image",
      imageCount: 5,
    }));
  });

  it("caps too many requested images for local demo stability", () => {
    const plan = analyzeMediaPrompt({
      prompt: "Tạo 12 ảnh poster",
      requestedMedia: "image",
    });
    expect(plan.imageCount).toBe(6);
    expect(plan.warnings.join(" ")).toMatch(/giới hạn 6 ảnh/i);
  });

  it("uses prompt duration for video but keeps it reasonable", () => {
    expect(analyzeMediaPrompt({
      prompt: "Tạo video 20 giây",
      requestedMedia: "video",
      fallbackDurationSeconds: 30,
    })).toEqual(expect.objectContaining({
      mediaType: "video",
      durationSeconds: 20,
    }));
    expect(analyzeMediaPrompt({
      prompt: "Tạo video 90 giây",
      requestedMedia: "video",
    }).durationSeconds).toBe(45);
  });
});

describe("campaign edit and delete permissions", () => {
  it("limits campaign editing to workflow roles", () => {
    expect(canEditCampaign("admin")).toBe(true);
    expect(canEditCampaign("marketing")).toBe(true);
    expect(canEditCampaign("technical_legal")).toBe(true);
    expect(canEditCampaign("viewer")).toBe(false);
  });

  it("allows only admin or marketing to delete unpublished approval projects", () => {
    const campaign = readyCampaign();
    expect(canDeleteCampaign(campaign, "admin")).toBe(true);
    expect(canDeleteCampaign(campaign, "marketing")).toBe(true);
    expect(canDeleteCampaign(campaign, "technical_legal")).toBe(false);
    expect(canDeleteCampaign({ ...campaign, status: "published" }, "admin")).toBe(false);
  });
});
