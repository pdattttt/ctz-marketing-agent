export const CTZ_AGENTS = [
  {
    id: "boss-command-agent",
    name: "Boss Command Agent",
    area: "Điều phối",
    status: "active",
    ownerView: "studio",
    mission: "Nhận lệnh tự nhiên của Boss, phân tích mục tiêu, media, nền tảng và chuyển thành brief có thể thực thi.",
    inputs: ["Lệnh Boss", "Mục tiêu", "Sản phẩm", "Nền tảng nếu có"],
    outputs: ["Creative brief", "Media plan", "Guardrail mặc định"],
    canDo: ["Phân loại yêu cầu", "Chọn rule an toàn khi thiếu nền tảng", "Điều hướng sang agent phù hợp"],
    cannotDo: ["Tự duyệt xuất bản", "Bỏ qua hồ sơ sản phẩm"],
  },
  {
    id: "product-knowledge-agent",
    name: "Product Knowledge Agent",
    area: "Sản phẩm",
    status: "active",
    ownerView: "products",
    mission: "Quản lý hồ sơ sản phẩm phân bón lá, thuốc BVTV, claims, cảnh báo và trạng thái có được phép tạo content hay không.",
    inputs: ["Sản phẩm nhập tay", "Dossier", "Claims", "Warnings"],
    outputs: ["Product dossier", "Approved facts", "Forbidden claims"],
    canDo: ["Tạo hồ sơ R&D", "Cập nhật sản phẩm", "Khóa sản phẩm chưa đủ điều kiện"],
    cannotDo: ["Tự bịa công dụng", "Tự public sản phẩm"],
  },
  {
    id: "product-intake-agent",
    name: "Product Intake Agent",
    area: "Nhập liệu",
    status: "partial",
    ownerView: "products",
    mission: "Đọc file sản phẩm Boss gửi, chuẩn hóa cột dữ liệu và nhập vào Supabase local.",
    inputs: ["CSV", "JSON", "Word", "Excel"],
    outputs: ["Draft products", "Missing-field report", "Import audit"],
    canDo: ["Nhập CSV", "Nhập gói JSON", "Chuẩn bị map dữ liệu Word/Excel"],
    cannotDo: ["Tự phê duyệt hồ sơ thiếu thông tin", "Đọc Word/Excel nếu chưa có parser server-side"],
  },
  {
    id: "creative-studio-agent",
    name: "Creative Studio Agent",
    area: "Sáng tạo",
    status: "active",
    ownerView: "studio",
    mission: "Tạo caption, hashtag, kịch bản, prompt ảnh/video và gọi provider AI đúng với concept CTZ.",
    inputs: ["Brief", "Product facts", "Brand voice", "Provider config"],
    outputs: ["Caption", "Hashtags", "Script", "Image/video prompt", "Generated media"],
    canDo: ["Tạo ảnh AI", "Chuẩn bị video prompt", "Tạo lại ảnh từ prompt sửa"],
    cannotDo: ["Dùng template giả khi provider lỗi", "Tự ý thêm claim ngoài dossier"],
  },
  {
    id: "compliance-agent",
    name: "Compliance Guard Agent",
    area: "Tuân thủ",
    status: "active",
    ownerView: "approvals",
    mission: "Kiểm tra nội dung theo forbidden claims, cảnh báo sản phẩm và rule nền tảng như TikTok/Facebook/YouTube.",
    inputs: ["Caption", "Prompt", "Platform variants", "Forbidden claims"],
    outputs: ["Violations", "Warnings", "Compliance result"],
    canDo: ["Chặn từ cấm", "Cảnh báo ngôn từ phóng đại", "Bắt lỗi thông tin nhạy cảm"],
    cannotDo: ["Override quyết định Boss", "Thay thế tư vấn pháp lý chính thức"],
  },
  {
    id: "media-vault-agent",
    name: "Media Vault Agent",
    area: "Kho media",
    status: "active",
    ownerView: "approvals",
    mission: "Lưu media AI vào local private vault và Supabase private bucket, giữ metadata provider/model/prompt.",
    inputs: ["Blob ảnh/video", "Campaign", "Provider metadata"],
    outputs: ["Local file path", "Supabase asset record", "Signed preview URL"],
    canDo: ["Lưu song song local + Supabase", "Giữ lịch sử bản sửa", "Ẩn media khỏi public"],
    cannotDo: ["Tạo public URL vĩnh viễn", "Xóa lịch sử media khi sửa ảnh"],
  },
  {
    id: "boss-approval-agent",
    name: "Boss Approval Agent",
    area: "Phê duyệt",
    status: "active",
    ownerView: "approvals",
    mission: "Đưa nội dung đã tạo cho Boss xem, sửa, duyệt hoặc trả lại để tạo phiên bản mới.",
    inputs: ["Campaign draft", "Media preview", "Compliance result"],
    outputs: ["Boss approval", "Revision request", "Ready campaign"],
    canDo: ["Mở khóa xuất bản sau khi Boss duyệt", "Hủy duyệt khi có chỉnh sửa"],
    cannotDo: ["Tự duyệt thay Boss", "Duyệt concept R&D để public"],
  },
  {
    id: "publishing-agent",
    name: "Publishing Agent",
    area: "Xuất bản",
    status: "partial",
    ownerView: "publishing",
    mission: "Sau khi Boss duyệt, tạo job đăng TikTok/Facebook/YouTube với kiểm tra token, media và chống đăng trùng.",
    inputs: ["Ready campaign", "Social connection", "Media asset"],
    outputs: ["Publishing job", "Provider post ID", "Retry audit"],
    canDo: ["Kiểm tra kết nối MXH", "Tạo job publish", "Giữ idempotency"],
    cannotDo: ["Đăng khi chưa Boss duyệt", "Đọc raw social token ở frontend"],
  },
  {
    id: "infrastructure-agent",
    name: "Infrastructure Agent",
    area: "Hạ tầng",
    status: "active",
    ownerView: "publishing",
    mission: "Giữ hệ thống local-first nhưng sẵn sàng chuyển sang cloud/private production khi cần.",
    inputs: ["Env keys", "Supabase local/cloud", "Provider secrets"],
    outputs: ["Deployment checklist", "Provider readiness", "Security boundary"],
    canDo: ["Theo dõi local/cloud mode", "Quản lý provider cần key", "Bảo vệ server-only secrets"],
    cannotDo: ["Đưa secret xuống browser", "Public dữ liệu nội bộ"],
  },
];

export function getAgentById(id) {
  return CTZ_AGENTS.find((agent) => agent.id === id) || null;
}

export function agentsByArea() {
  return CTZ_AGENTS.reduce((groups, agent) => {
    groups[agent.area] ||= [];
    groups[agent.area].push(agent);
    return groups;
  }, {});
}

export function agentsForView(view) {
  return CTZ_AGENTS.filter((agent) => agent.ownerView === view);
}
