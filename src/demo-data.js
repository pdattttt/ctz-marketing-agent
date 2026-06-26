export const seedCampaigns = [];

export const seedAudit = [
  {
    id: "audit_seed",
    action: "workspace.created",
    actor: "Hệ thống",
    details: { message: "Khởi tạo không gian CTZ Marketing." },
    at: "2026-06-23T03:00:00.000Z",
  },
];

export const initialConnection = {
  platform: "tiktok",
  connected: false,
  audited: false,
  accountName: "",
  expiresAt: null,
};
