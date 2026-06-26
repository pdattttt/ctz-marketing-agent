import { describe, expect, it } from "vitest";
import {
  applyCreativeToCampaign,
  mapAiImagesToRenderedAssets,
  normalizeCreativePayload,
} from "../src/ai-image.js";

describe("AI image helpers", () => {
  it("maps OpenAI base64 images into generated media assets", async () => {
    const assets = mapAiImagesToRenderedAssets({
      mediaType: "image",
      platform: "tiktok",
      images: [
        {
          b64Json: btoa("fake png bytes"),
          mimeType: "image/png",
          fileName: "ai-image-01.png",
          slideIndex: 0,
          model: "gpt-image-2",
          prompt: "Create a full AI image",
          creativeSchemaVersion: 1,
        },
      ],
    });

    expect(assets).toHaveLength(1);
    expect(assets[0]).toMatchObject({
      assetType: "image",
      mediaType: "image",
      platform: "tiktok",
      fileName: "ai-image-01.png",
      aiProvider: "openai",
      aiModel: "gpt-image-2",
      aiPrompt: "Create a full AI image",
      creativeSchemaVersion: 1,
      slideIndex: 0,
      totalSlides: 1,
    });
    expect(assets[0].blob).toBeInstanceOf(Blob);
    expect(assets[0].blob.type).toBe("image/png");
    expect(await assets[0].blob.text()).toBe("fake png bytes");
  });

  it("validates the creative payload schema used by AI-first generation", () => {
    expect(() => normalizeCreativePayload({ title: "Only title" }, ["tiktok"]))
      .toThrow(/caption/i);

    const creative = normalizeCreativePayload({
      analysis: {
        crop: "sau rieng",
        fieldProblem: "ap luc vung re sau mua",
        sceneDo: ["vuon sach sau mua"],
        sceneAvoid: ["re tran dang so"],
      },
      title: "CT Root Prime cho vuon cay khoe",
      caption: "Gioi thieu ngan gon dua tren ho so da duyet.",
      hashtags: ["#CTZ", "#NongNghiep"],
      platformVariants: {
        tiktok: { title: "TikTok title", caption: "TikTok caption" },
      },
      imagePrompt: "Realistic agricultural product image.",
      complianceNotes: ["Only approved claims."],
    }, ["tiktok", "youtube"]);

    expect(creative.platformVariants.tiktok.title).toBe("TikTok title");
    expect(creative.platformVariants.youtube.caption).toContain("#CTZ");
    expect(creative.analysis.fieldProblem).toBe("ap luc vung re sau mua");
  });

  it("applies AI creative copy to an existing campaign without changing workflow fields", () => {
    const campaign = {
      id: "campaign-1",
      productId: "product-1",
      platforms: ["tiktok"],
      title: "Old title",
      caption: "Old caption",
      hashtags: ["#Old"],
      status: "draft",
      approvals: { marketing: null, technical: null },
      variants: {
        tiktok: { platform: "tiktok", title: "Old title", caption: "Old caption", label: "TikTok" },
      },
    };

    const next = applyCreativeToCampaign(campaign, {
      analysis: {
        crop: "sau rieng",
        sceneAvoid: ["uprooted trees"],
      },
      title: "AI title",
      caption: "AI caption",
      hashtags: ["#AI", "#CTZ"],
      platformVariants: {
        tiktok: { title: "AI TikTok title", caption: "AI TikTok caption" },
      },
      imagePrompt: "Complete AI image prompt",
      complianceNotes: ["Checked"],
    });

    expect(next.title).toBe("AI title");
    expect(next.variants.tiktok.title).toBe("AI TikTok title");
    expect(next.status).toBe("draft");
    expect(next.approvals).toEqual(campaign.approvals);
    expect(next.aiCreative.imagePrompt).toBe("Complete AI image prompt");
    expect(next.aiCreative.analysis.crop).toBe("sau rieng");
  });
});
