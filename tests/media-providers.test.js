import { describe, expect, it } from "vitest";
import {
  MEDIA_PROVIDERS,
  PROVIDER_RUNTIMES,
  providerStatusLabel,
  providerSupportsRuntime,
  providersForMedia,
} from "../src/media-providers.js";

describe("media provider readiness labels", () => {
  it("separates provider catalog from runtime-selectable providers", () => {
    const imageProviders = providersForMedia("image", { runtime: PROVIDER_RUNTIMES.BACKEND_WORKER });
    expect(imageProviders).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "gemini", status: "adapter_ready" }),
    ]));
    expect(imageProviders.map((provider) => provider.id)).not.toContain("openai");
    expect(providersForMedia("image", { runtime: PROVIDER_RUNTIMES.EDGE_FUNCTION })).toEqual([
      expect.objectContaining({ id: "openai", status: "adapter_ready" }),
    ]);
    expect(providersForMedia("video", { runtime: PROVIDER_RUNTIMES.BACKEND_WORKER })).toEqual([
      expect.objectContaining({ id: "gemini-veo", status: "adapter_ready" }),
    ]);
    expect(providersForMedia("video", { runtime: PROVIDER_RUNTIMES.BACKEND_WORKER }).map((provider) => provider.id))
      .not.toEqual(expect.arrayContaining(["runway", "kling", "luma"]));
    expect(imageProviders.find((provider) => provider.id === "gemini")?.envKeys)
      .toEqual(expect.arrayContaining(["GEMINI_API_KEY", "CTZ_GEMINI_TEXT_MODEL", "CTZ_GEMINI_IMAGE_MODEL"]));
    expect(providerStatusLabel("adapter_ready")).toBe("adapter có sẵn");
    expect(providerStatusLabel("configured")).toBe("đã cấu hình key");
    expect(providerStatusLabel("planned")).toBe("chưa bật trong workflow");
  });

  it("keeps planned provider specs in the catalog without making them selectable", () => {
    expect(MEDIA_PROVIDERS.map((provider) => provider.id)).toEqual(expect.arrayContaining(["runway", "kling", "luma"]));
    expect(providerSupportsRuntime("gemini", PROVIDER_RUNTIMES.BACKEND_WORKER, "image")).toBe(true);
    expect(providerSupportsRuntime("openai", PROVIDER_RUNTIMES.BACKEND_WORKER, "image")).toBe(false);
    expect(providerSupportsRuntime("runway", PROVIDER_RUNTIMES.BACKEND_WORKER, "video")).toBe(false);
  });
});
