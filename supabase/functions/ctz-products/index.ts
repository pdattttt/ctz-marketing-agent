import { corsHeaders, json } from "../_shared/cors.ts";
import { sha256 } from "../_shared/crypto.ts";
import { adminClient, requireUser } from "../_shared/supabase.ts";

async function requireRole(req: Request, roles: string[]) {
  const user = await requireUser(req);
  const admin = adminClient();
  const { data: profile } = await admin.from("ctz_profiles").select("role").eq("user_id", user.id).eq("active", true).single();
  if (!profile || !roles.includes(profile.role)) throw new Error("INSUFFICIENT_PERMISSION");
  return { user, admin, role: profile.role };
}

function normalizeArray(value: unknown) {
  if (Array.isArray(value)) return value.map(String).map((item) => item.trim()).filter(Boolean);
  return String(value || "").split(/\r?\n|,/).map((item) => item.trim()).filter(Boolean);
}

function exportPayload(product: any) {
  const dossier = Array.isArray(product.ctz_product_dossiers)
    ? product.ctz_product_dossiers[0]
    : product.ctz_product_dossiers;
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    product: {
      id: product.id,
      slug: product.slug,
      name: product.name,
      categoryId: product.category_id,
      shortDescription: product.short_description,
      imageUrl: product.image_url,
      published: product.published,
      variants: product.product_variants || [],
    },
    dossier: {
      id: dossier.id,
      productId: dossier.product_id,
      mode: dossier.mode,
      status: dossier.status === "technical_reviewed" ? "approved" : dossier.status,
      version: dossier.version,
      audience: dossier.audience,
      activeIngredients: dossier.active_ingredients,
      approvedClaims: dossier.approved_claims,
      forbiddenClaims: dossier.forbidden_claims,
      usageInstructions: dossier.usage_instructions,
      warnings: dossier.warnings,
      preHarvestInterval: dossier.pre_harvest_interval,
      hashtags: dossier.hashtags,
      approvedBy: dossier.approved_by,
      approvedAt: dossier.approved_at,
    },
    assets: (dossier.ctz_product_assets || []).map((asset: any) => ({
      id: asset.id,
      type: asset.asset_type,
      storageBucket: asset.storage_bucket,
      storagePath: asset.storage_path,
      mimeType: asset.mime_type,
      byteSize: asset.byte_size,
      checksumSha256: asset.checksum_sha256,
      metadata: asset.metadata,
    })),
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const url = new URL(req.url);
    const action = url.pathname.split("/").filter(Boolean).at(-1);

    if (action === "create" && req.method === "POST") {
      const { user, admin } = await requireRole(req, ["admin"]);
      const body = await req.json();
      const slug = String(body.slug || body.name || "").toLocaleLowerCase("vi")
        .normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d")
        .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      if (!slug || !body.name || !body.categoryId || !body.sku) return json({ error: "PRODUCT_FIELDS_REQUIRED" }, 400);

      const { data: product, error: productError } = await admin.from("products").insert({
        category_id: body.categoryId,
        slug,
        name: String(body.name).trim(),
        short_description: String(body.shortDescription || "").trim(),
        usage_summary: String(body.usageInstructions || "").trim(),
        safety_summary: normalizeArray(body.warnings).join(" "),
        content_status: "draft",
        published: false,
        badge: "SẢN PHẨM ĐANG PHÁT TRIỂN",
      }).select().single();
      if (productError) throw productError;
      const { error: variantError } = await admin.from("product_variants").insert({
        product_id: product.id,
        sku: String(body.sku).trim(),
        unit_name: String(body.unitName || "Sản phẩm"),
        unit_size: String(body.unitSize || "Đang xác định"),
        price: 0,
        active: false,
      });
      if (variantError) {
        await admin.from("products").delete().eq("id", product.id);
        throw variantError;
      }
      const { data: dossier, error: dossierError } = await admin.from("ctz_product_dossiers").insert({
        product_id: product.id,
        mode: "new_product",
        status: "draft",
        sync_status: "pending_export",
        audience: normalizeArray(body.audience),
        active_ingredients: String(body.activeIngredients || ""),
        approved_claims: normalizeArray(body.approvedClaims),
        forbidden_claims: normalizeArray(body.forbiddenClaims),
        usage_instructions: String(body.usageInstructions || ""),
        warnings: normalizeArray(body.warnings),
        hashtags: normalizeArray(body.hashtags),
        created_by: user.id,
      }).select().single();
      if (dossierError) throw dossierError;
      await admin.from("ctz_audit_log").insert({
        actor_id: user.id, action: "product.created", target_type: "product", target_id: product.id,
        details: { mode: "new_product", dossierId: dossier.id },
      });
      return json({ product, dossier }, 201);
    }

    if (action === "update" && req.method === "POST") {
      const { user, admin, role } = await requireRole(req, ["admin", "technical_legal"]);
      const body = await req.json();
      const { data: dossier, error: readError } = await admin.from("ctz_product_dossiers").select("*").eq("product_id", body.productId).single();
      if (readError) throw readError;
      const requestedStatus = body.status || dossier.status;
      if (requestedStatus === "approved" && role !== "technical_legal" && role !== "admin") {
        return json({ error: "TECHNICAL_APPROVAL_REQUIRED" }, 403);
      }
      const updates: Record<string, unknown> = {
        version: dossier.version + 1,
        sync_status: "pending_export",
        audience: normalizeArray(body.audience ?? dossier.audience),
        active_ingredients: body.activeIngredients ?? dossier.active_ingredients,
        approved_claims: normalizeArray(body.approvedClaims ?? dossier.approved_claims),
        forbidden_claims: normalizeArray(body.forbiddenClaims ?? dossier.forbidden_claims),
        usage_instructions: body.usageInstructions ?? dossier.usage_instructions,
        warnings: normalizeArray(body.warnings ?? dossier.warnings),
        hashtags: normalizeArray(body.hashtags ?? dossier.hashtags),
        status: requestedStatus,
        approved_by: requestedStatus === "approved" ? user.id : null,
        approved_at: requestedStatus === "approved" ? new Date().toISOString() : null,
      };
      if (requestedStatus === "approved") {
        // Approval remains blocked until the new folder version is imported and synced.
        updates.status = "technical_reviewed";
      }
      const { data: updated, error } = await admin.from("ctz_product_dossiers").update(updates).eq("id", dossier.id).select().single();
      if (error) throw error;
      await admin.from("products").update({
        name: body.name,
        short_description: body.shortDescription,
        usage_summary: body.usageInstructions,
        safety_summary: normalizeArray(body.warnings).join(" "),
        content_status: requestedStatus === "approved" ? "review" : requestedStatus === "technical_reviewed" ? "review" : "draft",
      }).eq("id", body.productId);
      await admin.from("ctz_audit_log").insert({
        actor_id: user.id, action: "product.updated", target_type: "product", target_id: body.productId,
        details: { dossierVersion: updated.version, syncStatus: updated.sync_status },
      });
      return json({ dossier: updated });
    }

    if (action === "archive" && req.method === "POST") {
      const { user, admin } = await requireRole(req, ["admin"]);
      const body = await req.json();
      const now = new Date().toISOString();
      const [{ error: productError }, { error: variantError }, { error: dossierError }] = await Promise.all([
        admin.from("products").update({ published: false, updated_at: now }).eq("id", body.productId),
        admin.from("product_variants").update({ active: false, updated_at: now }).eq("product_id", body.productId),
        admin.from("ctz_product_dossiers").update({ status: "archived", archived_at: now, updated_at: now }).eq("product_id", body.productId),
      ]);
      if (productError || variantError || dossierError) throw productError || variantError || dossierError;
      await admin.from("ctz_audit_log").insert({
        actor_id: user.id, action: "product.archived", target_type: "product", target_id: body.productId,
      });
      return json({ archived: true });
    }

    if (action === "export" && req.method === "POST") {
      const { user, admin } = await requireRole(req, ["admin", "technical_legal"]);
      const body = await req.json();
      const { data: product, error } = await admin.from("products")
        .select("*, product_variants(*), ctz_product_dossiers(*, ctz_product_assets(*))")
        .eq("id", body.productId).single();
      if (error) throw error;
      const payload = exportPayload(product);
      const checksum = await sha256(JSON.stringify(payload));
      await admin.from("ctz_audit_log").insert({
        actor_id: user.id, action: "product.exported", target_type: "product", target_id: body.productId,
        details: { dossierVersion: payload.dossier.version, checksum },
      });
      return json({ ...payload, checksum });
    }

    if (action === "import" && req.method === "POST") {
      const { user, admin } = await requireRole(req, ["admin", "technical_legal"]);
      const payload = await req.json();
      if (payload.schemaVersion !== 1 || !payload.product?.id || !payload.dossier?.id || !payload.checksum) {
        return json({ error: "IMPORT_PACKAGE_INVALID" }, 400);
      }
      const packageWithoutChecksum = { ...payload };
      delete packageWithoutChecksum.checksum;
      const actualChecksum = await sha256(JSON.stringify(packageWithoutChecksum));
      if (actualChecksum !== payload.checksum) return json({ error: "IMPORT_CHECKSUM_MISMATCH" }, 409);
      const { data: current, error: currentError } = await admin.from("ctz_product_dossiers").select("*").eq("id", payload.dossier.id).single();
      if (currentError) throw currentError;
      const syncStatus = current.version === payload.dossier.version ? "synced" : "conflict";
      const approved = payload.dossier.status === "approved" && syncStatus === "synced";
      const { data: dossier, error } = await admin.from("ctz_product_dossiers").update({
        folder_version: payload.dossier.version,
        folder_checksum: payload.checksum,
        sync_status: syncStatus,
        status: approved ? "approved" : current.status,
        approved_by: approved ? user.id : current.approved_by,
        approved_at: approved ? new Date().toISOString() : current.approved_at,
      }).eq("id", payload.dossier.id).select().single();
      if (error) throw error;
      if (approved) {
        await admin.from("products").update({ content_status: "approved" }).eq("id", payload.product.id);
      }
      await admin.from("ctz_audit_log").insert({
        actor_id: user.id, action: "product.imported", target_type: "product", target_id: payload.product.id,
        details: { syncStatus, checksum: payload.checksum },
      });
      return json({ dossier, syncStatus });
    }

    return json({ error: "NOT_FOUND" }, 404);
  } catch (error) {
    console.error("ctz-products", error instanceof Error ? error.message : error);
    const message = error instanceof Error ? error.message : "UNKNOWN_ERROR";
    const status = message === "AUTH_REQUIRED" ? 401 : message === "INSUFFICIENT_PERMISSION" ? 403 : 500;
    return json({ error: status === 500 ? "PRODUCT_OPERATION_FAILED" : message }, status);
  }
});
