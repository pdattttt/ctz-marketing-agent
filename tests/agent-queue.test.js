import { describe, expect, it } from "vitest";
import { campaignToRow, generateCreative, generateMediaForCampaign } from "../scripts/agent-queue.mjs";

describe("agent queue worker", () => {
  it("serializes generated campaigns for backend persistence", () => {
    const row = campaignToRow({
      id: "11111111-1111-4111-8111-111111111111",
      productId: "22222222-2222-4222-8222-222222222222",
      dossierId: "33333333-3333-4333-8333-333333333333",
      dossierVersion: 2,
      generationMode: "existing_product",
      sourceSnapshot: { name: "CTZ Test" },
      title: "CTZ Test: approved claim",
      brief: "Create image",
      goal: "awareness",
      platforms: ["tiktok"],
      caption: "Caption",
      hashtags: ["#CTZ"],
      script: [],
      mediaType: "image",
      variants: { tiktok: { title: "Title", caption: "Caption" } },
      aiCreative: { imagePrompt: "Prompt" },
      mediaPlan: { mediaType: "image", imageCount: 1 },
      compliance: { passed: true, violations: [], warnings: [] },
      status: "draft",
      version: 1,
      mediaAssetIds: [],
    }, "44444444-4444-4444-8444-444444444444");

    expect(row).toMatchObject({
      id: "11111111-1111-4111-8111-111111111111",
      product_id: "22222222-2222-4222-8222-222222222222",
      dossier_id: "33333333-3333-4333-8333-333333333333",
      created_by: "44444444-4444-4444-8444-444444444444",
      content_payload: {
        caption: "Caption",
        mediaType: "image",
        variants: { tiktok: { title: "Title", caption: "Caption" } },
      },
      compliance_result: { passed: true, violations: [], warnings: [] },
    });
  });

  it("fails clearly when a selected provider is not connected to the backend worker", async () => {
    await expect(generateMediaForCampaign({
      mediaPlan: { mediaType: "image", imageCount: 1 },
      providerId: "openai",
      env: { GEMINI_API_KEY: "test-key" },
    })).rejects.toThrow("OPENAI_IMAGE_PROVIDER_NOT_CONNECTED_TO_BACKEND_WORKER");
  });

  it("requires a configured AI provider key before generating backend media", async () => {
    await expect(generateMediaForCampaign({
      mediaPlan: { mediaType: "image", imageCount: 1 },
      providerId: "gemini",
      env: {},
    })).rejects.toThrow("GEMINI_API_KEY_MISSING");
  });

  it("keeps backend creative generation behind the provider interface", async () => {
    await expect(generateCreative({
      providerId: "openai",
      bossPrompt: "Create an image",
      mediaPlan: { mediaType: "image", imageCount: 1 },
      env: { OPENAI_API_KEY: "test-key" },
    })).rejects.toThrow("OPENAI_CREATIVE_PROVIDER_NOT_CONNECTED_TO_BACKEND_WORKER");
  });
});
