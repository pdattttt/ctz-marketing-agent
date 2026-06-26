import "./styles.css";
import {
  approveCampaign,
  CAMPAIGN_STATUSES,
  checkCompliance,
  createAuditEvent,
  editCampaign,
  analyzeMediaPrompt,
  buildComboProduct,
  canDeleteCampaign,
  canEditCampaign,
  generateCampaign,
  canPublishWithMedia,
  isProductPublishable,
  isReadyMediaAsset,
  statusLabel,
} from "./domain.js";
import { loadState, resetState, saveState } from "./store.js";
import {
  archiveProduct,
  createProduct,
  dataMode,
  exportProduct,
  generateAiImageRevisionAssets,
  generateAiCreativeAssets,
  importProductPackage,
  loadWorkspaceData,
  parseProductFileWithAgent,
  publishCampaign,
  saveAgentTask,
  saveCampaign,
  saveCampaignWorkflow,
  deleteCampaign,
  signInWithEmail,
  signInWithPassword,
  signOutInternal,
  startOAuth,
  updateProduct,
  uploadGeneratedMedia,
  uploadProductAsset,
} from "./data-service.js";
import { config, isLocalSupabase } from "./config.js";
import { PROVIDER_RUNTIMES, providerLabel, providerStatusLabel, providersForMedia } from "./media-providers.js";
import { CTZ_AGENTS, agentsByArea, agentsForView } from "./agents.js";
import { buildCampaignComplianceText } from "./product-copy.js";
import {
  completeAgentTask,
  createAgentTask,
  failAgentTask,
  startAgentTask,
  updateAgentStep,
  waitForBoss,
} from "./agent-runtime.js";

let products = [];
let categories = [];
let brand = null;
let socialAccounts = [];
let appSession = null;
let appRole = "admin";
let state = loadState();
let activeView = "dashboard";
let selectedCampaignId = null;
let selectedProductId = null;
let comboMode = false;
let selectedComboProductIds = [];
let previewPlatform = "tiktok";
let generationMode = "existing_product";
let mediaIntent = "image";
let selectedMediaProvider = { image: "gemini", video: "gemini-veo" };
let studioDraft = {
  brief: "",
  goal: "awareness",
  duration: "30 giây",
  platforms: ["tiktok"],
};

const app = document.querySelector("#app");
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const escapeHtml = (value = "") => String(value)
  .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;").replaceAll("'", "&#039;");

function normalizeHashtagsInput(value = "") {
  const tags = String(value)
    .split(/[\s,;]+/)
    .map((tag) => tag.trim())
    .filter(Boolean)
    .map((tag) => tag.startsWith("#") ? tag : `#${tag}`)
    .map((tag) => tag.replace(/[^\p{L}\p{N}_#]/gu, ""))
    .filter((tag) => tag.length > 1);
  return [...new Set(tags)];
}

function rememberStudioDraft(form = $("#campaignForm")) {
  if (!form) return;
  const data = new FormData(form);
  studioDraft = {
    brief: String(data.get("brief") || ""),
    goal: String(data.get("goal") || studioDraft.goal || "awareness"),
    duration: String(data.get("duration") || studioDraft.duration || "30 giây"),
    platforms: data.getAll("platform"),
  };
}

function formatDate(value) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  }).format(new Date(value));
}

function getCampaign(id = selectedCampaignId) {
  return state.campaigns.find((campaign) => campaign.id === id);
}

function getProduct(id) {
  return products.find((product) => product.id === id);
}

function selectedStudioProducts() {
  const ids = comboMode ? selectedComboProductIds : [selectedProductId];
  return ids.map(getProduct).filter(Boolean);
}

function studioCampaignProduct() {
  const selectedProducts = selectedStudioProducts();
  if (!selectedProducts.length) return null;
  return comboMode ? buildComboProduct(selectedProducts[0], selectedProducts) : selectedProducts[0];
}

function isProductVisible(product) {
  return Boolean(product) &&
    !product.archivedAt &&
    product.status !== "archived" &&
    product.published !== false;
}

function persist() {
  saveState(state);
}

function toast(message, type = "success") {
  const element = $(".toast");
  if (!element) return;
  element.textContent = message;
  element.dataset.type = type;
  element.classList.add("visible");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => element.classList.remove("visible"), 3200);
}

function log(action, details = {}) {
  state.audit.unshift(createAuditEvent(action, state.currentUser, details));
  state.audit = state.audit.slice(0, 200);
}

function logAgent(agent, step, details = {}) {
  log(`agent.${step}`, { agent, ...details });
}

function addAgentTask(task) {
  state.agentTasks = [task, ...(state.agentTasks || [])].slice(0, 25);
  persist();
  persistAgentTask(task);
  return task;
}

function replaceAgentTask(task) {
  const tasks = state.agentTasks || [];
  state.agentTasks = tasks.some((item) => item.id === task.id)
    ? tasks.map((item) => item.id === task.id ? task : item)
    : [task, ...tasks].slice(0, 25);
  persist();
  persistAgentTask(task);
  return task;
}

function latestAgentTasks(limit = 5) {
  return (state.agentTasks || []).slice(0, limit);
}

function persistAgentTask(task) {
  if (dataMode !== "supabase" || !appSession) return;
  saveAgentTask(task).catch((error) => {
    console.warn("Agent task backend persistence failed", error);
  });
}

async function loadProducts() {
  const workspace = await loadWorkspaceData();
  products = workspace.products;
  categories = workspace.categories;
  brand = workspace.brand;
  socialAccounts = workspace.socialAccounts;
  appSession = workspace.session;
  appRole = workspace.role;
  if (workspace.campaigns) state.campaigns = workspace.campaigns;
  if (workspace.jobs) state.jobs = workspace.jobs;
  if (workspace.audit) state.audit = workspace.audit;
  if (Array.isArray(workspace.agentTasks)) state.agentTasks = workspace.agentTasks;
  selectedProductId ||= products.find((product) => isProductVisible(product) && isProductPublishable(product))?.id ||
    products.find(isProductVisible)?.id;
}

function renderShell() {
  app.innerHTML = `
    <div class="app-shell">
      <aside class="sidebar">
        <div class="brand">
          <div class="brand-mark">C<span>T</span>Z</div>
          <div><strong>Marketing Agent</strong><small>Content Command Center</small></div>
        </div>
        <nav class="nav">
          ${navButton("dashboard", "Tổng quan", "grid")}
          ${navButton("agents", "Agent nghiệp vụ", "agent")}
          ${navButton("studio", "Content Studio", "spark")}
          ${navButton("products", "Thư viện sản phẩm", "box")}
          ${navButton("approvals", "Phê duyệt", "check")}
          ${navButton("publishing", "Xuất bản", "send")}
          ${navButton("audit", "Nhật ký", "clock")}
        </nav>
        <div class="sidebar-foot">
          <div class="workspace-health">
            <span class="pulse"></span>
            <div><strong>Workspace nội bộ</strong><small>Dữ liệu demo an toàn</small></div>
          </div>
          <button class="user-card" type="button" data-action="cycle-user">
            <span>NM</span><div><strong>${escapeHtml(state.currentUser.split(" · ")[0])}</strong><small>${escapeHtml(state.currentUser.split(" · ")[1] || "")}</small></div><b>⌄</b>
          </button>
        </div>
      </aside>
      <main class="main">
        <header class="topbar">
          <button class="mobile-menu" data-action="mobile-menu">☰</button>
          <div class="breadcrumb">CTZ <span>/</span> <strong>${viewTitle()}</strong></div>
          <div class="top-actions">
            <div class="connection-pill ${connectedSocialCount() ? "online" : ""}">
              <span></span>${connectedSocialCount() ? `${connectedSocialCount()}/3 kênh đã kết nối` : "Chưa đăng nhập MXH"}
            </div>
            <button class="icon-button" title="Thông báo">◔<i>${pendingApprovalCount()}</i></button>
            <button class="button button-primary compact" data-nav="studio">＋ Tạo chiến dịch</button>
          </div>
        </header>
        <div class="view" id="view"></div>
      </main>
    </div>
    <div class="toast" role="status"></div>
    <dialog class="modal" id="editDialog"></dialog>
  `;
  renderView();
}

function icon(name) {
  const icons = {
    grid: "▦", agent: "◎", spark: "✦", box: "◇", sliders: "☷", check: "✓", send: "➤", clock: "◷",
  };
  return icons[name];
}

function navButton(id, label, iconName) {
  return `<button class="nav-item ${activeView === id ? "active" : ""}" type="button" data-nav="${id}">
    <span>${icon(iconName)}</span>${label}${id === "approvals" && pendingApprovalCount() ? `<i>${pendingApprovalCount()}</i>` : ""}
  </button>`;
}

function viewTitle() {
  return ({
    dashboard: "Tổng quan",
    agents: "Agent nghiệp vụ",
    studio: "Content Studio",
    products: "Thư viện sản phẩm",
    approvals: "Trung tâm phê duyệt",
    publishing: "Xuất bản",
    audit: "Nhật ký hệ thống",
  })[activeView] || "Content Studio";
}

function pendingApprovalCount() {
  return state.campaigns.filter((campaign) => campaign.status !== CAMPAIGN_STATUSES.READY &&
    campaign.status !== CAMPAIGN_STATUSES.PUBLISHED).length;
}

function connectedSocialCount() {
  return socialAccounts.filter((account) => account.status === "connected" &&
    (!account.token_expires_at || new Date(account.token_expires_at) > new Date())).length;
}

function socialAccount(platform) {
  return socialAccounts.find((account) => account.platform === platform);
}

function readyMediaForCampaign(campaign, platform = "youtube") {
  const product = getProduct(campaign.productId);
  return product?.assetRecords?.find((asset) =>
    asset.campaign_id === campaign.id &&
    isReadyMediaAsset(asset, platform)
  ) || null;
}

function mediaAssetsForCampaign(campaign) {
  const product = getProduct(campaign.productId);
  return (product?.assetRecords || [])
    .filter((asset) => asset.campaign_id === campaign.id && (asset.status || "ready") === "ready")
    .sort((a, b) => Number(a.metadata?.slideIndex ?? 0) - Number(b.metadata?.slideIndex ?? 0));
}

function renderMediaAsset(asset, index = 0) {
  const url = asset.signedUrl || asset.url;
  const label = asset.media_type === "carousel" ? `Ảnh ${Number(asset.metadata?.slideIndex ?? index) + 1}` : asset.media_type === "video" ? "Video" : "Ảnh";
  const provider = providerLabel(asset.render_config?.aiProvider || asset.metadata?.provider);
  const model = asset.render_config?.aiModel || asset.metadata?.model || "";
  const revision = asset.render_config?.revisionOfAssetId ? " · bản sửa" : "";
  const meta = `${provider}${model ? ` · ${model}` : ""}${revision}`;
  if (!url) {
    return `<div class="media-tile missing"><span>${escapeHtml(label)}</span><small>${escapeHtml(asset.storage_path || "Chưa có URL xem trước")}</small></div>`;
  }
  if (asset.asset_type === "video" || asset.media_type === "video") {
    return `<figure class="media-tile video"><video src="${escapeHtml(url)}" controls playsinline preload="metadata"></video><figcaption>${escapeHtml(label)} · ${escapeHtml(meta)}</figcaption></figure>`;
  }
  return `<figure class="media-tile"><img src="${escapeHtml(url)}" alt="${escapeHtml(label)}" loading="lazy"><figcaption>${escapeHtml(label)} · ${escapeHtml(meta)}</figcaption><button class="text-button" data-revise-asset="${asset.id}" type="button">Sửa bằng prompt</button></figure>`;
}

function activeProviderRuntime() {
  return dataMode === "supabase" && appSession && isLocalSupabase
    ? PROVIDER_RUNTIMES.BACKEND_WORKER
    : PROVIDER_RUNTIMES.EDGE_FUNCTION;
}

function availableProvidersForMedia(mediaType = mediaIntent) {
  return providersForMedia(mediaType, { runtime: activeProviderRuntime() });
}

function ensureSelectedMediaProvider(mediaType = mediaIntent) {
  const providers = availableProvidersForMedia(mediaType);
  if (!providers.some((provider) => provider.id === selectedMediaProvider[mediaType])) {
    selectedMediaProvider[mediaType] = providers[0]?.id || "";
  }
  return providers;
}

function connectionState(platform) {
  const account = socialAccount(platform);
  const connected = account?.status === "connected" && (!account.token_expires_at || new Date(account.token_expires_at) > new Date());
  if (connected) return { account, connected: true, label: "Đã kết nối" };
  if (platform === "youtube" && !account) return { account, connected: false, label: "Chưa nhập key / chưa đăng nhập" };
  return { account, connected: false, label: account?.status === "pending_review" ? "Đang chờ quyền" : "Chưa đăng nhập" };
}

function renderView() {
  if (activeView === "settings") activeView = "studio";
  const view = $("#view");
  if (dataMode === "supabase" && !appSession) {
    view.innerHTML = renderLoginGate();
    bindViewEvents();
    return;
  }
  const renderers = {
    dashboard: renderDashboard,
    agents: renderAgents,
    studio: renderStudio,
    products: renderProducts,
    approvals: renderApprovals,
    publishing: renderPublishing,
    audit: renderAudit,
  };
  view.innerHTML = (renderers[activeView] || renderStudio)();
  bindViewEvents();
}

function renderLoginGate() {
  return `${pageHeading("LOCAL-FIRST", "Đăng nhập CTZ Local", "Dữ liệu được lưu trong PostgreSQL chạy bằng Docker trên máy này.")}
    <section class="panel login-gate">
      <div class="connector-brand">CTZ</div>
      <div><p class="eyebrow">SUPABASE LOCAL</p><h2>Database đã sẵn sàng</h2><p>Studio: <a href="http://127.0.0.1:54323" target="_blank" rel="noreferrer">http://127.0.0.1:54323</a></p></div>
      <form id="internalLoginForm">
        <label><span>Email</span><input type="email" name="email" value="admin@ctz.local" required></label>
        <label><span>Mật khẩu</span><input type="password" name="password" value="CtzLocal123!" required></label>
        <button class="button button-primary">Đăng nhập và tải dữ liệu</button>
      </form>
      <div class="safe-note"><span>i</span><p><strong>Tài khoản chỉ dùng local</strong>Đổi thông tin này trước khi triển khai công khai.</p></div>
    </section>`;
}

function pageHeading(eyebrow, title, description, action = "") {
  return `<section class="page-heading">
    <div><p class="eyebrow">${eyebrow}</p><h1>${title}</h1><p>${description}</p></div>${action}
  </section>`;
}

function renderDashboard() {
  const ready = state.campaigns.filter((campaign) => campaign.status === CAMPAIGN_STATUSES.READY).length;
  const published = state.jobs.filter((job) => job.status === "published").length;
  const approvedProducts = products.filter(isProductPublishable).length;
  const recent = state.campaigns.slice(0, 4);
  return `
    ${pageHeading("TRUNG TÂM ĐIỀU HÀNH", "Chào buổi sáng, đội Marketing.", "Theo dõi toàn bộ dây chuyền nội dung — từ dữ liệu sản phẩm đến bài đăng đã kiểm duyệt.")}
    <section class="hero-grid">
      <article class="command-card">
        <div class="command-copy">
          <span class="ai-badge">✦ CTZ AGENT</span>
          <h2>Hôm nay bạn muốn<br>tạo chiến dịch gì?</h2>
          <p>Nhập yêu cầu tự nhiên, CTZ sẽ dùng duy nhất dữ liệu sản phẩm đã được phê duyệt.</p>
          <button class="button button-light" data-nav="studio">Mở Content Studio <span>→</span></button>
        </div>
        <div class="orb"><span>CTZ</span><i></i><i></i><i></i></div>
      </article>
      <article class="health-card panel">
        <div class="panel-title"><div><p>TRẠNG THÁI HỆ THỐNG</p><h3>Sẵn sàng vận hành</h3></div><span class="status-dot good"></span></div>
        <div class="health-row"><span>Kho sản phẩm</span><strong>${approvedProducts}/${products.length} đã duyệt</strong></div>
        <div class="progress"><i style="width:${products.length ? approvedProducts / products.length * 100 : 0}%"></i></div>
        <div class="health-row"><span>Kết nối mạng xã hội</span><strong class="${connectedSocialCount() ? "green" : "amber"}">${connectedSocialCount() ? `${connectedSocialCount()}/3 đã đăng nhập` : "Chưa đăng nhập"}</strong></div>
        <div class="health-row"><span>Nguồn dữ liệu</span><strong>${isLocalSupabase ? "Supabase Local · Docker" : dataMode === "supabase" ? "Supabase cấu hình ngoài" : "Thư mục / local demo"}</strong></div>
        <button class="text-button" data-nav="publishing">Kiểm tra kết nối →</button>
      </article>
    </section>
    ${renderAgentRuntimePanel()}
    <section class="metrics">
      ${metric("✦", state.campaigns.length, "Chiến dịch", "Tổng nội dung đã tạo", "violet")}
      ${metric("✓", ready, "Sẵn sàng đăng", "Đủ hai lớp phê duyệt", "green")}
      ${metric("➤", published, "Đã xuất bản", "Không đăng trùng phiên bản", "blue")}
      ${metric("◇", approvedProducts, "Sản phẩm hợp lệ", `${products.length - approvedProducts} hồ sơ cần xử lý`, "orange")}
    </section>
    <section class="dashboard-columns">
      <article class="panel campaign-panel">
        <div class="panel-title"><div><p>HOẠT ĐỘNG GẦN ĐÂY</p><h3>Chiến dịch nội dung</h3></div><button class="text-button" data-nav="approvals">Xem tất cả →</button></div>
        ${recent.length ? `<div class="campaign-list">${recent.map(campaignRow).join("")}</div>` : emptyState("Chưa có chiến dịch", "Bắt đầu bằng một câu lệnh trong Content Studio.", "studio")}
      </article>
      <article class="panel workflow-panel">
        <div class="panel-title"><div><p>QUY TRÌNH BẮT BUỘC</p><h3>Hai lớp kiểm soát</h3></div></div>
        ${workflowStep("01", "Marketing duyệt trình bày", "Thông điệp, hình ảnh và định dạng thương hiệu.", "violet")}
        ${workflowStep("02", "Kỹ thuật / pháp lý", "Công dụng, cách dùng, cảnh báo và tuyên bố.", "green")}
        ${workflowStep("03", "Xuất bản có kiểm soát", "Kiểm tra token, phiên bản và chống đăng trùng.", "blue")}
      </article>
    </section>`;
}

function metric(symbol, value, label, note, color) {
  return `<article class="metric panel"><span class="metric-icon ${color}">${symbol}</span><div><strong>${value}</strong><b>${label}</b><small>${note}</small></div></article>`;
}

function workflowStep(number, title, text, color) {
  return `<div class="workflow-step"><span class="${color}">${number}</span><div><strong>${title}</strong><p>${text}</p></div></div>`;
}

function renderAgents() {
  const grouped = agentsByArea();
  return `
    ${pageHeading("AGENT OPERATING MAP", "Agent nghiệp vụ CTZ", "Boss chọn đúng agent theo việc cần làm: sản phẩm, nhập file, tạo ảnh/video, kiểm duyệt, kho media, duyệt xuất bản và hạ tầng.")}
    <section class="agent-command-strip">
      ${agentShortcut("studio", "Tạo ảnh/video", "Creative Studio Agent")}
      ${agentShortcut("products", "Nhập sản phẩm", "Product Intake Agent")}
      ${agentShortcut("approvals", "Boss duyệt", "Boss Approval Agent")}
      ${agentShortcut("publishing", "Đăng kênh", "Publishing Agent")}
    </section>
    <section class="agent-area-grid">
      ${Object.entries(grouped).map(([area, agents]) => `<article class="panel agent-area">
        <div class="panel-title"><div><p>${escapeHtml(area.toUpperCase())}</p><h3>${agents.length} agent</h3></div></div>
        <div class="agent-list">${agents.map(renderAgentCard).join("")}</div>
      </article>`).join("")}
    </section>
    <section class="panel agent-routing">
      <div class="panel-title"><div><p>ROUTING</p><h3>Khi Boss ra lệnh, CTZ nên gọi agent nào?</h3></div></div>
      <div class="routing-grid">
        ${routingItem("Nhập hoặc gửi file sản phẩm", "Product Intake Agent → Product Knowledge Agent")}
        ${routingItem("Tạo ảnh/video từ sản phẩm", "Boss Command Agent → Creative Studio Agent → Compliance Guard Agent → Media Vault Agent")}
        ${routingItem("Sửa ảnh bằng prompt", "Creative Studio Agent → Media Vault Agent → Boss Approval Agent")}
        ${routingItem("Đăng TikTok/Facebook/YouTube", "Boss Approval Agent → Publishing Agent")}
        ${routingItem("Thêm API provider mới", "Infrastructure Agent → Creative Studio Agent")}
      </div>
    </section>`;
}

function agentShortcut(view, label, agentName) {
  return `<button class="panel agent-shortcut" data-nav="${view}">
    <strong>${escapeHtml(label)}</strong><span>${escapeHtml(agentName)}</span><b>→</b>
  </button>`;
}

function renderAgentCard(agent) {
  const status = agent.status === "active" ? "Sẵn sàng" : "Đang xây";
  return `<div class="agent-card">
    <div class="agent-card-head">
      <span class="agent-mark">${agent.status === "active" ? "✓" : "…"}</span>
      <div><strong>${escapeHtml(agent.name)}</strong><small>${escapeHtml(status)} · ${escapeHtml(agent.area)}</small></div>
      <button class="text-button" data-nav="${agent.ownerView}">Mở workflow</button>
    </div>
    <p>${escapeHtml(agent.mission)}</p>
    <div class="agent-io">
      <div><b>Input</b>${agent.inputs.map((item) => `<span>${escapeHtml(item)}</span>`).join("")}</div>
      <div><b>Output</b>${agent.outputs.map((item) => `<span>${escapeHtml(item)}</span>`).join("")}</div>
    </div>
    <details>
      <summary>Quyền hạn</summary>
      <div class="agent-rules">
        <section><b>Được làm</b>${agent.canDo.map((item) => `<span>${escapeHtml(item)}</span>`).join("")}</section>
        <section><b>Không được làm</b>${agent.cannotDo.map((item) => `<span>${escapeHtml(item)}</span>`).join("")}</section>
      </div>
    </details>
  </div>`;
}

function routingItem(trigger, route) {
  return `<div><strong>${escapeHtml(trigger)}</strong><span>${escapeHtml(route)}</span></div>`;
}

function agentContext(view) {
  const agents = agentsForView(view);
  if (!agents.length) return "";
  return `<section class="agent-context">
    <span>Agent phụ trách</span>
    ${agents.map((agent) => `<button type="button" data-nav="agents">${escapeHtml(agent.name)}</button>`).join("")}
  </section>`;
}

function renderAgentRuntimePanel(limit = 2) {
  const tasks = latestAgentTasks(limit);
  if (!tasks.length) return "";
  return `<section class="panel agent-runtime-panel">
    <div class="panel-title"><div><p>AGENT RUNTIME</p><h3>Task workflow gần nhất</h3></div><span>${tasks.length} task</span></div>
    <div class="agent-task-list">
      ${tasks.map(renderAgentTask).join("")}
    </div>
  </section>`;
}

function renderAgentTask(task) {
  return `<article class="agent-task status-${task.status}">
    <div class="agent-task-head">
      <div><strong>${escapeHtml(task.title)}</strong><small>${escapeHtml(task.workflow)} · ${formatDate(task.updatedAt)}</small></div>
      <span>${escapeHtml(agentTaskStatusLabel(task.status))}</span>
    </div>
    <div class="agent-step-list">
      ${task.steps.map((step) => `<div class="agent-step ${step.status}">
        <i>${agentStepIcon(step.status)}</i>
        <div><strong>${escapeHtml(step.agent)}</strong><span>${escapeHtml(step.message || step.label)}</span></div>
      </div>`).join("")}
    </div>
    ${task.error ? `<p class="agent-task-error">${escapeHtml(task.error)}</p>` : ""}
  </article>`;
}

function agentTaskStatusLabel(status) {
  return ({
    queued: "Đang chờ",
    running: "Đang chạy",
    waiting_boss: "Chờ Boss",
    completed: "Hoàn tất",
    failed: "Lỗi",
  })[status] || status;
}

function agentStepIcon(status) {
  return ({
    pending: "○",
    running: "…",
    completed: "✓",
    waiting_boss: "!",
    failed: "×",
  })[status] || "○";
}

function campaignRow(campaign) {
  const product = getProduct(campaign.productId);
  return `<button class="campaign-row" data-campaign="${campaign.id}" data-nav="approvals">
    <span class="mini-product" style="--start:${product?.theme.start};--end:${product?.theme.end}">${escapeHtml(product?.name.slice(0, 2) || "CT")}</span>
    <div><strong>${escapeHtml(campaign.title)}</strong><small>${escapeHtml(campaign.productName)} · v${campaign.version}</small></div>
    ${statusBadge(campaign.status)}<time>${formatDate(campaign.updatedAt)}</time><b>›</b>
  </button>`;
}

function statusBadge(status) {
  return `<span class="status-badge status-${status}">${statusLabel(status)}</span>`;
}

function emptyState(title, text, nav) {
  return `<div class="empty"><span>✦</span><h3>${title}</h3><p>${text}</p><button class="button button-secondary" data-nav="${nav}">Bắt đầu</button></div>`;
}

function renderStudio() {
  const selected = getProduct(selectedProductId);
  const candidates = products.filter((product) =>
    isProductVisible(product) &&
    (generationMode === "new_product" ? product.mode === "new_product" : isProductPublishable(product))
  );
  if (!candidates.some((product) => product.id === selectedProductId)) {
    selectedProductId = candidates[0]?.id || null;
  }
  if (generationMode === "new_product") {
    comboMode = false;
    selectedComboProductIds = [];
  }
  if (comboMode) {
    selectedComboProductIds = selectedComboProductIds.filter((id) => candidates.some((product) => product.id === id));
    if (!selectedComboProductIds.length && selectedProductId) selectedComboProductIds = [selectedProductId];
    selectedProductId = selectedComboProductIds[0] || candidates[0]?.id || null;
  }
  const selectedProducts = selectedStudioProducts();
  const activeProduct = studioCampaignProduct();
  const comboReady = !comboMode || selectedProducts.length >= 2;
  const draftPlatforms = studioDraft.platforms.length ? studioDraft.platforms : ["tiktok"];
  return `
    ${pageHeading("SÁNG TẠO CÓ KIỂM SOÁT", "Content Studio", "Biến yêu cầu thành nội dung đa nền tảng, bám sát hồ sơ sản phẩm đã duyệt.")}
    ${agentContext("studio")}
    <section class="studio-grid">
      <form class="panel brief-panel" id="campaignForm">
        <div class="step-label"><span>01</span><div><p>HƯỚNG PHÁT TRIỂN</p><h3>Chọn loại sản phẩm</h3></div></div>
        <div class="generation-modes">
          <label class="${generationMode === "existing_product" ? "active" : ""}">
            <input type="radio" name="generationMode" value="existing_product" ${generationMode === "existing_product" ? "checked" : ""}>
            <span>✓</span><div><strong>Sản phẩm đã có</strong><small>Dùng dossier đã duyệt và có thể xuất bản.</small></div>
          </label>
          <label class="${generationMode === "new_product" ? "active concept" : "concept"}">
            <input type="radio" name="generationMode" value="new_product" ${generationMode === "new_product" ? "checked" : ""}>
            <span>✦</span><div><strong>Phát triển sản phẩm mới</strong><small>Tạo concept nội bộ, không được đăng MXH.</small></div>
          </label>
        </div>
        <div class="step-label"><span>02</span><div><p>SẢN PHẨM</p><h3>Chọn nguồn dữ liệu</h3></div></div>
        ${generationMode === "existing_product" ? `<label class="combo-toggle ${comboMode ? "active" : ""}"><input type="checkbox" name="comboMode" ${comboMode ? "checked" : ""}><span>+</span><div><strong>Bán combo nhiều sản phẩm</strong><small>Chọn từ 2 sản phẩm trở lên để tạo ảnh/caption combo.</small></div></label>` : ""}
        <div class="product-picker">
          ${candidates.map((product) => `<label class="${comboMode ? selectedComboProductIds.includes(product.id) ? "selected" : "" : product.id === selectedProductId ? "selected" : ""}">
            <input type="${comboMode ? "checkbox" : "radio"}" name="${comboMode ? "comboProductId" : "productId"}" value="${product.id}" ${comboMode ? selectedComboProductIds.includes(product.id) ? "checked" : "" : product.id === selectedProductId ? "checked" : ""}>
            <span class="product-thumb" style="--start:${product.theme.start};--end:${product.theme.end}">${escapeHtml(product.name.split(" ").slice(-1)[0])}</span>
            <span><strong>${escapeHtml(product.name)}</strong><small>${escapeHtml(product.category)} · ${escapeHtml(product.sku)}</small></span><b>✓</b>
          </label>`).join("") || `<div class="empty-inline">Chưa có ${generationMode === "new_product" ? "sản phẩm R&D" : "sản phẩm đã duyệt và đồng bộ"}. <button type="button" class="text-button" data-nav="products">Mở quản lý sản phẩm</button></div>`}
        </div>
        <div class="step-label"><span>03</span><div><p>CÂU LỆNH</p><h3>Mô tả chiến dịch</h3></div></div>
        <textarea name="brief" rows="5" maxlength="500" placeholder="Ví dụ: Tạo video 30 giây giới thiệu sản phẩm cho nhà vườn, giọng gần gũi, nhấn mạnh cách sử dụng đúng hướng dẫn..." required>${escapeHtml(studioDraft.brief)}</textarea>
        <div class="field-row">
          <label><span>Mục tiêu</span><select name="goal"><option value="awareness" ${studioDraft.goal === "awareness" ? "selected" : ""}>Nhận diện</option><option value="education" ${studioDraft.goal === "education" ? "selected" : ""}>Hướng dẫn</option><option value="launch" ${studioDraft.goal === "launch" ? "selected" : ""}>Ra mắt</option><option value="conversion" ${studioDraft.goal === "conversion" ? "selected" : ""}>Thu hút liên hệ</option></select></label>
          <label class="${mediaIntent === "video" ? "" : "muted-field"}"><span>Thời lượng video</span><select name="duration" ${mediaIntent === "video" ? "" : "disabled"}><option ${studioDraft.duration === "30 giây" ? "selected" : ""}>30 giây</option><option ${studioDraft.duration === "15 giây" ? "selected" : ""}>15 giây</option><option ${studioDraft.duration === "45 giây" ? "selected" : ""}>45 giây</option></select><small>${mediaIntent === "video" ? "Có thể ghi rõ trong prompt, ví dụ: video 20 giây." : "Tắt khi đang tạo ảnh."}</small></label>
        </div>
        <fieldset><legend>Media AI</legend>
          <label class="channel-check ${mediaIntent === "image" ? "active" : ""}"><input type="radio" name="mediaIntent" value="image" ${mediaIntent === "image" ? "checked" : ""}><span>▧</span><b>Ảnh AI</b><small>Một hoặc nhiều ảnh theo prompt</small></label>
          <label class="channel-check ${mediaIntent === "video" ? "active" : ""}"><input type="radio" name="mediaIntent" value="video" ${mediaIntent === "video" ? "checked" : ""}><span>▶</span><b>Video AI</b><small>Cần provider AI video server-side</small></label>
        </fieldset>
        <div class="provider-strip">
          ${ensureSelectedMediaProvider(mediaIntent).map((provider) => `<label class="${provider.status} ${selectedMediaProvider[mediaIntent] === provider.id ? "active" : ""}">
            <input type="radio" name="mediaProvider" value="${provider.id}" ${selectedMediaProvider[mediaIntent] === provider.id ? "checked" : ""}>
            <strong>${escapeHtml(provider.label)}</strong><small>${escapeHtml(providerStatusLabel(provider.status))}</small>
          </label>`).join("") || `<div class="empty-inline">Chưa có provider ${mediaIntent === "video" ? "video" : "ảnh"} bật cho runtime hiện tại.</div>`}
        </div>
        <div class="provider-note">Provider chỉ hiện khi runtime hiện tại có adapter chạy được. Tạo media thật vẫn cần key server-side trong .env.local.server.</div>
        <label class="ai-image-toggle">
          <span>AI</span>
          <span><strong>AI Creative bắt buộc</strong><small>Tiêu đề, caption, hashtag và media được tạo qua Edge Function. CTZ không còn tự render template thay thế.</small></span>
        </label>
        <fieldset><legend>Nền tảng</legend>
          <label class="channel-check ${draftPlatforms.includes("tiktok") ? "active" : ""}"><input type="checkbox" name="platform" value="tiktok" ${draftPlatforms.includes("tiktok") ? "checked" : ""}><span>♪</span><b>TikTok</b><small>Ưu tiên MVP</small></label>
          <label class="channel-check ${draftPlatforms.includes("facebook") ? "active" : ""}"><input type="checkbox" name="platform" value="facebook" ${draftPlatforms.includes("facebook") ? "checked" : ""}><span>f</span><b>Facebook</b><small>Xem trước</small></label>
          <label class="channel-check ${draftPlatforms.includes("youtube") ? "active" : ""}"><input type="checkbox" name="platform" value="youtube" ${draftPlatforms.includes("youtube") ? "checked" : ""}><span>▶</span><b>YouTube</b><small>Xem trước</small></label>
        </fieldset>
        <div class="safe-note ${generationMode === "new_product" ? "concept-note" : ""}"><span>⌾</span><p><strong>${generationMode === "new_product" ? "Chế độ concept nội bộ" : "Guardrail đang bật"}</strong>${generationMode === "new_product" ? "Ảnh/video tạo ra mang nhãn R&D và không thể chuyển sang hàng đợi đăng." : "CTZ chỉ sử dụng tuyên bố đã duyệt và tự động chèn cảnh báo an toàn."}</p></div>
        <div class="media-actions">
          <button class="button button-secondary generate" name="renderAction" value="image" type="submit" ${activeProduct && comboReady ? "" : "disabled"}>▧ Tạo ảnh AI</button>
          <button class="button button-primary generate" name="renderAction" value="video" type="submit" ${activeProduct && comboReady ? "" : "disabled"}>▶ Tạo video AI <span>→</span></button>
        </div>
      </form>
      <aside class="panel source-panel">
        <div class="panel-title"><div><p>NGUỒN SỰ THẬT</p><h3>Hồ sơ đang sử dụng</h3></div>${activeProduct ? statusBadge(activeProduct.status) : ""}</div>
        ${activeProduct ? productDossier(activeProduct) : "<p class='muted'>Chưa có hồ sơ phù hợp với chế độ đã chọn.</p>"}
      </aside>
    </section>`;
}

function productDossier(product) {
  return `<div class="dossier-hero" style="--start:${product.theme.start};--end:${product.theme.end};--accent:${product.theme.accent}">
    ${product.imageUrl ? `<img class="product-packshot" src="${escapeHtml(product.imageUrl)}" alt="${escapeHtml(product.name)}">` : `<div class="bottle"><span>CTZ</span><strong>${escapeHtml(product.name)}</strong><small>${escapeHtml(product.category)}</small></div>`}
  </div>
  <dl class="dossier">
    <div><dt>Mã sản phẩm</dt><dd>${escapeHtml(product.sku)}</dd></div>
    <div><dt>Người duyệt</dt><dd>${escapeHtml(product.approvedBy)}</dd></div>
    <div><dt>Ngày duyệt</dt><dd>${formatDate(product.approvedAt)}</dd></div>
  </dl>
  <div class="claim-box"><p>TUYÊN BỐ ĐƯỢC PHÉP</p>${product.approvedClaims.map((claim) => `<div><span>✓</span>${escapeHtml(claim)}</div>`).join("")}</div>
  <div class="warning-box"><p>CẢNH BÁO BẮT BUỘC</p><div>${escapeHtml(product.warnings[0])}</div></div>`;
}

function renderProducts() {
  const visibleProducts = products.filter(isProductVisible);
  return `
    ${pageHeading("PRODUCT KNOWLEDGE BASE", "Quản lý sản phẩm", "Thư mục là hồ sơ chuẩn; Boss có thể nhập tay hoặc gửi file để agent chuẩn hóa vào Supabase local.", `<div class="heading-actions"><label class="button button-secondary ${appRole !== "admin" ? "disabled" : ""}">Nhập file sản phẩm<input type="file" id="productImport" accept=".json,.csv,.doc,.docx,.xls,.xlsx,application/json,text/csv,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ${appRole !== "admin" ? "disabled" : ""}></label><button class="button button-primary" data-action="create-product" ${appRole !== "admin" ? "disabled" : ""}>＋ Thêm sản phẩm R&D</button></div>`)}
    ${agentContext("products")}
    <section class="product-stats">
      <span>${visibleProducts.length} hồ sơ đang bán</span><span>${visibleProducts.filter(isProductPublishable).length} sẵn sàng</span><span>${visibleProducts.filter((p) => !isProductPublishable(p)).length} cần xử lý</span>
      <span class="${dataMode === "supabase" ? "green" : "amber"}">${isLocalSupabase ? "● Supabase Local" : dataMode === "supabase" ? "● Supabase cấu hình ngoài" : "● Local demo"}</span>
    </section>
    <section class="product-grid">
      ${visibleProducts.length ? visibleProducts.map((product) => `<article class="panel product-card">
        <div class="product-art" style="--start:${product.theme.start};--end:${product.theme.end};--accent:${product.theme.accent}">
          <span>${escapeHtml(product.sku)}</span>${product.imageUrl ? `<img class="product-packshot card" src="${escapeHtml(product.imageUrl)}" alt="${escapeHtml(product.name)}" loading="lazy">` : `<div class="bottle small"><span>CTZ</span><strong>${escapeHtml(product.name)}</strong></div>`}
        </div>
        <div class="product-card-body">
          <div>${statusBadge(product.status)}<small>${escapeHtml(product.category)}</small></div>
          <h3>${escapeHtml(product.name)}</h3>
          <p>${isProductPublishable(product) ? escapeHtml(product.approvedClaims[0]) : "Hồ sơ chưa đủ điều kiện xuất bản hoặc chưa đồng bộ thư mục."}</p>
          <div class="sync-line sync-${product.syncStatus}"><span>${product.syncStatus === "synced" ? "✓" : product.syncStatus === "conflict" ? "!" : "↗"}</span>${product.syncStatus === "synced" ? `Đã đồng bộ folder · v${product.version}` : product.syncStatus === "conflict" ? "Xung đột phiên bản — khóa xuất bản" : `Chờ xuất folder · v${product.version}`}</div>
          <footer><span>${product.mode === "new_product" ? "R&D nội bộ" : "Sản phẩm hiện có"}</span><span>${product.approvedClaims.length} tuyên bố</span></footer>
          <div class="product-actions">
            <button class="text-button" data-edit-product="${product.id}" ${!["admin","technical_legal"].includes(appRole) ? "disabled" : ""}>Chỉnh sửa</button>
            <button class="text-button" data-export-product="${product.id}" ${!["admin","technical_legal"].includes(appRole) ? "disabled" : ""}>Xuất JSON</button>
            ${dataMode === "supabase" ? `<label class="text-button upload-label ${!["admin","marketing","technical_legal"].includes(appRole) ? "disabled" : ""}">Tải media<input type="file" data-upload-product="${product.id}" accept="image/png,image/jpeg,image/webp,video/mp4" ${!["admin","marketing","technical_legal"].includes(appRole) ? "disabled" : ""}></label>` : ""}
            <button class="text-button danger" data-archive-product="${product.id}" ${appRole !== "admin" ? "disabled" : ""}>Ngừng bán / Ẩn</button>
          </div>
        </div>
      </article>`).join("") : `<div class="empty small"><span>◇</span><h3>Không có sản phẩm đang bán</h3><p>Sản phẩm đã ngừng bán sẽ được ẩn khỏi thư viện nhưng vẫn giữ lịch sử liên quan.</p></div>`}
    </section>`;
}

function renderApprovals() {
  const campaign = getCampaign() || state.campaigns[0];
  if (campaign) selectedCampaignId = campaign.id;
  return `
    ${pageHeading("QUALITY GATE", "Trung tâm phê duyệt", "Mọi thay đổi nội dung sẽ tự động hủy phê duyệt cũ và tăng phiên bản.")}
    ${agentContext("approvals")}
    ${state.campaigns.length ? `<section class="approval-layout">
      <aside class="panel approval-list">
        <div class="panel-title"><div><p>HÀNG CHỜ</p><h3>${state.campaigns.length} chiến dịch</h3></div></div>
        ${state.campaigns.map((item) => `<button class="${item.id === selectedCampaignId ? "active" : ""}" data-select-campaign="${item.id}">
          <span>${item.platforms.includes("tiktok") ? "♪" : "✦"}</span><div><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.productName)} · v${item.version}</small></div>${statusBadge(item.status)}
        </button>`).join("")}
      </aside>
      <div class="approval-main">${campaign ? renderCampaignDetail(campaign) : ""}</div>
    </section>` : emptyState("Hàng chờ đang trống", "Tạo chiến dịch đầu tiên để bắt đầu quy trình duyệt.", "studio")}`;
}

function renderCampaignDetail(campaign) {
  const product = getProduct(campaign.productId);
  const variant = campaign.variants[previewPlatform] || Object.values(campaign.variants)[0];
  const mediaAssets = mediaAssetsForCampaign(campaign);
  const editAllowed = canEditCampaign(appRole);
  const deleteAllowed = canDeleteCampaign(campaign, appRole);
  if (!campaign.variants[previewPlatform]) previewPlatform = campaign.platforms[0];
  return `<article class="panel review-card">
    <div class="review-header">
      <div><p>${escapeHtml(campaign.productName)} · PHIÊN BẢN ${campaign.version}</p><h2>${escapeHtml(campaign.title)}</h2></div>
      <div class="review-actions">
        <button class="button button-secondary compact" data-action="edit-campaign" title="${editAllowed ? "Chỉnh sửa campaign" : "Cần quyền admin, marketing hoặc technical_legal để chỉnh sửa."}" ${editAllowed ? "" : "disabled"}>Chỉnh sửa</button>
        <button class="button button-danger compact" data-delete-campaign="${campaign.id}" title="${deleteAllowed ? "Xóa campaign khỏi hàng phê duyệt" : "Cần quyền admin/marketing và campaign chưa đăng để xóa."}" ${deleteAllowed ? "" : "disabled"}>Xóa</button>
      </div>
    </div>
    <div class="platform-tabs">${campaign.platforms.map((platform) => `<button class="${previewPlatform === platform ? "active" : ""}" data-preview="${platform}">${campaign.variants[platform].label}</button>`).join("")}</div>
    <div class="review-content">
      <div class="phone-preview" style="--start:${product?.theme.start};--end:${product?.theme.end};--accent:${product?.theme.accent}">
        <div class="phone-top">9:41 <span>● ◒ ▰</span></div>
        <div class="video-scene">
          <span class="scene-tag">CTZ · ${escapeHtml(product?.category)}</span>
          <div class="bottle"><span>CTZ</span><strong>${escapeHtml(product?.name)}</strong><small>${escapeHtml(product?.sku)}</small></div>
          <h3>${escapeHtml(campaign.title)}</h3>
          <div class="video-controls">♥<br>●<br>↗</div>
          <p>@ctz.official<br>${escapeHtml(variant?.caption.slice(0, 95))}…</p>
        </div>
      </div>
      <div class="copy-review">
        <section><p>TIÊU ĐỀ</p><h3>${escapeHtml(variant?.title || campaign.title)}</h3></section>
        <section><p>CAPTION</p><div class="caption-copy">${escapeHtml(variant?.caption || campaign.caption).replaceAll("\n", "<br>")}</div></section>
        ${campaign.mediaType === "video" ? `<section><p>KỊCH BẢN VIDEO · 30 GIÂY</p><ol>${campaign.script.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ol></section>` : `<section><p>BỘ HASHTAG</p><div class="caption-copy">${escapeHtml((campaign.hashtags || []).join(" "))}</div></section>`}
        ${renderAiCreativeAnalysis(campaign)}
        <section><p>MEDIA ĐÃ RENDER</p>${mediaAssets.length ? `<div class="media-gallery">${mediaAssets.map(renderMediaAsset).join("")}</div>` : `<div class="empty-inline">Chưa có media render thật. Hãy tạo ảnh hoặc video trong Content Studio.</div>`}</section>
        <div class="compliance-result ${campaign.compliance.passed ? "pass" : "fail"}"><span>${campaign.compliance.passed ? "✓" : "!"}</span><div><strong>${campaign.compliance.passed ? "Kiểm tra tuân thủ đạt" : "Phát hiện nội dung không được phép"}</strong><p>${campaign.compliance.passed ? "Nội dung được tạo từ hồ sơ đã duyệt và có cảnh báo bắt buộc." : campaign.compliance.violations.join(", ")}</p></div></div>
      </div>
    </div>
  </article>
  <section class="approval-gates">
    ${approvalGate("boss", "01", "Boss duyệt xuất bản", "Boss là người duyệt cuối cho nội dung, media, caption và kênh đăng.", campaign)}
  </section>`;
}

function renderAiCreativeAnalysis(campaign) {
  const analysis = campaign.aiCreative?.analysis;
  const imagePrompt = campaign.aiCreative?.imagePrompt;
  if (!analysis && !imagePrompt) return "";
  const fields = analysis && typeof analysis === "object"
    ? Object.entries(analysis)
      .filter(([, value]) => value && (!Array.isArray(value) || value.length))
      .map(([key, value]) => {
        const text = Array.isArray(value) ? value.join("; ") : String(value);
        return `<div><strong>${escapeHtml(key)}</strong><span>${escapeHtml(text)}</span></div>`;
      }).join("")
    : "";
  return `<section><p>AI PHAN TICH TRUOC KHI TAO ANH</p>
    <div class="caption-copy">${fields || "<span>Chua co analysis co cau truc.</span>"}${imagePrompt ? `<hr><strong>imagePrompt</strong><br>${escapeHtml(imagePrompt)}` : ""}</div>
  </section>`;
}

function renderAgentActivity(campaign) {
  const events = state.audit
    .filter((event) => event.action.startsWith("agent.") && event.details?.campaignId === campaign.id)
    .slice(0, 8);
  if (!events.length) return "";
  return `<div class="agent-activity">
    <p>AGENT ACTIVITY</p>
    ${events.map((event) => `<div><strong>${escapeHtml(event.details.agent || "CTZ Agent")}</strong><span>${escapeHtml(event.details.message || event.action.replace("agent.", ""))}</span><time>${formatDate(event.at)}</time></div>`).join("")}
  </div>`;
}

function approvalGate(stage, number, title, text, campaign) {
  const approval = campaign.approvals[stage];
  const conceptLocked = stage === "boss" && campaign.generationMode === "new_product";
  const locked = conceptLocked;
  return `<article class="panel gate ${approval ? "approved" : ""}">
    <span class="gate-number">${approval ? "✓" : number}</span><div><h3>${title}</h3><p>${text}</p>
    ${approval ? `<small>Duyệt bởi ${escapeHtml(approval.actor)} · ${formatDate(approval.at)} · v${approval.version}</small>` : ""}
    ${stage === "boss" ? renderAgentActivity(campaign) : ""}</div><button class="button ${approval ? "button-approved" : "button-primary"} compact" data-approve="${stage}" ${approval || locked ? "disabled" : ""}>${approval ? "Đã duyệt" : conceptLocked ? "Chỉ dùng nội bộ" : locked ? "Chờ bước 01" : "Xác nhận duyệt"}</button>
  </article>`;
}

function renderPublishing() {
  const ready = state.campaigns.filter((campaign) =>
    campaign.status === CAMPAIGN_STATUSES.READY || campaign.status === CAMPAIGN_STATUSES.PUBLISHED
  );
  const platforms = [
    { id: "facebook", label: "Facebook Page", symbol: "f" },
    { id: "tiktok", label: "TikTok", symbol: "♪" },
    { id: "youtube", label: "YouTube", symbol: "▶" },
  ];
  return `
    ${pageHeading("DISTRIBUTION", "Kết nối và xuất bản thật", "OAuth chạy phía máy chủ. Khi chưa đăng nhập, CTZ khóa nút đăng nhưng vẫn cho tạo và phê duyệt nội dung.")}
    ${agentContext("publishing")}
    ${dataMode === "supabase" && !appSession ? `<form class="system-banner warning login-inline" id="internalLoginForm"><div><strong>Chưa đăng nhập nội bộ.</strong><span>Local mặc định: admin@ctz.local / CtzLocal123!</span></div><input type="email" name="email" value="admin@ctz.local" required><input type="password" name="password" value="CtzLocal123!" required><button class="button button-primary compact">Đăng nhập</button></form>` : dataMode === "supabase" ? `<div class="system-banner session-banner"><span>Đã đăng nhập: ${escapeHtml(appSession.user.email || "")}</span><button class="text-button" data-action="internal-signout">Đăng xuất</button></div>` : ""}
    <section class="social-grid">
      ${platforms.map((platform) => {
        const { account, connected, label } = connectionState(platform.id);
        const needsLogin = !account || ["disconnected", "expired", "revoked", "missing_permission"].includes(account.status);
        return `<article class="panel social-card ${connected ? "connected" : ""}">
          <div class="connector-brand ${platform.id}">${platform.symbol}</div>
          <div><p>${platform.label.toUpperCase()}</p><h3>${account ? escapeHtml(account.display_name) : platform.id === "youtube" ? "Chưa nhập key / chưa đăng nhập" : "Chưa đăng nhập"}</h3>
            <span class="${connected ? "green" : "amber"}">● ${escapeHtml(label)}</span>
          </div>
          <button class="button ${connected ? "button-secondary" : "button-primary"} compact" data-connect-platform="${platform.id}" ${dataMode !== "supabase" || !appSession || appRole !== "admin" ? "disabled" : ""}>${connected ? "Kết nối lại" : needsLogin ? "Đăng nhập" : "Kiểm tra quyền"}</button>
          ${account?.missing_scopes?.length ? `<small class="permission-warning">Thiếu quyền: ${escapeHtml(account.missing_scopes.join(", "))}</small>` : ""}
        </article>`;
      }).join("")}
    </section>
    <section class="publishing-layout">
      <article class="panel publish-ready">
        <div class="panel-title"><div><p>NỘI DUNG ĐỦ ĐIỀU KIỆN</p><h3>Sẵn sàng xuất bản</h3></div><span>${ready.length} mục</span></div>
        ${ready.length ? ready.map((campaign) => {
          const youtubeMedia = readyMediaForCampaign(campaign, "youtube");
          const media = youtubeMedia;
          return `<div class="publish-row">
            <span class="publish-icon">${campaign.internalOnly ? "R&D" : "➤"}</span><div><strong>${escapeHtml(campaign.title)}</strong><small>${escapeHtml(campaign.productName)} · v${campaign.version} · ${media ? `Media ${media.asset_type}` : "Chưa có media cloud"}</small></div>
            <div class="platform-publish-actions">
              ${campaign.platforms.map((platform) => {
                const media = readyMediaForCampaign(campaign, platform);
                const { account, connected } = connectionState(platform);
                const publishedJob = state.jobs.find((job) => job.campaignId === campaign.id && job.campaignVersion === campaign.version && job.platform === platform && job.status === "published");
                const permission = canPublishWithMedia(campaign, { connected, expiresAt: account?.token_expires_at }, media, platform);
                if (publishedJob) return `<span class="status-badge status-published">${platform}: Đã đăng</span>`;
                const disabled = !permission.allowed || campaign.internalOnly || dataMode !== "supabase" || !["admin","publisher"].includes(appRole);
                return `<button class="button button-primary compact" title="${escapeHtml(permission.reason)}" data-real-publish="${campaign.id}" data-platform="${platform}" data-account="${account?.id || ""}" data-asset="${media?.id || ""}" ${disabled ? "disabled" : ""}>${media ? connected ? `Đăng ${platform}` : `${platform}: Chưa đăng nhập` : platform === "youtube" ? "Cần media video ready" : "Cần media ready"}</button>`;
              }).join("")}
            </div>
          </div>`;
        }).join("") : `<div class="empty small"><span>✓</span><h3>Chưa có nội dung sẵn sàng</h3><p>Boss duyệt nội dung để mở khóa xuất bản.</p></div>`}
      </article>
      <article class="panel jobs-panel">
        <div class="panel-title"><div><p>HÀNG ĐỢI</p><h3>Lịch sử xuất bản</h3></div></div>
        ${state.jobs.length ? state.jobs.slice(0, 8).map((job) => `<div class="job-row"><span class="${job.status}"></span><div><strong>${job.platform.toUpperCase()} · ${job.visibility === "private" ? "Riêng tư" : job.visibility === "unlisted" ? "Không công khai" : "Công khai"}</strong><small>${job.status} · ${formatDate(job.publishedAt || job.createdAt)}</small></div><code>${escapeHtml(job.externalId || job.id.slice(-8))}</code></div>`).join("") : "<p class='muted'>Chưa có tác vụ xuất bản.</p>"}
      </article>
    </section>`;
}

function renderAudit() {
  return `
    ${pageHeading("GOVERNANCE", "Nhật ký hệ thống", "Dấu vết tạo, sửa, duyệt, kết nối và xuất bản. Bản production phải lưu append-only phía máy chủ.", `<button class="button button-secondary compact" data-action="export-audit">Xuất JSON</button>`)}
    <article class="panel audit-panel">
      <div class="audit-head"><span>Thời gian</span><span>Người thực hiện</span><span>Hành động</span><span>Chi tiết</span></div>
      ${state.audit.map((event) => `<div class="audit-row"><time>${formatDate(event.at)}</time><strong>${escapeHtml(event.actor)}</strong><code>${escapeHtml(event.action)}</code><span>${escapeHtml(event.details.message || event.details.title || event.details.campaignId || "—")}</span></div>`).join("")}
    </article>
    <div class="danger-zone"><p><strong>Chế độ demo</strong> Có thể xóa dữ liệu local để chạy lại kịch bản nghiệm thu.</p><button class="text-button danger" data-action="reset-demo">Đặt lại dữ liệu demo</button></div>`;
}

function bindViewEvents() {
  $$("[data-nav]").forEach((button) => button.addEventListener("click", () => navigate(button.dataset.nav)));
  $$("[data-campaign]").forEach((button) => button.addEventListener("click", () => { selectedCampaignId = button.dataset.campaign; }));
  $$("[data-select-campaign]").forEach((button) => button.addEventListener("click", () => {
    selectedCampaignId = button.dataset.selectCampaign;
    renderView();
  }));
  $$("[data-preview]").forEach((button) => button.addEventListener("click", () => {
    previewPlatform = button.dataset.preview;
    renderView();
  }));
  $$("[data-approve]").forEach((button) => button.addEventListener("click", () => handleApprove(button.dataset.approve)));
  $$("[data-revise-asset]").forEach((button) => button.addEventListener("click", () => openReviseMediaDialog(button.dataset.reviseAsset)));
  $$("[data-real-publish]").forEach((button) => button.addEventListener("click", () => handleRealPublish(button)));
  $$("[data-delete-campaign]").forEach((button) => button.addEventListener("click", () => handleDeleteCampaign(button.dataset.deleteCampaign)));

  $("#campaignForm")?.addEventListener("submit", handleGenerate);
  $$('input[name="generationMode"]').forEach((input) => input.addEventListener("change", () => {
    rememberStudioDraft();
    generationMode = input.value;
    selectedProductId = products.find((product) =>
      isProductVisible(product) &&
      (generationMode === "new_product" ? product.mode === "new_product" : isProductPublishable(product))
    )?.id || null;
    renderView();
  }));
  $$('input[name="productId"]').forEach((input) => input.addEventListener("change", () => {
    rememberStudioDraft();
    selectedProductId = input.value;
    renderView();
  }));
  $('input[name="comboMode"]')?.addEventListener("change", (event) => {
    rememberStudioDraft();
    comboMode = event.currentTarget.checked;
    selectedComboProductIds = comboMode ? [selectedProductId].filter(Boolean) : [];
    renderView();
  });
  $$('input[name="comboProductId"]').forEach((input) => input.addEventListener("change", () => {
    rememberStudioDraft();
    selectedComboProductIds = $$('input[name="comboProductId"]:checked').map((item) => item.value);
    selectedProductId = selectedComboProductIds[0] || selectedProductId;
    renderView();
  }));
  $$('input[name="platform"]').forEach((input) => input.addEventListener("change", () => {
    rememberStudioDraft();
    input.closest("label").classList.toggle("active", input.checked);
  }));
  $$('input[name="mediaIntent"]').forEach((input) => input.addEventListener("change", () => {
    rememberStudioDraft();
    mediaIntent = input.value;
    const providers = availableProvidersForMedia(mediaIntent);
    if (!providers.some((provider) => provider.id === selectedMediaProvider[mediaIntent])) {
      selectedMediaProvider[mediaIntent] = providers[0]?.id || "";
    }
    renderView();
  }));
  $$('input[name="mediaProvider"]').forEach((input) => input.addEventListener("change", () => {
    rememberStudioDraft();
    selectedMediaProvider[mediaIntent] = input.value;
    renderView();
  }));
  $('[data-action="edit-campaign"]')?.addEventListener("click", openEditDialog);
  $('[data-action="create-product"]')?.addEventListener("click", () => openProductDialog());
  $$("[data-edit-product]").forEach((button) => button.addEventListener("click", () => openProductDialog(getProduct(button.dataset.editProduct))));
  $$("[data-export-product]").forEach((button) => button.addEventListener("click", () => handleProductExport(getProduct(button.dataset.exportProduct))));
  $$("[data-archive-product]").forEach((button) => button.addEventListener("click", () => handleArchiveProduct(button.dataset.archiveProduct)));
  $$("[data-upload-product]").forEach((input) => input.addEventListener("change", () => handleAssetUpload(input)));
  $("#productImport")?.addEventListener("change", (event) => handleProductImport(event.target.files?.[0]));
  $("#internalLoginForm")?.addEventListener("submit", handleInternalLogin);
  $('[data-action="internal-signout"]')?.addEventListener("click", handleInternalSignOut);
  $$("[data-connect-platform]").forEach((button) => button.addEventListener("click", () => handleSocialConnect(button.dataset.connectPlatform)));
  $('[data-action="export-audit"]')?.addEventListener("click", exportAudit);
  $('[data-action="reset-demo"]')?.addEventListener("click", () => {
    if (!confirm("Xóa toàn bộ chiến dịch và lịch sử demo trên trình duyệt này?")) return;
    state = resetState();
    selectedCampaignId = null;
    renderShell();
    toast("Đã đặt lại dữ liệu demo.");
  });
}

function navigate(view) {
  activeView = view;
  document.body.classList.remove("menu-open");
  renderShell();
}

async function handleGenerateWithBackendQueue({ data, product, comboProducts = [], platforms, selectedMedia }) {
  if (!product) return toast("Vui long chon san pham truoc khi giao viec cho Agent.", "error");
  try {
    toast("Da gui lenh cho backend Agent Runtime.");
    const durationFromSelect = Number(String(data.get("duration") || "30").match(/\d+/)?.[0] || 30);
    const response = await fetch(`${config.localMediaUrl}/agent-tasks/content-studio`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${appSession.access_token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        input: {
          productId: product.id,
          productIds: comboProducts.length > 1 ? comboProducts.map((item) => item.id) : [product.id],
          productName: product.name,
          prompt: data.get("brief"),
          goal: data.get("goal"),
          generationMode: data.get("generationMode"),
          requestedMedia: selectedMedia,
          mediaProvider: selectedMediaProvider[selectedMedia],
          durationSeconds: durationFromSelect,
          platforms,
        },
      }),
    });
    const responseText = await response.text();
    let payload = {};
    try {
      payload = responseText ? JSON.parse(responseText) : {};
    } catch {
      payload = { error: responseText };
    }
    if (payload.task) replaceAgentTask(payload.task);
    if (!response.ok || !payload.ok) {
      throw new Error(payload.error || payload.task?.error || "Backend Agent Runtime chua thuc thi duoc lenh.");
    }
    const campaignId = payload.campaign?.id || payload.task?.output?.campaignId || null;
    await loadProducts();
    if (payload.campaign) {
      state.campaigns = state.campaigns.some((item) => item.id === payload.campaign.id)
        ? state.campaigns
        : [payload.campaign, ...state.campaigns];
      selectedCampaignId = campaignId;
      previewPlatform = platforms[0];
      activeView = "approvals";
    }
    logAgent("Agent Runtime Worker", "agent_runtime.completed", {
      title: payload.campaign?.title || product.name,
      campaignId: payload.campaign?.id || payload.task?.output?.campaignId,
      message: "Backend worker da chay workflow va chuyen sang cho Boss.",
    });
    persist();
    renderShell();
    toast("Backend Agent đã tạo AI content, media và chuyển sang cho Boss duyệt.");
  } catch (error) {
    const message = error instanceof TypeError
      ? "Không kết nối được CTZ media service ở port 4175. Hãy bật npm run media:local hoặc npm run dev:local."
      : error.message;
    toast(message, "error");
  }
}

async function handleGenerate(event) {
  event.preventDefault();
  rememberStudioDraft(event.currentTarget);
  const data = new FormData(event.currentTarget);
  const pickedProducts = comboMode
    ? selectedComboProductIds.map(getProduct).filter(Boolean)
    : [getProduct(data.get("productId"))].filter(Boolean);
  const product = pickedProducts[0] || null;
  const comboProducts = comboMode ? pickedProducts : [];
  const platforms = data.getAll("platform");
  const submitter = event.submitter?.value;
  const requestedMedia = data.get("mediaIntent") || mediaIntent;
  const selectedMedia = submitter === "video" ? "video" : requestedMedia === "video" ? "image" : requestedMedia;
  mediaIntent = selectedMedia;

  if (comboMode && comboProducts.length < 2) {
    return toast("Combo cần ít nhất 2 sản phẩm đã duyệt.", "error");
  }
  if (!platforms.length) {
    platforms.push("tiktok");
    toast("Chưa chọn nền tảng; CTZ dùng rule TikTok làm mặc định.", "error");
  }

  if (dataMode === "supabase" && appSession && isLocalSupabase) {
    return handleGenerateWithBackendQueue({ data, product, comboProducts, platforms, selectedMedia });
  }

  let task = addAgentTask(startAgentTask(createAgentTask({
    title: `Content Studio · ${product?.name || "Chưa chọn sản phẩm"}`,
    input: {
      productId: product?.id || null,
      prompt: data.get("brief"),
      requestedMedia: selectedMedia,
      mediaProvider: selectedMediaProvider[selectedMedia],
      platforms,
    },
  })));

  try {
    const durationFromSelect = Number(String(data.get("duration") || "30").match(/\d+/)?.[0] || 30);
    task = replaceAgentTask(updateAgentStep(task, "command", { status: "running", message: "Đang phân tích lệnh Boss." }));
    const mediaPlan = analyzeMediaPrompt({
      prompt: data.get("brief"),
      requestedMedia: selectedMedia,
      fallbackDurationSeconds: durationFromSelect,
    });
    task = replaceAgentTask(updateAgentStep(task, "command", { status: "completed", message: `Đã tạo ${mediaPlan.mediaType} plan.` }));
    task = replaceAgentTask(updateAgentStep(task, "product", { status: "running", message: "Đang kiểm tra hồ sơ sản phẩm." }));

    const campaign = generateCampaign({
      product,
      comboProducts,
      brief: data.get("brief"),
      goal: data.get("goal"),
      platforms,
      generationMode: data.get("generationMode"),
      mediaType: mediaPlan.mediaType,
      brand,
    });
    task = replaceAgentTask(updateAgentStep(task, "product", { status: "completed", message: `${campaign.productName} đủ điều kiện cho workflow này.` }));
    logAgent("Boss Command Agent", "boss_command.completed", {
      title: campaign.title,
      campaignId: campaign.id,
      message: `Đã phân tích lệnh Boss thành ${mediaPlan.mediaType} plan.`,
      mediaPlan,
    });

    if (dataMode === "supabase") {
      if (mediaPlan.mediaType === "video") {
        task = replaceAgentTask(failAgentTask(task, "AI_VIDEO_PROVIDER_NOT_CONFIGURED", "creative"));
        persist();
        renderShell();
        return toast("Chưa cấu hình AI video provider, CTZ không tạo draft giả.", "error");
      }

      const primaryPlatform = platforms.includes("youtube") ? "youtube" : platforms[0];
      task = replaceAgentTask(updateAgentStep(task, "creative", { status: "running", message: `Đang gọi AI provider tạo copy và ${mediaPlan.imageCount} ảnh.` }));
      let creativeResult;
      try {
        creativeResult = await generateAiCreativeAssets({ product, campaign, brand, mediaPlan, platform: primaryPlatform, prompt: data.get("brief") });
      } catch (aiError) {
        task = replaceAgentTask(failAgentTask(task, aiError, "creative"));
        persist();
        renderShell();
        return toast(`AI chưa tạo được content/media: ${aiError.message}. CTZ không tạo caption giả.`, "error");
      }

      let aiCampaign = creativeResult.campaign;
      task = replaceAgentTask(updateAgentStep(task, "creative", { status: "completed", message: "Đã tạo AI content, prompt và media." }));
      task = replaceAgentTask(updateAgentStep(task, "compliance", { status: "running", message: "Đang kiểm tra claims, image prompt và rule nền tảng." }));
      aiCampaign.compliance = checkCompliance(buildCampaignComplianceText(aiCampaign), product, aiCampaign.platforms);
      task = replaceAgentTask(updateAgentStep(task, "compliance", {
        status: aiCampaign.compliance.passed ? "completed" : "failed",
        message: aiCampaign.compliance.passed ? "Nội dung đạt kiểm tra tuân thủ." : aiCampaign.compliance.violations.join(", "),
      }));
      if (!aiCampaign.compliance.passed) {
        task = replaceAgentTask(failAgentTask(task, "CONTENT_COMPLIANCE_FAILED", "compliance"));
        persist();
        renderShell();
        return toast("AI content chưa đạt kiểm tra tuân thủ, CTZ không gửi phương án giả.", "error");
      }
      if (!creativeResult.renderedAssets?.length) throw new Error("AI_MEDIA_PROVIDER_EMPTY_OUTPUT");

      await saveCampaign(aiCampaign);
      task = replaceAgentTask(updateAgentStep(task, "vault", { status: "running", message: "Đang lưu media vào local vault và Supabase private bucket." }));
      const records = await uploadGeneratedMedia({ product, campaign: aiCampaign, renderedAssets: creativeResult.renderedAssets });
      aiCampaign.mediaAssetIds = records.map((record) => record.id);
      product.assetRecords = [...(product.assetRecords || []), ...records];
      task = replaceAgentTask(updateAgentStep(task, "vault", { status: "completed", message: `Đã lưu ${records.length} media.` }));
      task = replaceAgentTask({
        ...waitForBoss(task),
        output: {
          campaignId: aiCampaign.id,
          mediaType: mediaPlan.mediaType,
          waitingForBoss: true,
        },
      });
      state.campaigns.unshift(aiCampaign);
      selectedCampaignId = aiCampaign.id;
      previewPlatform = platforms[0];
      log("campaign.generated", { title: aiCampaign.title, campaignId: aiCampaign.id, mediaType: mediaPlan.mediaType, mediaPlan });
      persist();
      activeView = "approvals";
      renderShell();
      return toast(`CTZ đã tạo AI content và ${records.length} ảnh, chờ Boss duyệt.`);
    }

    task = replaceAgentTask(failAgentTask(task, "AI_CONTENT_PROVIDER_REQUIRED", "creative"));
    persist();
    renderShell();
    return toast("Cần bật Supabase/AI provider để tạo content. CTZ không tạo caption giả từ rule nội bộ.", "error");
  } catch (error) {
    if (task) replaceAgentTask(failAgentTask(task, error));
    toast(error.message, "error");
  }
}
async function handleApprove(stage) {
  const campaign = getCampaign();
  try {
    const updated = approveCampaign(campaign, stage, state.currentUser);
    await saveCampaignWorkflow(updated, stage);
    state.campaigns = state.campaigns.map((item) => item.id === updated.id ? updated : item);
    if (stage === "boss") {
      const task = (state.agentTasks || []).find((item) =>
        item.output?.campaignId === updated.id && item.status === "waiting_boss"
      );
      if (task) {
        let nextTask = updateAgentStep(task, "approval", {
          status: "completed",
          message: "Boss đã duyệt phiên bản hiện tại.",
        });
        nextTask = completeAgentTask(nextTask, { ...(nextTask.output || {}), approvedByBoss: true });
        replaceAgentTask(nextTask);
      }
      logAgent("Boss Approval Agent", "boss_approval.completed", {
        title: updated.title,
        campaignId: updated.id,
        message: "Boss đã duyệt phiên bản hiện tại để mở khóa xuất bản.",
      });
    }
    log(`campaign.${stage}_approved`, { title: updated.title, campaignId: updated.id });
    persist();
    renderShell();
    toast(stage === "boss" ? "Boss đã duyệt. Nội dung sẵn sàng xuất bản." : stage === "marketing" ? "Đã duyệt lớp Marketing." : "Đã duyệt Kỹ thuật / Pháp lý.");
  } catch (error) {
    toast(error.message, "error");
  }
}

function openReviseMediaDialog(assetId) {
  const campaign = getCampaign();
  const product = getProduct(campaign.productId);
  const sourceAsset = mediaAssetsForCampaign(campaign).find((asset) => asset.id === assetId);
  const dialog = $("#editDialog");
  dialog.innerHTML = `<form method="dialog" id="reviseMediaForm">
    <div class="modal-head"><div><p>SỬA MEDIA BẰNG PROMPT</p><h2>${escapeHtml(sourceAsset?.metadata?.originalName || "Ảnh AI")}</h2></div><button type="button" data-close-dialog aria-label="Đóng">×</button></div>
    <label><span>Yêu cầu chỉnh sửa của Boss</span><textarea name="revisionPrompt" rows="5" placeholder="Ví dụ: đổi background thành vườn thanh long buổi sáng, giữ bao bì CTZ rõ hơn, giảm chữ trong ảnh..." required></textarea></label>
    <div class="safe-note"><span>i</span><p><strong>Tạo ảnh mới từ prompt cũ + lệnh sửa</strong>CTZ giữ ảnh cũ, lưu ảnh mới vào local vault và Supabase private bucket, đồng thời hủy duyệt phiên bản hiện tại.</p></div>
    <div class="modal-actions"><button type="button" class="button button-secondary" data-close-dialog>Hủy</button><button class="button button-primary" value="default">Tạo bản sửa</button></div>
  </form>`;
  dialog.showModal();
  $$("[data-close-dialog]", dialog).forEach((button) => button.addEventListener("click", () => dialog.close()));
  $("#reviseMediaForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    try {
      toast("CTZ đang tạo bản ảnh sửa bằng prompt...");
      logAgent("Creative Studio Agent", "creative_revision.started", {
        title: campaign.title,
        campaignId: campaign.id,
        message: "Đang tạo ảnh mới từ prompt cũ và lệnh sửa của Boss.",
      });
      const renderedAssets = await generateAiImageRevisionAssets({
        product,
        campaign,
        brand,
        sourceAsset,
        revisionPrompt: data.get("revisionPrompt"),
        platform: previewPlatform,
      });
      const records = await uploadGeneratedMedia({ product, campaign, renderedAssets });
      const mediaAssetIds = [...new Set([...(campaign.mediaAssetIds || []), ...records.map((record) => record.id)])];
      const updated = editCampaign(campaign, { mediaAssetIds });
      await saveCampaignWorkflow(updated, "edit");
      state.campaigns = state.campaigns.map((item) => item.id === updated.id ? updated : item);
      product.assetRecords = [...(product.assetRecords || []), ...records];
      logAgent("Media Vault Agent", "media_revision.completed", {
        title: updated.title,
        campaignId: updated.id,
        message: "Đã lưu bản ảnh sửa và giữ lại bản cũ.",
      });
      log("campaign.media_revised", { title: updated.title, campaignId: updated.id, message: data.get("revisionPrompt") });
      persist();
      dialog.close();
      renderShell();
      toast("Đã tạo bản ảnh sửa; Boss cần duyệt lại trước khi đăng.");
    } catch (error) {
      toast(error.message, "error");
    }
  });
}

async function handleDeleteCampaign(campaignId) {
  const campaign = getCampaign(campaignId);
  if (!canDeleteCampaign(campaign, appRole)) {
    return toast("Cần quyền admin hoặc marketing, và campaign chưa được đăng, để xóa dự án này.", "error");
  }
  if (!confirm(`Xóa dự án “${campaign.title}” khỏi phần phê duyệt? Media đã render trong Storage sẽ được giữ lại để tra cứu.`)) return;
  try {
    await deleteCampaign(campaignId, state.campaigns);
    state.campaigns = state.campaigns.filter((item) => item.id !== campaignId);
    selectedCampaignId = state.campaigns[0]?.id || null;
    log("campaign.deleted", { campaignId, title: campaign.title });
    persist();
    renderShell();
    toast("Đã xóa dự án khỏi phần phê duyệt.");
  } catch (error) {
    toast(error.message, "error");
  }
}

function openEditDialog() {
  const campaign = getCampaign();
  const dialog = $("#editDialog");
  dialog.innerHTML = `<form method="dialog" id="editForm">
    <div class="modal-head"><div><p>CHỈNH SỬA PHIÊN BẢN ${campaign.version}</p><h2>Nội dung chiến dịch</h2></div><button type="button" data-close-dialog aria-label="Đóng">×</button></div>
    <label><span>Tiêu đề</span><input name="title" value="${escapeHtml(campaign.title)}" required></label>
    <label><span>Caption gốc</span><textarea name="caption" rows="9" required>${escapeHtml(campaign.caption)}</textarea></label>
    <label><span>Bộ hashtag</span><textarea name="hashtags" rows="3" placeholder="#CTZ #NongNghiep">${escapeHtml((campaign.hashtags || []).join(" "))}</textarea></label>
    <div class="safe-note"><span>!</span><p><strong>Phê duyệt sẽ bị đặt lại</strong>Thay đổi tạo phiên bản mới và cần duyệt lại cả hai lớp.</p></div>
    <div class="modal-actions"><button type="button" class="button button-secondary" data-close-dialog>Hủy</button><button class="button button-primary" value="default">Lưu phiên bản mới</button></div>
  </form>`;
  dialog.showModal();
  $$("[data-close-dialog]", dialog).forEach((button) => button.addEventListener("click", () => dialog.close()));
  $("#editForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const product = getProduct(campaign.productId);
    const title = data.get("title");
    const caption = data.get("caption");
    const hashtags = normalizeHashtagsInput(data.get("hashtags"));
    const hashtagLine = hashtags.join(" ");
    const compliance = checkCompliance(`${title} ${caption} ${hashtagLine} ${campaign.aiCreative?.imagePrompt || ""}`, product, campaign.platforms);
    const variants = Object.fromEntries(Object.entries(campaign.variants).map(([key, variant]) => [
      key, { ...variant, title, caption: hashtagLine ? `${caption}\n\n${hashtagLine}` : caption },
    ]));
    const updated = editCampaign(campaign, { title, caption, hashtags, variants, compliance });
    await saveCampaignWorkflow(updated, "edit");
    state.campaigns = state.campaigns.map((item) => item.id === updated.id ? updated : item);
    log("campaign.edited", { title: updated.title, campaignId: updated.id, message: `Tạo phiên bản ${updated.version}; đã hủy phê duyệt cũ.` });
    persist();
    dialog.close();
    renderShell();
    toast(compliance.passed ? "Đã lưu phiên bản mới; cần duyệt lại." : "Đã lưu nhưng phát hiện tuyên bố bị cấm.", compliance.passed ? "success" : "error");
  });
}

function openProductDialog(product = null) {
  const dialog = $("#editDialog");
  const categoryOptions = categories.map((category) =>
    `<option value="${escapeHtml(category.id)}" ${product?.categoryId === category.id ? "selected" : ""}>${escapeHtml(category.name)}</option>`
  ).join("");
  dialog.innerHTML = `<form method="dialog" id="productForm">
    <div class="modal-head"><div><p>${product ? `HỒ SƠ v${product.version}` : "SẢN PHẨM R&D MỚI"}</p><h2>${product ? "Chỉnh sửa sản phẩm" : "Tạo hồ sơ sản phẩm"}</h2></div><button type="button" data-close-dialog aria-label="Đóng">×</button></div>
    <div class="field-row">
      <label><span>Tên sản phẩm</span><input name="name" value="${escapeHtml(product?.name || "")}" required></label>
      <label><span>SKU</span><input name="sku" value="${escapeHtml(product?.sku || "")}" ${product ? "readonly" : "required"}></label>
    </div>
    <div class="field-row">
      <label><span>Nhóm sản phẩm</span><select name="categoryId" required>${categoryOptions}</select></label>
      <label><span>Trạng thái</span><select name="status">
        <option value="draft" ${product?.status === "draft" ? "selected" : ""}>Bản nháp</option>
        <option value="technical_reviewed" ${product?.status === "technical_reviewed" ? "selected" : ""}>Đã duyệt kỹ thuật</option>
        <option value="approved" ${product?.status === "approved" ? "selected" : ""}>Yêu cầu phê duyệt chính thức</option>
      </select></label>
    </div>
    <label><span>Mô tả ngắn</span><textarea name="shortDescription" rows="2">${escapeHtml(product?.shortDescription || "")}</textarea></label>
    <label><span>Đối tượng khách hàng</span><input name="audience" value="${escapeHtml((product?.audience || []).join(", "))}"></label>
    <label><span>Thành phần / hoạt chất</span><textarea name="activeIngredients" rows="2">${escapeHtml(product?.activeIngredients || "")}</textarea></label>
    <div class="field-row">
      <label><span>Tuyên bố được phép · mỗi dòng</span><textarea name="approvedClaims" rows="4">${escapeHtml((product?.approvedClaims || []).join("\n"))}</textarea></label>
      <label><span>Tuyên bố cấm · mỗi dòng</span><textarea name="forbiddenClaims" rows="4">${escapeHtml((product?.forbiddenClaims || []).join("\n"))}</textarea></label>
    </div>
    <label><span>Hướng dẫn sử dụng</span><textarea name="usageInstructions" rows="3">${escapeHtml(product?.usageInstructions || "")}</textarea></label>
    <label><span>Cảnh báo · mỗi dòng</span><textarea name="warnings" rows="3">${escapeHtml((product?.warnings || []).join("\n"))}</textarea></label>
    <label><span>Hashtag</span><input name="hashtags" value="${escapeHtml((product?.hashtags || []).join(", "))}"></label>
    <div class="safe-note"><span>↗</span><p><strong>Sau khi lưu: chờ xuất folder</strong>Hồ sơ chỉ được approved sau khi xuất JSON, đưa vào thư mục chuẩn và nhập lại đúng checksum.</p></div>
    <div class="modal-actions"><button type="button" class="button button-secondary" data-close-dialog>Hủy</button><button class="button button-primary" value="default">Lưu hồ sơ</button></div>
  </form>`;
  dialog.showModal();
  $$("[data-close-dialog]", dialog).forEach((button) => button.addEventListener("click", () => dialog.close()));
  $("#productForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const category = categories.find((item) => item.id === data.get("categoryId"));
    const payload = {
      productId: product?.id,
      name: data.get("name"),
      sku: data.get("sku"),
      categoryId: data.get("categoryId"),
      category: category?.name || product?.category,
      status: data.get("status"),
      shortDescription: data.get("shortDescription"),
      audience: data.get("audience"),
      activeIngredients: data.get("activeIngredients"),
      approvedClaims: data.get("approvedClaims"),
      forbiddenClaims: data.get("forbiddenClaims"),
      usageInstructions: data.get("usageInstructions"),
      warnings: data.get("warnings"),
      hashtags: data.get("hashtags"),
    };
    try {
      if (product) await updateProduct(payload, products);
      else await createProduct(payload, products);
      await loadProducts();
      dialog.close();
      renderShell();
      toast(product ? "Đã lưu phiên bản hồ sơ mới; cần xuất và đồng bộ folder." : "Đã tạo sản phẩm R&D.");
    } catch (error) {
      toast(error.message, "error");
    }
  });
}

async function handleArchiveProduct(productId) {
  const product = getProduct(productId);
  if (!confirm(`Ngừng bán và ẩn “${product.name}” khỏi thư viện? Lịch sử chiến dịch, media và dữ liệu liên quan vẫn được giữ nguyên.`)) return;
  try {
    await archiveProduct(productId, products);
    products = products.filter((item) => item.id !== productId);
    if (selectedProductId === productId) {
      selectedProductId = products.find((item) => isProductVisible(item) && isProductPublishable(item))?.id ||
        products.find(isProductVisible)?.id ||
        null;
    }
    await loadProducts();
    renderShell();
    toast("Đã ngừng bán và ẩn sản phẩm khỏi thư viện.");
  } catch (error) {
    toast(error.message, "error");
  }
}

async function handleProductExport(product) {
  try {
    const payload = await exportProduct(product);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${product.slug || product.id}-v${product.version}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    toast("Đã xuất gói JSON. Hãy đưa file vào thư mục chuẩn rồi nhập lại để xác nhận đồng bộ.");
  } catch (error) {
    toast(error.message, "error");
  }
}

async function handleProductImport(file) {
  if (!file) return;
  try {
    const extension = file.name.split(".").pop()?.toLowerCase();
    if (extension === "csv") {
      const rows = parseCsv(await file.text());
      if (!rows.length) throw new Error("File CSV không có dòng sản phẩm hợp lệ.");
      for (const row of rows) {
        await createProduct({
          name: row.name || row.ten_san_pham || row["tên sản phẩm"],
          sku: row.sku || row.ma_san_pham || row["mã sản phẩm"],
          category: row.category || row.nhom || row["nhóm"],
          categoryId: row.categoryId || row.category || row.nhom || row["nhóm"],
          status: row.status || "draft",
          shortDescription: row.shortDescription || row.mo_ta || row["mô tả"],
          audience: row.audience || row.doi_tuong || row["đối tượng"],
          activeIngredients: row.activeIngredients || row.thanh_phan || row["thành phần"],
          approvedClaims: row.approvedClaims || row.tuyen_bo_duoc_phep || row["tuyên bố được phép"],
          forbiddenClaims: row.forbiddenClaims || row.tuyen_bo_cam || row["tuyên bố cấm"],
          usageInstructions: row.usageInstructions || row.huong_dan || row["hướng dẫn"],
          warnings: row.warnings || row.canh_bao || row["cảnh báo"],
          hashtags: row.hashtags,
        }, products);
      }
      await loadProducts();
      renderShell();
      return toast(`Đã nhập ${rows.length} sản phẩm từ CSV vào hệ thống.`);
    }
    if (extension && ["doc", "docx", "xls", "xlsx"].includes(extension)) {
      toast("Product Intake Agent đang đọc file sản phẩm...");
      const result = await parseProductFileWithAgent(file);
      return openProductImportReview(result);
    }
    const payload = JSON.parse(await file.text());
    const result = await importProductPackage(payload, products);
    await loadProducts();
    renderShell();
    toast(result.syncStatus === "synced" ? "Đã xác nhận folder đồng bộ." : "Phát hiện xung đột phiên bản; xuất bản đã bị khóa.", result.syncStatus === "synced" ? "success" : "error");
  } catch (error) {
    toast(error.message, "error");
  }
}

function openProductImportReview(result) {
  const dialog = $("#editDialog");
  const productsToImport = (result.products || []).filter((product) => !product.missingFields?.length);
  dialog.innerHTML = `<form method="dialog" id="productImportReviewForm">
    <div class="modal-head"><div><p>PRODUCT INTAKE AGENT</p><h2>Review file sản phẩm</h2></div><button type="button" data-close-dialog aria-label="Đóng">×</button></div>
    <div class="safe-note"><span>i</span><p><strong>${escapeHtml(result.parser || "Product Intake Agent")}</strong>Đã đọc ${result.summary?.total || 0} sản phẩm, ${result.summary?.ready || 0} dòng sẵn sàng nhập, ${result.summary?.needsReview || 0} dòng cần bổ sung.</p></div>
    ${result.warnings?.length ? `<div class="import-warning">${result.warnings.map((warning) => `<p>${escapeHtml(warning)}</p>`).join("")}</div>` : ""}
    <div class="import-review-list">
      ${(result.products || []).map((product, index) => `<article>
        <strong>${escapeHtml(product.name || `Sản phẩm ${index + 1}`)}</strong>
        <span>${escapeHtml(product.sku || "Thiếu SKU")} · ${escapeHtml(product.category || "Chưa phân loại")}</span>
        <small>${product.missingFields?.length ? `Cần bổ sung: ${escapeHtml(product.missingFields.join(", "))}` : "Sẵn sàng nhập draft"}</small>
      </article>`).join("") || "<p class='muted'>Agent chưa trích xuất được sản phẩm hợp lệ từ file này.</p>"}
    </div>
    <div class="modal-actions"><button type="button" class="button button-secondary" data-close-dialog>Hủy</button><button class="button button-primary" value="default" ${productsToImport.length ? "" : "disabled"}>Nhập ${productsToImport.length} sản phẩm draft</button></div>
  </form>`;
  dialog.showModal();
  $$("[data-close-dialog]", dialog).forEach((button) => button.addEventListener("click", () => dialog.close()));
  $("#productImportReviewForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      for (const product of productsToImport) {
        await createProduct(product, products);
      }
      logAgent("Product Intake Agent", "product_intake.imported", {
        message: `Đã nhập ${productsToImport.length} sản phẩm draft từ file.`,
      });
      await loadProducts();
      dialog.close();
      renderShell();
      toast(`Đã nhập ${productsToImport.length} sản phẩm draft từ file.`);
    } catch (error) {
      toast(error.message, "error");
    }
  });
}

function parseCsv(text) {
  const rows = [];
  let cell = "";
  let row = [];
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];
    if (char === '"' && quoted && next === '"') {
      cell += '"';
      index += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === "," && !quoted) {
      row.push(cell);
      cell = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && next === "\n") index += 1;
      row.push(cell);
      if (row.some((item) => item.trim())) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }
  row.push(cell);
  if (row.some((item) => item.trim())) rows.push(row);
  const headers = rows.shift()?.map((item) => item.trim()) || [];
  return rows.map((items) => Object.fromEntries(headers.map((header, index) => [header, items[index]?.trim() || ""])))
    .filter((item) => item.name || item.ten_san_pham || item["tên sản phẩm"]);
}

async function handleAssetUpload(input) {
  const file = input.files?.[0];
  const product = getProduct(input.dataset.uploadProduct);
  if (!file || !product) return;
  const assetType = file.type.startsWith("video/") ? "video" : "image";
  try {
    await uploadProductAsset(product, file, assetType);
    await loadProducts();
    renderShell();
    toast(`Đã tải ${assetType === "video" ? "video" : "ảnh"} lên Supabase Storage.`);
  } catch (error) {
    toast(error.message, "error");
  }
}

async function handleInternalLogin(event) {
  event.preventDefault();
  const data = new FormData(event.currentTarget);
  const email = data.get("email");
  const password = data.get("password");
  try {
    if (password) {
      await signInWithPassword(email, password);
      await loadProducts();
      renderShell();
      toast("Đã đăng nhập CTZ local.");
    } else {
      await signInWithEmail(email);
      toast("Đã gửi magic link. Mở email để hoàn tất đăng nhập.");
    }
  } catch (error) {
    toast(error.message, "error");
  }
}

async function handleInternalSignOut() {
  try {
    await signOutInternal();
    await loadProducts();
    renderShell();
    toast("Đã đăng xuất khỏi CTZ.");
  } catch (error) {
    toast(error.message, "error");
  }
}

async function handleSocialConnect(platform) {
  try {
    await startOAuth(platform);
  } catch (error) {
    toast(error.message, "error");
  }
}

async function handleRealPublish(button) {
  try {
    const result = await publishCampaign({
      campaignId: button.dataset.realPublish,
      socialAccountId: button.dataset.account,
      mediaAssetId: button.dataset.asset,
      visibility: button.dataset.platform === "youtube" ? "unlisted" : "public",
    });
    await loadProducts();
    renderShell();
    toast(result.duplicate ? "Bài này đã có trong hàng đợi." : "Đã gửi tác vụ đăng thật đến nền tảng.");
  } catch (error) {
    toast(error.message, "error");
  }
}

function exportAudit() {
  const blob = new Blob([JSON.stringify(state.audit, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `ctz-audit-${new Date().toISOString().slice(0, 10)}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
  toast("Đã xuất nhật ký JSON.");
}

document.addEventListener("click", (event) => {
  const nav = event.target.closest("[data-nav]");
  if (nav && !$("#view")?.contains(nav)) navigate(nav.dataset.nav);
  if (event.target.closest('[data-action="mobile-menu"]')) document.body.classList.toggle("menu-open");
  if (event.target.closest('[data-action="cycle-user"]')) {
    const users = ["Nguyễn Minh · Quản lý", "Lan Anh · Marketing", "Trần Hùng · Kỹ thuật / Pháp lý"];
    state.currentUser = users[(users.indexOf(state.currentUser) + 1) % users.length];
    persist();
    renderShell();
    toast(`Đang thao tác với vai trò ${state.currentUser}.`);
  }
});

loadProducts()
  .then(renderShell)
  .catch((error) => {
    app.innerHTML = `<div class="fatal"><h1>Không thể khởi động CTZ</h1><p>${escapeHtml(error.message)}</p></div>`;
  });

