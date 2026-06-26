import { createClient } from "@supabase/supabase-js";
import { applyCreativeToCampaign, mapAiImagesToRenderedAssets, normalizeCreativePayload } from "./ai-image.js";
import { config, isLocalSupabase, isSupabaseConfigured } from "./config.js";
import { providerLabel } from "./media-providers.js";

const LOCAL_PRODUCTS_KEY = "ctz_products_v2";
const LOCAL_BRAND_KEY = "ctz_brand_v1";
const LOCAL_SOCIAL_KEY = "ctz_social_accounts_v1";

export const dataMode = isSupabaseConfigured ? "supabase" : "local";
export const supabase = isSupabaseConfigured
  ? createClient(config.supabaseUrl, config.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true } })
  : null;

function dossierToProduct(product, dossier = {}) {
  const variant = product.product_variants?.[0] || {};
  return {
    id: product.id,
    dossierId: dossier.id || `local_${product.id}`,
    sku: variant.sku || product.sku || "",
    name: product.name,
    slug: product.slug,
    categoryId: product.category_id || product.categoryId || "",
    category: product.categories?.name || product.category || "Chưa phân loại",
    shortDescription: product.short_description ?? product.shortDescription ?? "",
    audience: dossier.audience || product.audience || [],
    activeIngredients: dossier.active_ingredients ?? product.activeIngredients ?? "",
    approvedClaims: dossier.approved_claims || product.approvedClaims || [],
    forbiddenClaims: dossier.forbidden_claims || product.forbiddenClaims || [],
    usageInstructions: dossier.usage_instructions ?? product.usageInstructions ?? "",
    warnings: dossier.warnings || product.warnings || [],
    preHarvestInterval: dossier.pre_harvest_interval ?? product.preHarvestInterval ?? "",
    hashtags: dossier.hashtags || product.hashtags || [],
    status: dossier.status || product.status || "draft",
    syncStatus: dossier.sync_status || product.syncStatus || "synced",
    version: dossier.version || product.version || 1,
    folderVersion: dossier.folder_version || product.folderVersion || dossier.version || product.version || 1,
    folderChecksum: dossier.folder_checksum || product.folderChecksum || "",
    mode: dossier.mode || product.mode || (product.published ? "existing_product" : "new_product"),
    approvedBy: dossier.approved_by || product.approvedBy || "",
    approvedAt: dossier.approved_at || product.approvedAt || "",
    archivedAt: dossier.archived_at || product.archivedAt || null,
    published: product.published ?? false,
    imageUrl: product.image_url || product.imageUrl || product.assets?.packshot || "",
    assets: product.assets || { packshot: product.image_url || product.imageUrl || "" },
    assetRecords: dossier.ctz_product_assets || product.assetRecords || [],
    theme: product.theme || { start: product.color_start || "#315c45", end: product.color_end || "#9abf70", accent: "#d8ff85" },
  };
}

async function seedLocalProducts() {
  const manifest = await fetch("/data/products/index.json").then((response) => response.json());
  const files = await Promise.all(manifest.products.map((url) => fetch(url).then((response) => response.json())));
  const products = files.map((product) => dossierToProduct({
    ...product,
    slug: product.id,
    published: product.status === "approved",
  }, {
    id: `local_${product.id}`,
    mode: product.status === "draft" ? "new_product" : "existing_product",
    status: product.status,
    sync_status: "synced",
    version: 1,
    folder_version: 1,
    audience: product.audience,
    active_ingredients: product.activeIngredients,
    approved_claims: product.approvedClaims,
    forbidden_claims: product.forbiddenClaims,
    usage_instructions: product.usageInstructions,
    warnings: product.warnings,
    pre_harvest_interval: product.preHarvestInterval,
    hashtags: product.hashtags,
    approved_by: product.approvedBy,
    approved_at: product.approvedAt,
  }));
  localStorage.setItem(LOCAL_PRODUCTS_KEY, JSON.stringify(products));
  return products;
}

export async function loadWorkspaceData() {
  if (!supabase) {
    const stored = JSON.parse(localStorage.getItem(LOCAL_PRODUCTS_KEY) || "null");
    const products = stored || await seedLocalProducts();
    return {
      products,
      categories: [...new Map(products.map((product) => [product.categoryId || product.category, {
        id: product.categoryId || product.category,
        name: product.category,
      }])).values()],
      brand: JSON.parse(localStorage.getItem(LOCAL_BRAND_KEY) || "null") || defaultBrand(),
      socialAccounts: JSON.parse(localStorage.getItem(LOCAL_SOCIAL_KEY) || "[]"),
      campaigns: null,
      jobs: null,
      audit: null,
      agentTasks: null,
      session: null,
      role: "admin",
    };
  }
  const { data: auth } = await supabase.auth.getSession();
  if (!auth.session) {
    return {
      products: [],
      categories: [],
      brand: defaultBrand(),
      socialAccounts: [],
      campaigns: [],
      jobs: [],
      audit: [],
      agentTasks: [],
      session: null,
      role: null,
    };
  }
  const [
    { data: products, error: productError },
    { data: categories },
    { data: brands },
    { data: accounts },
    { data: campaigns },
    { data: jobs },
    { data: audit },
    { data: agentTasks },
    { data: profile },
  ] = await Promise.all([
    supabase.from("products").select("*, categories(name), product_variants(*), ctz_product_dossiers(*, ctz_product_assets(*))").order("sort_order"),
    supabase.from("categories").select("id,name,slug").order("sort_order"),
    supabase.from("ctz_brand_settings").select("*").eq("active", true).order("updated_at", { ascending: false }).limit(1),
    supabase.from("ctz_social_accounts").select("id,platform,external_account_id,display_name,account_type,status,granted_scopes,missing_scopes,token_expires_at,provider_metadata,connected_at").order("platform"),
    supabase.from("ctz_campaigns").select("*").order("created_at", { ascending: false }),
    supabase.from("ctz_publishing_jobs").select("*").order("created_at", { ascending: false }),
    supabase.from("ctz_audit_log").select("*").order("created_at", { ascending: false }).limit(200),
    supabase.from("ctz_agent_tasks").select("*, ctz_agent_task_steps(*)").order("updated_at", { ascending: false }).limit(25),
    supabase.from("ctz_profiles").select("role,display_name").eq("user_id", auth.session.user.id).single(),
  ]);
  if (productError) throw productError;
  const mappedProducts = await Promise.all((products || []).map(async (product) => {
    const relation = product.ctz_product_dossiers;
    const dossier = Array.isArray(relation) ? relation[0] : relation;
    const mapped = dossierToProduct(product, dossier || {});
    mapped.assetRecords = await signAssetRecords(mapped.assetRecords);
    return mapped;
  }));
  return {
    products: mappedProducts,
    categories: categories || [],
    brand: mapBrand(brands?.[0]) || defaultBrand(),
    socialAccounts: accounts || [],
    campaigns: (campaigns || []).map(mapCampaign),
    jobs: (jobs || []).map(mapJob),
    audit: (audit || []).map(mapAudit),
    agentTasks: (agentTasks || []).map(mapAgentTask),
    session: auth.session,
    role: profile?.role || "viewer",
  };
}

function mapCampaign(row) {
  return {
    id: row.id,
    productId: row.product_id,
    dossierId: row.dossier_id,
    dossierVersion: row.dossier_version,
    generationMode: row.generation_mode,
    sourceSnapshot: row.source_snapshot,
    productName: row.source_snapshot?.name || "",
    title: row.title,
    brief: row.brief,
    goal: row.goal,
    platforms: row.platforms || [],
    ...row.content_payload,
    mediaType: row.content_payload?.mediaType || row.content_payload?.media_type || (row.content_payload?.script?.length ? "video" : "image"),
    mediaAssetIds: row.media_asset_ids || [],
    compliance: row.compliance_result,
    status: row.status,
    version: row.version,
    internalOnly: row.generation_mode === "new_product",
    approvals: {
      boss: row.marketing_approved_by && row.technical_approved_by ? {
        actor: row.technical_approved_by,
        at: row.technical_approved_at,
        version: row.version,
      } : null,
      marketing: row.marketing_approved_by ? {
        actor: row.marketing_approved_by,
        at: row.marketing_approved_at,
        version: row.version,
      } : null,
      technical: row.technical_approved_by ? {
        actor: row.technical_approved_by,
        at: row.technical_approved_at,
        version: row.version,
      } : null,
    },
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapJob(row) {
  return {
    id: row.id,
    idempotencyKey: row.idempotency_key,
    campaignId: row.campaign_id,
    campaignVersion: row.campaign_version,
    platform: row.platform,
    visibility: row.visibility,
    status: row.status,
    attempts: row.retry_count,
    externalId: row.provider_post_id,
    providerUrl: row.provider_url,
    createdAt: row.created_at,
    publishedAt: row.published_at,
  };
}

function mapAudit(row) {
  return {
    id: String(row.id),
    action: row.action,
    actor: row.actor_id || "Hệ thống",
    details: row.details || {},
    at: row.created_at,
  };
}

function mapAgentTask(row) {
  const steps = Array.isArray(row.ctz_agent_task_steps) ? row.ctz_agent_task_steps : [];
  return {
    id: row.id,
    workflow: row.workflow,
    title: row.title,
    status: row.status,
    currentStepId: row.current_step_id,
    input: row.input || {},
    output: row.output || null,
    error: row.error || null,
    steps: steps
      .slice()
      .sort((a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0))
      .map((step) => ({
        id: step.step_id,
        agent: step.agent_name,
        label: step.label,
        status: step.status,
        message: step.message || "",
        startedAt: step.started_at,
        completedAt: step.completed_at,
      })),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function saveAgentTask(task) {
  if (!supabase) return task;
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return task;
  const campaignId = task.output?.campaignId || task.input?.campaignId || null;
  const { error: taskError } = await supabase.from("ctz_agent_tasks").upsert({
    id: task.id,
    workflow: task.workflow,
    title: task.title,
    status: task.status,
    current_step_id: task.currentStepId,
    input: task.input || {},
    output: task.output || null,
    error: task.error || null,
    campaign_id: campaignId,
    created_by: userData.user.id,
    created_at: task.createdAt,
    updated_at: task.updatedAt,
  }, { onConflict: "id" });
  if (taskError) throw taskError;

  const stepRows = (task.steps || []).map((step, index) => ({
    task_id: task.id,
    step_id: step.id,
    agent_name: step.agent,
    label: step.label,
    status: step.status,
    message: step.message || "",
    sort_order: index,
    started_at: step.startedAt || null,
    completed_at: step.completedAt || null,
  }));
  if (stepRows.length) {
    const { error: stepError } = await supabase.from("ctz_agent_task_steps")
      .upsert(stepRows, { onConflict: "task_id,step_id" });
    if (stepError) throw stepError;
  }
  return task;
}

async function signAssetRecords(records = []) {
  if (!supabase || !records.length) return records;
  return Promise.all(records.map(async (record) => {
    if (!record.storage_path) return record;
    const { data } = await supabase.storage.from(record.storage_bucket || "ctz-media")
      .createSignedUrl(record.storage_path, 60 * 60);
    return { ...record, signedUrl: data?.signedUrl || "", url: data?.signedUrl || "" };
  }));
}

function defaultBrand() {
  return {
    id: "local-brand",
    name: "CTZ",
    colors: { primary: "#173f30", accent: "#c9ef74", background: "#f3f5f1" },
    toneOfVoice: "Rõ ràng, gần gũi, có căn cứ kỹ thuật; không phóng đại công dụng.",
    defaultCta: "Liên hệ đội ngũ CTZ để được tư vấn theo nhu cầu thực tế.",
    defaultHashtags: ["#CTZ", "#NongNghiep"],
    mandatoryDisclaimer: "Đọc kỹ nhãn và hướng dẫn đã được phê duyệt trước khi sử dụng.",
    version: 1,
  };
}

function mapBrand(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    colors: row.colors,
    toneOfVoice: row.tone_of_voice,
    defaultCta: row.default_cta,
    defaultHashtags: row.default_hashtags,
    mandatoryDisclaimer: row.mandatory_disclaimer,
    version: row.version,
  };
}

async function invokeFunction(name, action, body) {
  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session) throw new Error("Cần đăng nhập nội bộ để thực hiện thao tác này.");
  const response = await fetch(`${config.functionsUrl || `${config.supabaseUrl}/functions/v1`}/${name}/${action}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${sessionData.session.access_token}`,
      apikey: config.supabaseKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const payload = await response.json();
  if (!response.ok) {
    const details = Array.isArray(payload.violations)
      ? payload.violations.map((violation) => violation.message || violation.term || violation).filter(Boolean).join("; ")
      : "";
    throw new Error(details || payload.error || "Thao tác máy chủ thất bại.");
  }
  return payload;
}

function localProductPayload(input, existing = {}) {
  const now = new Date().toISOString();
  return {
    ...existing,
    id: existing.id || crypto.randomUUID(),
    dossierId: existing.dossierId || crypto.randomUUID(),
    name: input.name?.trim() || existing.name,
    slug: input.slug || existing.slug || input.name.toLocaleLowerCase("vi").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
    sku: input.sku?.trim() || existing.sku,
    categoryId: input.categoryId || existing.categoryId,
    category: input.category || existing.category || "Chưa phân loại",
    shortDescription: input.shortDescription ?? existing.shortDescription ?? "",
    audience: toList(input.audience ?? existing.audience),
    activeIngredients: input.activeIngredients ?? existing.activeIngredients ?? "",
    approvedClaims: toList(input.approvedClaims ?? existing.approvedClaims),
    forbiddenClaims: toList(input.forbiddenClaims ?? existing.forbiddenClaims),
    usageInstructions: input.usageInstructions ?? existing.usageInstructions ?? "",
    warnings: toList(input.warnings ?? existing.warnings),
    hashtags: toList(input.hashtags ?? existing.hashtags),
    mode: existing.mode || "new_product",
    status: input.status || existing.status || "draft",
    syncStatus: "pending_export",
    version: (existing.version || 0) + 1,
    folderVersion: existing.folderVersion || null,
    published: false,
    updatedAt: now,
    createdAt: existing.createdAt || now,
    theme: existing.theme || { start: "#315c45", end: "#9abf70", accent: "#d8ff85" },
  };
}

function toList(value) {
  if (Array.isArray(value)) return value.map(String).map((item) => item.trim()).filter(Boolean);
  return String(value || "").split(/\r?\n|,/).map((item) => item.trim()).filter(Boolean);
}

function safeFolderName(value, fallback = "Untitled") {
  return String(value || fallback)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || fallback;
}

async function blobToBase64(blob) {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export async function parseProductFileWithAgent(file) {
  if (!file) throw new Error("Chưa chọn file sản phẩm.");
  const response = await fetch(`${config.localMediaUrl}/products/parse`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fileName: file.name,
      mimeType: file.type,
      base64: await blobToBase64(file),
    }),
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || "Product Intake Agent chưa đọc được file.");
  return payload;
}

async function saveToLocalMediaVault({ product, campaign, rendered, fileName, mediaSetId }) {
  if (!isLocalSupabase) return { skipped: true, reason: "not-local-supabase" };
  try {
    const response = await fetch(`${config.localMediaUrl}/media`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        productId: product.id,
        productFolder: product.slug || product.name || product.id,
        campaignId: campaign.id,
        campaignFolder: campaign.title || campaign.id,
        mediaSetId,
        fileName,
        mimeType: rendered.mimeType,
        base64: await blobToBase64(rendered.blob),
      }),
    });
    const payload = await response.json();
    if (!response.ok) return { ok: false, error: payload.error || "LOCAL_MEDIA_WRITE_FAILED" };
    return payload;
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "LOCAL_MEDIA_SERVICE_UNAVAILABLE" };
  }
}

export async function createProduct(input, currentProducts) {
  if (supabase && isLocalSupabase) {
    const productId = crypto.randomUUID();
    const dossierId = crypto.randomUUID();
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) throw new Error("Cần đăng nhập admin local.");
    const slug = String(input.slug || input.name || "").toLocaleLowerCase("vi")
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d")
      .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const { error: productError } = await supabase.from("products").insert({
      id: productId,
      category_id: input.categoryId,
      slug,
      name: input.name.trim(),
      short_description: input.shortDescription || "",
      usage_summary: input.usageInstructions || "",
      safety_summary: toList(input.warnings).join(" "),
      content_status: "draft",
      published: false,
      badge: "SẢN PHẨM ĐANG PHÁT TRIỂN",
    });
    if (productError) throw productError;
    const { error: variantError } = await supabase.from("product_variants").insert({
      product_id: productId,
      sku: input.sku.trim(),
      unit_name: input.unitName || "Sản phẩm",
      unit_size: input.unitSize || "Đang xác định",
      price: 0,
      active: false,
    });
    if (variantError) throw variantError;
    const { data: dossier, error: dossierError } = await supabase.from("ctz_product_dossiers").insert({
      id: dossierId,
      product_id: productId,
      mode: "new_product",
      status: "draft",
      sync_status: "pending_export",
      audience: toList(input.audience),
      active_ingredients: input.activeIngredients || "",
      approved_claims: toList(input.approvedClaims),
      forbidden_claims: toList(input.forbiddenClaims),
      usage_instructions: input.usageInstructions || "",
      warnings: toList(input.warnings),
      hashtags: toList(input.hashtags),
      created_by: userData.user.id,
    }).select().single();
    if (dossierError) throw dossierError;
    return { product: { id: productId }, dossier };
  }
  if (supabase) return invokeFunction("ctz-products", "create", input);
  const product = localProductPayload(input);
  const products = [product, ...currentProducts];
  localStorage.setItem(LOCAL_PRODUCTS_KEY, JSON.stringify(products));
  return { product, dossier: product };
}

export async function updateProduct(input, currentProducts) {
  if (supabase && isLocalSupabase) {
    const existing = currentProducts.find((product) => product.id === input.productId);
    const nextVersion = (existing?.version || 1) + 1;
    const { error: productError } = await supabase.from("products").update({
      name: input.name,
      short_description: input.shortDescription || "",
      usage_summary: input.usageInstructions || "",
      safety_summary: toList(input.warnings).join(" "),
      content_status: input.status === "draft" ? "draft" : "review",
    }).eq("id", input.productId);
    if (productError) throw productError;
    const { data: dossier, error } = await supabase.from("ctz_product_dossiers").update({
      version: nextVersion,
      sync_status: "pending_export",
      status: input.status === "approved" ? "technical_reviewed" : input.status,
      audience: toList(input.audience),
      active_ingredients: input.activeIngredients || "",
      approved_claims: toList(input.approvedClaims),
      forbidden_claims: toList(input.forbiddenClaims),
      usage_instructions: input.usageInstructions || "",
      warnings: toList(input.warnings),
      hashtags: toList(input.hashtags),
    }).eq("product_id", input.productId).select().single();
    if (error) throw error;
    return { dossier };
  }
  if (supabase) return invokeFunction("ctz-products", "update", input);
  const existing = currentProducts.find((product) => product.id === input.productId);
  const product = localProductPayload(input, existing);
  const products = currentProducts.map((item) => item.id === product.id ? product : item);
  localStorage.setItem(LOCAL_PRODUCTS_KEY, JSON.stringify(products));
  return { product, dossier: product };
}

export async function archiveProduct(productId, currentProducts) {
  if (supabase && isLocalSupabase) {
    const { error } = await supabase.rpc("ctz_archive_product", { p_product_id: productId });
    if (error) throw error;
    return { archived: true };
  }
  if (supabase) return invokeFunction("ctz-products", "archive", { productId });
  const products = currentProducts.map((product) => product.id === productId
    ? { ...product, status: "archived", archivedAt: new Date().toISOString(), published: false }
    : product
  );
  localStorage.setItem(LOCAL_PRODUCTS_KEY, JSON.stringify(products));
  return { archived: true, products };
}

async function checksum(payload) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(payload)));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function exportProduct(product) {
  if (supabase && !isLocalSupabase) return invokeFunction("ctz-products", "export", { productId: product.id });
  const payload = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    product: {
      id: product.id, slug: product.slug, name: product.name, categoryId: product.categoryId,
      shortDescription: product.shortDescription, published: product.published, variants: [{ sku: product.sku }],
    },
    dossier: {
      id: product.dossierId, productId: product.id, mode: product.mode, status: product.status,
      version: product.version, audience: product.audience, activeIngredients: product.activeIngredients,
      approvedClaims: product.approvedClaims, forbiddenClaims: product.forbiddenClaims,
      usageInstructions: product.usageInstructions, warnings: product.warnings,
      preHarvestInterval: product.preHarvestInterval, hashtags: product.hashtags,
      approvedBy: product.approvedBy, approvedAt: product.approvedAt,
    },
    assets: [],
  };
  return { ...payload, checksum: await checksum(payload) };
}

export async function importProductPackage(payload, currentProducts) {
  if (supabase && isLocalSupabase) {
    const packageWithoutChecksum = { ...payload };
    delete packageWithoutChecksum.checksum;
    if (await checksum(packageWithoutChecksum) !== payload.checksum) throw new Error("Checksum gói sản phẩm không hợp lệ.");
    const current = currentProducts.find((item) => item.id === payload.product.id);
    if (!current) throw new Error("Sản phẩm trong gói chưa tồn tại.");
    const syncStatus = current.version === payload.dossier.version ? "synced" : "conflict";
    const approved = syncStatus === "synced" && payload.dossier.status === "approved";
    const { data: userData } = await supabase.auth.getUser();
    const { error } = await supabase.from("ctz_product_dossiers").update({
      folder_version: payload.dossier.version,
      folder_checksum: payload.checksum,
      sync_status: syncStatus,
      status: approved ? "approved" : current.status,
      approved_by: approved ? userData.user?.id : current.approvedBy || null,
      approved_at: approved ? new Date().toISOString() : current.approvedAt || null,
    }).eq("product_id", payload.product.id);
    if (error) throw error;
    if (approved) await supabase.from("products").update({ content_status: "approved" }).eq("id", payload.product.id);
    return { syncStatus };
  }
  if (supabase) return invokeFunction("ctz-products", "import", payload);
  const packageWithoutChecksum = { ...payload };
  delete packageWithoutChecksum.checksum;
  if (await checksum(packageWithoutChecksum) !== payload.checksum) throw new Error("Checksum gói sản phẩm không hợp lệ.");
  const product = currentProducts.find((item) => item.id === payload.product.id);
  if (!product) throw new Error("Sản phẩm trong gói chưa tồn tại trên CTZ.");
  const synced = product.version === payload.dossier.version;
  const updated = {
    ...product,
    folderVersion: payload.dossier.version,
    folderChecksum: payload.checksum,
    syncStatus: synced ? "synced" : "conflict",
    status: synced && payload.dossier.status === "approved" ? "approved" : product.status,
    approvedAt: synced && payload.dossier.status === "approved" ? new Date().toISOString() : product.approvedAt,
  };
  const products = currentProducts.map((item) => item.id === updated.id ? updated : item);
  localStorage.setItem(LOCAL_PRODUCTS_KEY, JSON.stringify(products));
  return { product: updated, syncStatus: updated.syncStatus };
}

export async function saveBrand(brand) {
  if (!supabase) {
    const next = { ...brand, version: (brand.version || 0) + 1 };
    localStorage.setItem(LOCAL_BRAND_KEY, JSON.stringify(next));
    return next;
  }
  const payload = {
    name: brand.name,
    colors: brand.colors,
    tone_of_voice: brand.toneOfVoice,
    default_cta: brand.defaultCta,
    default_hashtags: toList(brand.defaultHashtags),
    mandatory_disclaimer: brand.mandatoryDisclaimer,
    version: brand.version + 1,
  };
  const { data, error } = await supabase.from("ctz_brand_settings").upsert(payload, { onConflict: "name" }).select().single();
  if (error) throw error;
  return mapBrand(data);
}

export async function saveCampaign(campaign) {
  if (!supabase) return campaign;
  const payload = {
    id: campaign.id,
    product_id: campaign.productId,
    dossier_id: campaign.dossierId,
    dossier_version: campaign.dossierVersion,
    generation_mode: campaign.generationMode,
    source_snapshot: campaign.sourceSnapshot,
    title: campaign.title,
    brief: campaign.brief,
    goal: campaign.goal,
    platforms: campaign.platforms,
    content_payload: {
      caption: campaign.caption,
      hashtags: campaign.hashtags,
      script: campaign.script,
      mediaType: campaign.mediaType,
      variants: campaign.variants,
      aiCreative: campaign.aiCreative || null,
      mediaPlan: campaign.mediaPlan || null,
    },
    compliance_result: campaign.compliance,
    status: campaign.status,
    version: campaign.version,
    media_asset_ids: campaign.mediaAssetIds || [],
  };
  const { error } = await supabase.from("ctz_campaigns").insert(payload);
  if (error) throw error;
  return campaign;
}

export async function saveCampaignWorkflow(campaign, stage = "edit") {
  if (!supabase) return campaign;
  const payload = {
    title: campaign.title,
    content_payload: {
      caption: campaign.caption,
      hashtags: campaign.hashtags,
      script: campaign.script,
      mediaType: campaign.mediaType,
      variants: campaign.variants,
      aiCreative: campaign.aiCreative || null,
      mediaPlan: campaign.mediaPlan || null,
    },
    compliance_result: campaign.compliance,
    status: campaign.status,
    version: campaign.version,
    media_asset_ids: campaign.mediaAssetIds || [],
  };
  const { data: userData } = await supabase.auth.getUser();
  if (stage === "marketing") {
    payload.marketing_approved_by = userData.user?.id;
    payload.marketing_approved_at = new Date().toISOString();
  }
  if (stage === "technical") {
    payload.technical_approved_by = userData.user?.id;
    payload.technical_approved_at = new Date().toISOString();
  }
  if (stage === "boss") {
    payload.marketing_approved_by = userData.user?.id;
    payload.marketing_approved_at = new Date().toISOString();
    payload.technical_approved_by = userData.user?.id;
    payload.technical_approved_at = new Date().toISOString();
  }
  if (stage === "edit") {
    payload.marketing_approved_by = null;
    payload.marketing_approved_at = null;
    payload.technical_approved_by = null;
    payload.technical_approved_at = null;
  }
  const { error } = await supabase.from("ctz_campaigns").update(payload).eq("id", campaign.id);
  if (error) throw error;
  return campaign;
}

export async function deleteCampaign(campaignId, currentCampaigns = []) {
  const campaign = currentCampaigns.find((item) => item.id === campaignId);
  if (campaign?.status === "published") throw new Error("Không thể xóa dự án đã đăng.");
  if (supabase) {
    const { error } = await supabase.from("ctz_campaigns")
      .delete()
      .eq("id", campaignId)
      .neq("status", "published");
    if (error) throw error;
  }
  return { deleted: true };
}

export async function uploadProductAsset(product, file, assetType) {
  if (!supabase) throw new Error("Upload media cần Supabase local đang chạy.");
  const extension = file.name.split(".").pop()?.toLowerCase() || "bin";
  const path = `${product.id}/${crypto.randomUUID()}.${extension}`;
  const { error: uploadError } = await supabase.storage.from("ctz-media").upload(path, file, {
    contentType: file.type,
    upsert: false,
  });
  if (uploadError) throw uploadError;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const checksumSha256 = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const { data, error } = await supabase.from("ctz_product_assets").insert({
    dossier_id: product.dossierId,
    asset_type: assetType,
    storage_path: path,
    mime_type: file.type,
    byte_size: file.size,
    checksum_sha256: checksumSha256,
    metadata: { originalName: file.name },
  }).select().single();
  if (error) {
    await supabase.storage.from("ctz-media").remove([path]);
    throw error;
  }
  return data;
}

export async function uploadGeneratedMedia({ product, campaign, renderedAssets, mediaSetId = crypto.randomUUID() }) {
  if (!supabase) throw new Error("Tạo media local cần Supabase Docker đang chạy.");
  const records = [];
  for (const rendered of renderedAssets) {
    const extension = rendered.fileName.split(".").pop()?.toLowerCase() || "bin";
    const rootFolder = product.mode === "new_product" ? "Coming Soon" : "Products";
    const productFolder = safeFolderName(product.slug || product.name || product.id, product.id);
    const campaignFolder = safeFolderName(campaign.title || campaign.id, campaign.id);
    const fileBase = safeFolderName(rendered.fileName.replace(/\.[^.]+$/, ""), "media");
    const folder = `${rootFolder}/${productFolder}/${campaignFolder}`;
    const finalFileName = `${fileBase}-${crypto.randomUUID()}.${extension}`;
    const path = `${folder}/${finalFileName}`;
    const localVault = await saveToLocalMediaVault({
      product,
      campaign,
      rendered,
      fileName: finalFileName,
      mediaSetId,
    });
    const { error: uploadError } = await supabase.storage.from("ctz-media").upload(path, rendered.blob, {
      contentType: rendered.mimeType,
      upsert: false,
    });
    if (uploadError) throw uploadError;
    const bytes = new Uint8Array(await rendered.blob.arrayBuffer());
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const checksumSha256 = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    const { data, error } = await supabase.from("ctz_product_assets").insert({
      dossier_id: product.dossierId,
      product_id: product.id,
      campaign_id: campaign.id,
      asset_type: rendered.assetType,
      media_type: rendered.mediaType,
      platform: rendered.platform,
      media_set_id: mediaSetId,
      status: "ready",
      storage_path: path,
      mime_type: rendered.mimeType,
      byte_size: rendered.blob.size,
      checksum_sha256: checksumSha256,
      metadata: {
        originalName: rendered.fileName,
        folder,
        slideIndex: rendered.slideIndex ?? null,
        totalSlides: rendered.totalSlides ?? null,
        durationSeconds: rendered.durationSeconds ?? null,
        localVault,
        provider: rendered.aiProvider || rendered.provider || null,
        providerLabel: providerLabel(rendered.aiProvider || rendered.provider),
        model: rendered.aiModel || rendered.model || null,
        revisionOfAssetId: rendered.revisionOfAssetId || null,
        revisionPrompt: rendered.revisionPrompt || null,
        previousPrompt: rendered.previousPrompt || null,
      },
      render_config: {
        renderer: rendered.aiProvider ? "ai-creative" : "external-media",
        aiProvider: rendered.aiProvider || null,
        aiModel: rendered.aiModel || null,
        prompt: rendered.aiPrompt || null,
        revisionPrompt: rendered.revisionPrompt || null,
        previousPrompt: rendered.previousPrompt || null,
        revisionOfAssetId: rendered.revisionOfAssetId || null,
        creativeSchemaVersion: rendered.creativeSchemaVersion || null,
        revisedPrompt: rendered.revisedPrompt || null,
        folder,
        localVault,
        generatedAt: new Date().toISOString(),
      },
    }).select().single();
    if (error) {
      await supabase.storage.from("ctz-media").remove([path]);
      throw error;
    }
    const { data: signed } = await supabase.storage.from(data.storage_bucket || "ctz-media").createSignedUrl(data.storage_path, 60 * 60);
    records.push({ ...data, signedUrl: signed?.signedUrl || "", url: signed?.signedUrl || "" });
  }
  const mediaAssetIds = [...new Set([...(campaign.mediaAssetIds || []), ...records.map((record) => record.id)])];
  await supabase.from("ctz_campaigns").update({ media_asset_ids: mediaAssetIds }).eq("id", campaign.id);
  return records;
}

export async function generateAiImageRevisionAssets({
  product,
  campaign,
  brand,
  sourceAsset,
  revisionPrompt,
  platform = "tiktok",
}) {
  const previousPrompt = sourceAsset?.render_config?.prompt || sourceAsset?.metadata?.previousPrompt || campaign.aiCreative?.imagePrompt || "";
  const mergedPrompt = [
    "Revise the previous CTZ AI marketing image direction using the Boss edit request.",
    `Previous prompt:\n${previousPrompt || "No previous prompt was saved; rebuild from campaign context."}`,
    `Boss edit request in Vietnamese:\n${revisionPrompt}`,
    "Keep the product facts, approved claims, warning boundaries, CTZ brand concept, and platform safety rules unchanged.",
    "Generate a fresh complete image; do not create a reusable template.",
  ].join("\n\n");
  const payload = await invokeFunction("ctz-ai", "image", {
    prompt: mergedPrompt,
    mediaType: "image",
    imageCount: 1,
    platform,
    product: {
      id: product.id,
      name: product.name,
      category: product.category,
      mode: product.mode,
      approvedClaims: product.approvedClaims || [],
      forbiddenClaims: product.forbiddenClaims || [],
      warnings: product.warnings || [],
      usageInstructions: product.usageInstructions || "",
      hashtags: product.hashtags || [],
    },
    campaign: {
      id: campaign.id,
      title: campaign.title,
      brief: campaign.brief,
      caption: campaign.caption,
      hashtags: campaign.hashtags || [],
      productName: campaign.productName,
    },
    brand: {
      name: brand?.name,
      toneOfVoice: brand?.toneOfVoice,
      defaultCta: brand?.defaultCta,
      defaultHashtags: brand?.defaultHashtags || [],
      mandatoryDisclaimer: brand?.mandatoryDisclaimer,
    },
  });
  return mapAiImagesToRenderedAssets({
    images: payload.images || [],
    mediaType: "image",
    platform,
  }).map((asset) => ({
    ...asset,
    revisionOfAssetId: sourceAsset?.id || null,
    previousPrompt,
    revisionPrompt,
    aiPrompt: mergedPrompt,
  }));
}

export async function generateAiImageAssets({ product, campaign, brand, mediaPlan, platform = "tiktok", prompt = "" }) {
  const payload = await invokeFunction("ctz-ai", "image", {
    prompt,
    mediaType: mediaPlan.mediaType,
    imageCount: mediaPlan.imageCount,
    platform,
    product: {
      id: product.id,
      name: product.name,
      category: product.category,
      mode: product.mode,
      approvedClaims: product.approvedClaims || [],
      warnings: product.warnings || [],
      usageInstructions: product.usageInstructions || "",
      hashtags: product.hashtags || [],
    },
    campaign: {
      id: campaign.id,
      title: campaign.title,
      brief: campaign.brief,
      caption: campaign.caption,
      hashtags: campaign.hashtags || [],
      productName: campaign.productName,
    },
    brand: {
      name: brand?.name,
      toneOfVoice: brand?.toneOfVoice,
      mandatoryDisclaimer: brand?.mandatoryDisclaimer,
    },
  });
  return mapAiImagesToRenderedAssets({
    images: payload.images || [],
    mediaType: mediaPlan.mediaType,
    platform,
  });
}

export async function generateAiCreativeAssets({ product, campaign, brand, mediaPlan, platform = "tiktok", prompt = "" }) {
  const payload = await invokeFunction("ctz-ai", "creative", {
    prompt,
    mediaType: mediaPlan.mediaType,
    imageCount: mediaPlan.imageCount,
    platform,
    platforms: campaign.platforms || [platform],
    product: {
      id: product.id,
      name: product.name,
      category: product.category,
      mode: product.mode,
      approvedClaims: product.approvedClaims || [],
      forbiddenClaims: product.forbiddenClaims || [],
      warnings: product.warnings || [],
      usageInstructions: product.usageInstructions || "",
      hashtags: product.hashtags || [],
    },
    campaign: {
      id: campaign.id,
      title: campaign.title,
      brief: campaign.brief,
      goal: campaign.goal,
      caption: campaign.caption,
      hashtags: campaign.hashtags || [],
      productName: campaign.productName,
    },
    brand: {
      name: brand?.name,
      toneOfVoice: brand?.toneOfVoice,
      defaultCta: brand?.defaultCta,
      defaultHashtags: brand?.defaultHashtags || [],
      mandatoryDisclaimer: brand?.mandatoryDisclaimer,
    },
  });
  const creative = normalizeCreativePayload(payload.creative || payload, campaign.platforms || [platform]);
  return {
    campaign: applyCreativeToCampaign(campaign, creative),
    creative,
    renderedAssets: mapAiImagesToRenderedAssets({
      images: payload.images || [],
      mediaType: mediaPlan.mediaType,
      platform,
    }),
  };
}

export async function startOAuth(platform) {
  if (!supabase) throw new Error("Cần cấu hình Supabase local và developer app key trước khi kết nối thật.");
  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session) throw new Error("Cần đăng nhập nội bộ trước khi kết nối mạng xã hội.");
  const endpoint = `${config.functionsUrl || `${config.supabaseUrl}/functions/v1`}/ctz-oauth/${platform}/start?redirect_to=${encodeURIComponent(config.appUrl)}`;
  const response = await fetch(endpoint, {
    headers: { Authorization: `Bearer ${sessionData.session.access_token}`, apikey: config.supabaseKey },
  });
  const payload = await response.json();
  if (!response.ok) {
    const detail = payload.detail ? `: ${payload.detail}` : "";
    throw new Error(`${payload.error || "Không thể bắt đầu OAuth"}${detail}`);
  }
  window.location.assign(payload.authorizeUrl);
}

export async function disconnectSocial(platform, socialAccountId) {
  return invokeFunction("ctz-oauth", `${platform}/disconnect`, { socialAccountId });
}

export async function publishCampaign({ campaignId, socialAccountId, mediaAssetId, visibility = "public" }) {
  return invokeFunction("ctz-publish", "", {
    action: "create",
    campaignId,
    socialAccountId,
    mediaAssetId,
    visibility,
  });
}

export async function retryPublication(jobId) {
  return invokeFunction("ctz-publish", "", { action: "retry", jobId });
}

export async function signInWithEmail(email) {
  if (!supabase) throw new Error("Cần cấu hình Supabase trước.");
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: config.appUrl },
  });
  if (error) throw error;
  return true;
}

export async function signInWithPassword(email, password) {
  if (!supabase) throw new Error("Cần cấu hình Supabase trước.");
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return true;
}

export async function signOutInternal() {
  if (!supabase) return;
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}
