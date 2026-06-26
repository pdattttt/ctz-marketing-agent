import { describe, expect, it } from "vitest";
import {
  buildCtzGeminiPrompt,
  extractGeminiImage,
  geminiProviderAvailable,
  generateGeminiCreative,
  generateGeminiImage,
  resolveGeminiConfig,
} from "../scripts/gemini-provider.mjs";

describe("gemini provider adapter", () => {
  it("resolves Gemini config without exposing a browser dependency", () => {
    const config = resolveGeminiConfig({
      GEMINI_API_KEY: "test-key",
      CTZ_GEMINI_IMAGE_MODEL: "gemini-image-test",
      CTZ_GEMINI_IMAGE_MIME_TYPE: "image/jpeg",
      CTZ_GEMINI_TEXT_MODEL: "gemini-text-test",
      CTZ_GEMINI_VIDEO_MODEL: "veo-test",
    });
    expect(config).toMatchObject({
      apiKey: "test-key",
      textModel: "gemini-text-test",
      imageModel: "gemini-image-test",
      imageMimeType: "image/jpeg",
      videoModel: "veo-test",
    });
    expect(geminiProviderAvailable({ GEMINI_API_KEY: "" })).toBe(false);
  });

  it("builds a CTZ-safe agricultural media prompt", () => {
    const prompt = buildCtzGeminiPrompt({
      product: {
        name: "CTZ Bo La",
        approvedClaims: ["Bo sung vi luong cho cay"],
        warnings: ["Doc ky nhan truoc khi su dung"],
      },
      campaign: {
        title: "CTZ Bo La",
        caption: "Noi dung duoc duyet",
        hashtags: ["#CTZ"],
      },
      mediaPlan: { mediaType: "image", imageCount: 2 },
      bossPrompt: "Tao anh tren vuon lua",
      assetIndex: 1,
    });
    expect(prompt).toContain("CTZ Marketing Studio");
    expect(prompt).toContain("agricultural");
    expect(prompt).toContain("Bo sung vi luong cho cay");
    expect(prompt).toContain("no exaggerated efficacy claims");
    expect(prompt).toContain("realistic product packshot photography");
    expect(prompt).toContain("front-facing fertilizer/crop-protection packaging");
    expect(prompt).toContain("Do not make a poster, infographic, flyer");
    expect(prompt).toContain("posting metadata only");
    expect(prompt).toContain("Do not add headlines, captions, hashtags");
    expect(prompt).toContain("Product identity is strict");
    expect(prompt).toContain("Never create a new detailed label design");
    expect(prompt).toContain("Do not show uprooted trees");
    expect(prompt).toContain("healthy Vietnamese durian orchard after rain");
    expect(prompt).not.toContain("Caption direction");
    expect(prompt).not.toContain("Hashtags: #CTZ");
  });

  it("uses approved packshot references and CT Root Prime identity cues", () => {
    const prompt = buildCtzGeminiPrompt({
      product: {
        name: "CT Root Prime",
        imageUrl: "https://assets.ctz.local/ct-root-prime-packshot.png",
        approvedClaims: ["Ho tro bo re"],
        warnings: ["Doc ky nhan"],
      },
      campaign: { brief: "Tao anh cho sau rieng" },
      mediaPlan: { mediaType: "image", imageCount: 1 },
    });

    expect(prompt).toContain("Approved product packshot/reference URL");
    expect(prompt).toContain("https://assets.ctz.local/ct-root-prime-packshot.png");
    expect(prompt).toContain("source of truth for package appearance");
    expect(prompt).toContain("Do not invent product packaging or a detailed label");
    expect(prompt).toContain("white 5-liter jerrycan");
    expect(prompt).toContain("dark-green CT ROOT PRIME text");
    expect(prompt).toContain("Do not show uprooted trees");
    expect(prompt).toContain("healthy Vietnamese durian orchard after rain");
  });

  it("adds combo packshot direction when multiple products are selected", () => {
    const prompt = buildCtzGeminiPrompt({
      product: {
        name: "Combo CTZ",
        approvedClaims: ["Ho tro cham soc cay trong"],
        warnings: ["Doc ky nhan"],
        comboProducts: [
          { name: "CTZ Root", sku: "ROOT-01" },
          { name: "CTZ Leaf", sku: "LEAF-01" },
        ],
      },
      campaign: { brief: "Tao anh combo" },
      mediaPlan: { mediaType: "image", imageCount: 1 },
    });
    expect(prompt).toContain("Combo products to show together");
    expect(prompt).toContain("CTZ Root (ROOT-01)");
    expect(prompt).toContain("all selected product packages together");
  });

  it("carries Gemini creative analysis into the image prompt builder", () => {
    const prompt = buildCtzGeminiPrompt({
      product: {
        name: "CT Root Prime",
        approvedClaims: ["Ho tro bo re"],
        warnings: ["Doc ky nhan"],
      },
      campaign: {
        productName: "CT Root Prime",
        caption: "AI caption",
        aiCreative: {
          analysis: {
            crop: "sau rieng",
            seasonWeather: "thang 6 mua nhieu",
            fieldProblem: "dat am keo dai gay ap luc vung re",
            sceneDo: ["vuon sau rieng sach sau mua", "mulch va ranh thoat nuoc"],
            sceneAvoid: ["uprooted trees", "scary exposed root masses"],
          },
          imagePrompt: "Clean durian orchard after rain with CT Root Prime packshot on a wooden plank.",
        },
      },
      mediaPlan: { mediaType: "image", imageCount: 1 },
    });

    expect(prompt).toContain("Structured creative analysis from Gemini copy step");
    expect(prompt).toContain("dat am keo dai gay ap luc vung re");
    expect(prompt).toContain("Approved AI image brief from Gemini copy step");
    expect(prompt).toContain("Clean durian orchard after rain");
  });

  it("does not call Gemini image API without an API key", async () => {
    await expect(generateGeminiImage({
      prompt: "test",
      env: {},
      fetchImpl: () => {
        throw new Error("should not fetch");
      },
    })).rejects.toThrow("GEMINI_API_KEY_MISSING");
  });

  it("does not call Gemini creative API without an API key", async () => {
    await expect(generateGeminiCreative({
      bossPrompt: "Tao content CTZ Root Prime cho sau rieng",
      env: {},
      fetchImpl: () => {
        throw new Error("should not fetch");
      },
    })).rejects.toThrow("GEMINI_API_KEY_MISSING");
  });

  it("generates and parses AI creative copy from Gemini JSON", async () => {
    const calls = [];
    const creative = {
      analysis: {
        crop: "sau rieng",
        seasonWeather: "mua mua",
        fieldProblem: "vung re bi ap luc do dat am keo dai",
        farmerConcern: "so cay suy sau mua",
        audience: "ba con trong sau rieng",
        productIdentity: "CT Root Prime can trang 5 lit, nhan xanh trang",
        sceneDo: ["vuon sau rieng sach sau mua", "nong dan kiem tra do am dat"],
        sceneAvoid: ["re tran dang so", "dao bat goc"],
        composition: "packshot tien canh, vuon mo hau canh",
        complianceBoundaries: ["khong hua tri benh", "khong phong dai cong dung"],
      },
      title: "Cay sau rieng mua mua: bo re can duoc cham soc ra sao?",
      caption: "Mua mua lam vung re de bi ap luc. CT Root Prime dong hanh trong chuong trinh cham soc bo re; doc ky nhan va dung dung huong dan.",
      hashtags: ["#CTZ", "#SauRieng", "#ChamSocBoRe"],
      platformVariants: {
        tiktok: {
          title: "Cham soc re sau rieng mua mua",
          caption: "Theo doi vung re va dung CT Root Prime theo nhan da duoc phe duyet.",
        },
      },
      imagePrompt: "Realistic Vietnamese durian orchard, farmer inspecting root-zone care, CTZ product packshot in foreground.",
      complianceNotes: ["No cure or yield guarantee claims."],
    };
    const fetchImpl = async (url, options) => {
      calls.push({ url, options });
      return {
        ok: true,
        json: async () => ({
          candidates: [{
            content: {
              parts: [{ text: JSON.stringify(creative) }],
            },
          }],
        }),
      };
    };

    await expect(generateGeminiCreative({
      product: {
        name: "CT Root Prime",
        approvedClaims: ["Ho tro bo re trong chuong trinh cham soc cay trong"],
        forbiddenClaims: ["Tri thoi re"],
        warnings: ["Doc ky nhan truoc khi su dung"],
      },
      campaign: { brief: "phong thoi re cho sau rieng", platforms: ["tiktok"] },
      brand: { name: "CTZ", defaultCta: "Lien he CTZ", mandatoryDisclaimer: "Doc ky nhan" },
      mediaPlan: { mediaType: "image", imageCount: 3 },
      bossPrompt: "Tao 3 tam anh voi noi dung phu hop cay sau rieng",
      platforms: ["tiktok"],
      env: { GEMINI_API_KEY: "test-key", CTZ_GEMINI_TEXT_MODEL: "gemini-text-test" },
      fetchImpl,
    })).resolves.toMatchObject({
      title: creative.title,
      caption: creative.caption,
      imagePrompt: creative.imagePrompt,
    });
    expect(calls[0].url).toContain("/models/gemini-text-test:generateContent");
    expect(calls[0].options.body).toContain("Do not copy the Boss prompt");
    expect(calls[0].options.body).toContain("analysis.sceneDo");
    expect(calls[0].options.body).toContain("bridge from Boss prompt to Gemini image generation");
    expect(calls[0].options.body).toContain("Forbidden claims: Tri thoi re");
  });

  it("extracts image blocks from nested Gemini REST payloads", () => {
    expect(extractGeminiImage({
      output: [
        { type: "text", text: "draft" },
        { type: "image", mime_type: "image/jpeg", data: "abc123" },
      ],
    })).toMatchObject({ data: "abc123", mime_type: "image/jpeg" });

    expect(extractGeminiImage({
      steps: [{ content: { parts: [{ inlineData: { mimeType: "image/jpeg", data: "xyz789" } }] } }],
    })).toMatchObject({ data: "xyz789", mime_type: "image/jpeg" });
  });
});
