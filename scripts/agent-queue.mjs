import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import {
  analyzeMediaPrompt,
  buildComboProduct,
  checkCompliance,
  generateCampaign,
} from "../src/domain.js";
import {
  buildCampaignComplianceText,
  CTZ_PRODUCT_COPY_GUIDANCE,
} from "../src/product-copy.js";
import {
  PROVIDER_RUNTIMES,
  providerSupportsRuntime,
} from "../src/media-providers.js";
import {
  CONTENT_STUDIO_WORKFLOW,
  createAgentTask,
  failAgentTask,
  startAgentTask,
  updateAgentStep,
  waitForBoss,
} from "../src/agent-runtime.js";
import {
  buildCtzGeminiPrompt,
  geminiProviderAvailable,
  generateGeminiCreative,
  generateGeminiImage,
  generateGeminiVideo,
} from "./gemini-provider.mjs";
import { applyCreativeToCampaign } from "../src/ai-image.js";

const appRoot = fileURLToPath(new URL("../", import.meta.url));
const workspaceRoot = fileURLToPath(new URL("../../", import.meta.url));
const localVaultRoot = path.resolve(appRoot, "storage/ctz-media-private");
const DEFAULT_CREATIVE_PROVIDER = "gemini";

let cachedEnv = null;
let cachedClient = null;

function parseEnvFile(filePath) {
  if (!existsSync(filePath)) return {};
  return Object.fromEntries(
    readFileSync(filePath, "utf8")
      .split(/\r?\n/)
      .map((line) => line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/))
      .filter(Boolean)
      .map((match) => [match[1], match[2].replace(/^"|"$/g, "")]),
  );
}

export function loadServerEnv() {
  if (cachedEnv) return cachedEnv;
  cachedEnv = {
    ...parseEnvFile(`${workspaceRoot}.env.local.server`),
    ...parseEnvFile(`${appRoot}.env.local.server`),
    ...process.env,
  };
  return cachedEnv;
}

export function getSupabaseServiceClient() {
  if (cachedClient) return cachedClient;
  const env = loadServerEnv();
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY_MISSING");
  }
  cachedClient = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return cachedClient;
}

function mapTask(row) {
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
    createdBy: row.created_by,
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

async function readTask(client, taskId) {
  const { data, error } = await client
    .from("ctz_agent_tasks")
    .select("*, ctz_agent_task_steps(*)")
    .eq("id", taskId)
    .single();
  if (error) throw error;
  return mapTask(data);
}

async function persistTask(client, task, createdBy = null) {
  const campaignId = task.output?.campaignId || task.input?.campaignId || null;
  const taskOwner = createdBy || task.createdBy || null;
  const taskPayload = {
    id: task.id,
    workflow: task.workflow,
    title: task.title,
    status: task.status,
    current_step_id: task.currentStepId,
    input: task.input || {},
    output: task.output || null,
    error: task.error || null,
    campaign_id: campaignId,
    created_at: task.createdAt,
    updated_at: task.updatedAt,
  };
  if (taskOwner) taskPayload.created_by = taskOwner;

  const { error: taskError } = await client
    .from("ctz_agent_tasks")
    .upsert(taskPayload, { onConflict: "id" });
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
    const { error: stepError } = await client
      .from("ctz_agent_task_steps")
      .upsert(stepRows, { onConflict: "task_id,step_id" });
    if (stepError) throw stepError;
  }
  return readTask(client, task.id);
}

async function userFromBearer(client, authorization = "") {
  const token = authorization.replace(/^Bearer\s+/i, "").trim();
  if (!token) throw new Error("AUTH_TOKEN_REQUIRED");
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) throw new Error("AUTH_TOKEN_INVALID");
  return data.user;
}

export async function enqueueContentStudioTask({ authorization = "", input = {} } = {}) {
  const client = getSupabaseServiceClient();
  const user = await userFromBearer(client, authorization);
  const task = createAgentTask({
    workflow: "content_studio.generate",
    title: `Content Studio - ${input.productName || input.productId || "Draft"}`,
    input,
    steps: CONTENT_STUDIO_WORKFLOW,
  });
  return persistTask(client, task, user.id);
}

function mapProduct({ product, dossier, variant }) {
  return {
    id: product.id,
    slug: product.slug,
    name: product.name,
    sku: variant?.sku || product.slug,
    shortDescription: product.short_description || "",
    usageSummary: product.usage_summary || "",
    safetySummary: product.safety_summary || "",
    imageUrl: product.image_url || "",
    dossierId: dossier.id,
    mode: dossier.mode,
    status: dossier.status,
    syncStatus: dossier.sync_status,
    version: dossier.version,
    audience: dossier.audience || [],
    activeIngredients: dossier.active_ingredients || "",
    approvedClaims: dossier.approved_claims || [],
    forbiddenClaims: dossier.forbidden_claims || [],
    usageInstructions: dossier.usage_instructions || product.usage_summary || "",
    warnings: dossier.warnings || [],
    preHarvestInterval: dossier.pre_harvest_interval || "",
    hashtags: dossier.hashtags || [],
    approvedBy: dossier.approved_by,
    approvedAt: dossier.approved_at,
  };
}

function mapBrand(row) {
  if (!row) {
    return {
      name: "CTZ",
      defaultCta: "Lien he doi ngu CTZ de duoc tu van theo nhu cau thuc te.",
      defaultHashtags: ["#CTZ", "#NongNghiep"],
    };
  }
  return {
    id: row.id,
    name: row.name,
    colors: row.colors,
    toneOfVoice: row.tone_of_voice,
    defaultCta: row.default_cta,
    defaultHashtags: row.default_hashtags || [],
    mandatoryDisclaimer: row.mandatory_disclaimer,
    version: row.version,
  };
}

export function campaignToRow(campaign, createdBy) {
  return {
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
    created_by: createdBy,
  };
}

async function loadProductContext(client, productId) {
  const [{ data: product, error: productError }, { data: dossier, error: dossierError }] = await Promise.all([
    client.from("products").select("*").eq("id", productId).single(),
    client.from("ctz_product_dossiers").select("*").eq("product_id", productId).single(),
  ]);
  if (productError) throw productError;
  if (dossierError) throw dossierError;

  const { data: variants } = await client
    .from("product_variants")
    .select("*")
    .eq("product_id", productId)
    .order("created_at", { ascending: true })
    .limit(1);
  return mapProduct({ product, dossier, variant: variants?.[0] });
}

async function loadContext(client, input) {
  const productIds = [...new Set(Array.isArray(input.productIds) && input.productIds.length ? input.productIds : [input.productId])].filter(Boolean);
  if (!productIds.length) throw new Error("PRODUCT_REQUIRED");

  const [loadedProducts, { data: brands }] = await Promise.all([
    Promise.all(productIds.map((productId) => loadProductContext(client, productId))),
    client.from("ctz_brand_settings").select("*").eq("active", true).order("updated_at", { ascending: false }).limit(1),
  ]);
  const product = loadedProducts[0];
  const comboProduct = loadedProducts.length > 1 ? buildComboProduct(product, loadedProducts) : product;

  return {
    product,
    comboProduct,
    comboProducts: loadedProducts.length > 1 ? loadedProducts : [],
    brand: mapBrand(brands?.[0]),
  };
}

async function saveCampaign(client, campaign, createdBy) {
  const { error } = await client
    .from("ctz_campaigns")
    .upsert(campaignToRow(campaign, createdBy), { onConflict: "id" });
  if (error) throw error;
}

function safeSegment(value, fallback = "media") {
  return String(value || fallback)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 90) || fallback;
}

function extensionForMime(mimeType = "") {
  if (mimeType.includes("webp")) return "webp";
  if (mimeType.includes("jpeg") || mimeType.includes("jpg")) return "jpg";
  if (mimeType.includes("mp4")) return "mp4";
  return "png";
}

async function saveMediaBytesToVault({ product, campaign, bytes, fileName, mediaSetId }) {
  const relativePath = path.join(
    safeSegment(product.slug || product.name || product.id, product.id),
    safeSegment(campaign.title || campaign.id, campaign.id),
    safeSegment(mediaSetId, "set"),
    safeSegment(fileName, "media.bin"),
  );
  const fullPath = path.resolve(localVaultRoot, relativePath);
  if (!fullPath.startsWith(localVaultRoot)) throw new Error("INVALID_LOCAL_MEDIA_PATH");
  await mkdir(path.dirname(fullPath), { recursive: true });
  await writeFile(fullPath, bytes, { flag: "wx" });
  return {
    storage: "local-private-vault",
    relativePath: relativePath.replaceAll(path.sep, "/"),
    absolutePath: fullPath,
    byteSize: bytes.length,
  };
}

export async function saveGeneratedMediaServerSide({ client, product, campaign, mediaItems, createdBy }) {
  const mediaSetId = randomUUID();
  const records = [];
  for (const [index, item] of mediaItems.entries()) {
    const extension = extensionForMime(item.mimeType);
    const mediaType = item.mediaType || (item.mimeType.includes("video") ? "video" : "image");
    const fileName = item.fileName || `gemini-${mediaType}-${String(index + 1).padStart(2, "0")}.${extension}`;
    const bytes = Buffer.isBuffer(item.bytes)
      ? item.bytes
      : Buffer.from(item.b64Json || "", "base64");
    if (!bytes.length) throw new Error("GENERATED_MEDIA_EMPTY");

    const rootFolder = product.mode === "new_product" ? "Coming Soon" : "Products";
    const productFolder = safeSegment(product.slug || product.name || product.id, product.id);
    const campaignFolder = safeSegment(campaign.title || campaign.id, campaign.id);
    const finalFileName = `${safeSegment(fileName.replace(/\.[^.]+$/, ""), "media")}-${randomUUID()}.${extension}`;
    const storagePath = `${rootFolder}/${productFolder}/${campaignFolder}/${finalFileName}`;
    const localVault = await saveMediaBytesToVault({
      product,
      campaign,
      bytes,
      fileName: finalFileName,
      mediaSetId,
    });

    const { error: uploadError } = await client.storage.from("ctz-media").upload(storagePath, bytes, {
      contentType: item.mimeType,
      upsert: false,
    });
    if (uploadError) throw uploadError;

    const checksumSha256 = createHash("sha256").update(bytes).digest("hex");
    const { data, error } = await client.from("ctz_product_assets").insert({
      dossier_id: product.dossierId,
      product_id: product.id,
      campaign_id: campaign.id,
      asset_type: mediaType,
      media_type: mediaType,
      platform: item.platform || campaign.platforms?.[0] || "tiktok",
      media_set_id: mediaSetId,
      status: "ready",
      storage_path: storagePath,
      mime_type: item.mimeType,
      byte_size: bytes.length,
      checksum_sha256: checksumSha256,
      metadata: {
        originalName: fileName,
        slideIndex: item.slideIndex ?? null,
        totalSlides: item.totalSlides ?? null,
        durationSeconds: item.durationSeconds ?? null,
        localVault,
        provider: item.provider,
        providerLabel: item.providerLabel,
        model: item.model,
      },
      render_config: {
        renderer: "ai-creative",
        aiProvider: item.provider,
        aiModel: item.model,
        prompt: item.prompt,
        revisedPrompt: item.revisedPrompt || null,
        folder: `${rootFolder}/${productFolder}/${campaignFolder}`,
        localVault,
        generatedAt: new Date().toISOString(),
      },
      created_by: createdBy,
    }).select().single();
    if (error) {
      await client.storage.from("ctz-media").remove([storagePath]);
      throw error;
    }
    records.push(data);
  }

  campaign.mediaAssetIds = [...new Set([...(campaign.mediaAssetIds || []), ...records.map((record) => record.id)])];
  await client.from("ctz_campaigns")
    .update({ media_asset_ids: campaign.mediaAssetIds })
    .eq("id", campaign.id);
  return records;
}

export async function generateCreative({
  providerId = DEFAULT_CREATIVE_PROVIDER,
  bossPrompt = "",
  product,
  campaign,
  brandDefaults,
  mediaPlan,
  platforms = ["tiktok"],
  env,
} = {}) {
  if (providerId !== "gemini") {
    throw new Error(`${String(providerId || "").toUpperCase()}_CREATIVE_PROVIDER_NOT_CONNECTED_TO_BACKEND_WORKER`);
  }
  if (!geminiProviderAvailable(env)) throw new Error("GEMINI_API_KEY_MISSING");
  return generateGeminiCreative({
    product,
    campaign,
    brand: brandDefaults,
    mediaPlan,
    bossPrompt,
    platforms,
    env,
  });
}

export async function generateMedia({ product, campaign, mediaPlan, brandDefaults, bossPrompt, env, providerId }) {
  if (providerId && !providerSupportsRuntime(providerId, PROVIDER_RUNTIMES.BACKEND_WORKER, mediaPlan.mediaType)) {
    throw new Error(`${providerId.toUpperCase()}_${mediaPlan.mediaType.toUpperCase()}_PROVIDER_NOT_CONNECTED_TO_BACKEND_WORKER`);
  }
  if (!geminiProviderAvailable(env)) throw new Error("GEMINI_API_KEY_MISSING");
  if (mediaPlan.mediaType === "video") {
    const prompt = buildCtzGeminiPrompt({ product, campaign, mediaPlan, brand: brandDefaults, bossPrompt });
    const video = await generateGeminiVideo({ prompt, env });
    return [{
      ...video,
      mediaType: "video",
      platform: campaign.platforms?.[0] || "tiktok",
      prompt,
      durationSeconds: mediaPlan.durationSeconds,
      providerLabel: "Gemini / Veo",
      fileName: "gemini-veo-video.mp4",
    }];
  }

  const total = mediaPlan.imageCount || 1;
  const images = [];
  for (let index = 0; index < total; index += 1) {
    const prompt = buildCtzGeminiPrompt({ product, campaign, mediaPlan, brand: brandDefaults, bossPrompt, assetIndex: index });
    const image = await generateGeminiImage({ prompt, env });
    images.push({
      ...image,
      mediaType: "image",
      platform: campaign.platforms?.[0] || "tiktok",
      prompt,
      slideIndex: index,
      totalSlides: total,
      providerLabel: "Gemini / Nano Banana",
      fileName: `gemini-image-${String(index + 1).padStart(2, "0")}.${extensionForMime(image.mimeType)}`,
    });
  }
  return images;
}

export const generateMediaForCampaign = generateMedia;

export async function runAgentTaskById(taskId) {
  const client = getSupabaseServiceClient();
  let task = await readTask(client, taskId);
  if (!["queued", "running"].includes(task.status)) return { task };

  const { data: taskOwner, error: ownerError } = await client
    .from("ctz_agent_tasks")
    .select("created_by")
    .eq("id", task.id)
    .single();
  if (ownerError) throw ownerError;

  try {
    const env = loadServerEnv();
    task = await persistTask(client, startAgentTask(task));
    task = await persistTask(client, updateAgentStep(task, "command", {
      status: "running",
      message: "Dang phan tich lenh Boss.",
    }));
    const platforms = Array.isArray(task.input.platforms) && task.input.platforms.length
      ? task.input.platforms
      : ["tiktok"];
    const mediaPlan = analyzeMediaPrompt({
      prompt: task.input.prompt || "",
      requestedMedia: task.input.requestedMedia || "image",
      fallbackDurationSeconds: task.input.durationSeconds || 30,
    });
    task = await persistTask(client, updateAgentStep(task, "command", {
      status: "completed",
      message: `Da tao ${mediaPlan.mediaType} plan.`,
    }));

    task = await persistTask(client, updateAgentStep(task, "product", {
      status: "running",
      message: "Dang doc ho so san pham.",
    }));
    const { product, comboProduct, comboProducts, brand } = await loadContext(client, task.input);
    let campaign = generateCampaign({
      product,
      comboProducts,
      brief: task.input.prompt || "",
      goal: task.input.goal || "awareness",
      platforms,
      generationMode: task.input.generationMode || product.mode,
      mediaType: mediaPlan.mediaType,
      brand,
    });
    campaign.mediaPlan = mediaPlan;
    task = await persistTask(client, updateAgentStep(task, "product", {
      status: "completed",
      message: `${campaign.productName} da san sang cho workflow.`,
    }));

    task = await persistTask(client, updateAgentStep(task, "creative", {
      status: "running",
      message: geminiProviderAvailable(env)
        ? "Dang goi Gemini de phan tich prompt, tao copy va media."
        : "Chua cau hinh Gemini API key cho AI content provider.",
    }));
    if (!geminiProviderAvailable(env)) throw new Error("AI_CONTENT_PROVIDER_KEY_MISSING");
    campaign.aiCreative = {
      ...(campaign.aiCreative || {}),
      copyGuidance: CTZ_PRODUCT_COPY_GUIDANCE,
    };
    const creative = await generateCreative({
      providerId: DEFAULT_CREATIVE_PROVIDER,
      product: comboProduct || product,
      campaign,
      brandDefaults: brand,
      mediaPlan,
      bossPrompt: task.input.prompt || "",
      platforms,
      env,
    });
    campaign = applyCreativeToCampaign(campaign, creative);
    campaign.aiCreative = {
      ...(campaign.aiCreative || {}),
      copyProvider: "gemini",
      copyGuidance: CTZ_PRODUCT_COPY_GUIDANCE,
    };
    campaign.compliance = checkCompliance(buildCampaignComplianceText(campaign), product, campaign.platforms);
    const providerId = task.input.mediaProvider || (mediaPlan.mediaType === "video" ? "gemini-veo" : "gemini");
    const generatedMedia = await generateMedia({
      product: comboProduct || product,
      campaign,
      mediaPlan,
      brandDefaults: brand,
      bossPrompt: task.input.prompt || "",
      env,
      providerId,
    });
    task = await persistTask(client, updateAgentStep(task, "creative", {
      status: "completed",
      message: `Da tao AI content va ${generatedMedia.length} media bang Gemini.`,
    }));

    task = await persistTask(client, updateAgentStep(task, "compliance", {
      status: campaign.compliance.passed ? "completed" : "failed",
      message: campaign.compliance.passed
        ? "Noi dung dat guardrail hien tai."
        : campaign.compliance.violations.join(", "),
    }));
    if (!campaign.compliance.passed) throw new Error("CONTENT_COMPLIANCE_FAILED");

    await saveCampaign(client, campaign, taskOwner.created_by);
    let mediaRecords = [];
    task = await persistTask(client, updateAgentStep(task, "vault", {
      status: "running",
      message: generatedMedia.length
        ? "Dang luu media Gemini vao local vault va Supabase private storage."
        : "Khong co media hop le de luu.",
    }));
    if (!generatedMedia.length) throw new Error("AI_MEDIA_PROVIDER_EMPTY_OUTPUT");
    mediaRecords = await saveGeneratedMediaServerSide({
      client,
      product,
      campaign,
      mediaItems: generatedMedia,
      createdBy: taskOwner.created_by,
    });
    await saveCampaign(client, campaign, taskOwner.created_by);
    task = await persistTask(client, updateAgentStep(task, "vault", {
      status: "completed",
      message: generatedMedia.length
        ? `Da luu ${mediaRecords.length} media Gemini.`
        : "Khong co media duoc luu.",
    }));
    task = await persistTask(client, {
      ...waitForBoss(task, "Cho Boss xem, sua prompt hoac duyet."),
      output: {
        campaignId: campaign.id,
        mediaType: mediaPlan.mediaType,
        mediaProvider: generatedMedia[0]?.provider || null,
        mediaAssetIds: campaign.mediaAssetIds || [],
        waitingForBoss: true,
        providerPending: false,
      },
    });
    return { task, campaign };
  } catch (error) {
    task = await persistTask(client, failAgentTask(task, error));
    return { task, error };
  }
}

export async function enqueueAndRunContentStudioTask({ authorization = "", input = {} } = {}) {
  const task = await enqueueContentStudioTask({ authorization, input });
  return runAgentTaskById(task.id);
}

export async function runQueuedAgentTasks({ limit = 3 } = {}) {
  const client = getSupabaseServiceClient();
  const { data, error } = await client
    .from("ctz_agent_tasks")
    .select("id")
    .eq("status", "queued")
    .order("created_at", { ascending: true })
    .limit(limit);
  if (error) throw error;

  const results = [];
  for (const row of data || []) {
    results.push(await runAgentTaskById(row.id));
  }
  return results;
}
