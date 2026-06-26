import { initialConnection, seedAudit, seedCampaigns } from "./demo-data.js";

const STORAGE_KEY = "ctz_marketing_mvp_v1";

const defaults = {
  campaigns: seedCampaigns,
  jobs: [],
  audit: seedAudit,
  agentTasks: [],
  connection: initialConnection,
  currentUser: "Nguyễn Minh · Quản lý",
};

export function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    const state = saved ? { ...structuredClone(defaults), ...saved } : structuredClone(defaults);
    if (!state.connection?.connected) {
      state.connection = { ...initialConnection };
    }
    return state;
  } catch {
    return structuredClone(defaults);
  }
}

export function saveState(state) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function resetState() {
  localStorage.removeItem(STORAGE_KEY);
  return structuredClone(defaults);
}
