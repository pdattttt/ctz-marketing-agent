export const PROVIDER_RUNTIMES = {
  EDGE_FUNCTION: "edge_function",
  BACKEND_WORKER: "backend_worker",
};

export const MEDIA_PROVIDERS = [
  {
    id: "openai",
    label: "OpenAI",
    mediaTypes: ["image"],
    status: "adapter_ready",
    runtimes: [PROVIDER_RUNTIMES.EDGE_FUNCTION],
    envKeys: ["OPENAI_API_KEY", "CTZ_IMAGE_MODEL"],
  },
  {
    id: "gemini",
    label: "Gemini / Nano Banana",
    mediaTypes: ["image"],
    status: "adapter_ready",
    runtimes: [PROVIDER_RUNTIMES.BACKEND_WORKER],
    envKeys: ["GEMINI_API_KEY", "CTZ_GEMINI_TEXT_MODEL", "CTZ_GEMINI_IMAGE_MODEL"],
  },
  {
    id: "gemini-veo",
    label: "Gemini / Veo",
    mediaTypes: ["video"],
    status: "adapter_ready",
    runtimes: [PROVIDER_RUNTIMES.BACKEND_WORKER],
    envKeys: ["GEMINI_API_KEY", "CTZ_GEMINI_VIDEO_MODEL"],
  },
  {
    id: "runway",
    label: "Runway",
    mediaTypes: ["video"],
    status: "planned",
    runtimes: [],
    envKeys: ["CTZ_RUNWAY_API_KEY"],
  },
  {
    id: "kling",
    label: "Kling",
    mediaTypes: ["video"],
    status: "planned",
    runtimes: [],
    envKeys: ["CTZ_KLING_API_KEY"],
  },
  {
    id: "luma",
    label: "Luma",
    mediaTypes: ["video"],
    status: "planned",
    runtimes: [],
    envKeys: ["CTZ_LUMA_API_KEY"],
  },
];

export function providersForMedia(mediaType, { runtime = null, includePlanned = false } = {}) {
  return MEDIA_PROVIDERS.filter((provider) => {
    if (!provider.mediaTypes.includes(mediaType)) return false;
    if (!includePlanned && provider.status === "planned") return false;
    if (runtime && !(provider.runtimes || []).includes(runtime)) return false;
    return true;
  });
}

export function providerById(providerId) {
  return MEDIA_PROVIDERS.find((provider) => provider.id === providerId) || null;
}

export function providerLabel(providerId) {
  return providerById(providerId)?.label || providerId || "Unknown provider";
}

export function providerSupportsRuntime(providerId, runtime, mediaType = null) {
  const provider = providerById(providerId);
  if (!provider) return false;
  if (mediaType && !provider.mediaTypes.includes(mediaType)) return false;
  return (provider.runtimes || []).includes(runtime);
}

export function providerStatusLabel(status) {
  return ({
    adapter_ready: "adapter có sẵn",
    configured: "đã cấu hình key",
    planned: "chưa bật trong workflow",
  })[status] || status || "chưa rõ";
}
