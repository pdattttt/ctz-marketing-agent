import http from "node:http";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { enqueueAndRunContentStudioTask, runQueuedAgentTasks } from "./agent-queue.mjs";
import { parseProductFile, summarizeParsedProducts } from "./product-parser.mjs";

const port = Number(process.env.CTZ_MEDIA_PORT || 4175);
const vaultRoot = path.resolve(process.env.CTZ_LOCAL_MEDIA_ROOT || "storage/ctz-media-private");

function json(res, status, payload) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

function errorMessage(error, fallback) {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && "message" in error) return String(error.message);
  try {
    return JSON.stringify(error);
  } catch {
    return fallback;
  }
}

function safeSegment(value, fallback = "media") {
  return String(value || fallback)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 90) || fallback;
}

async function readJson(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://127.0.0.1:${port}`);
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "authorization, content-type");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }
  if (url.pathname === "/health") {
    json(res, 200, {
      ok: true,
      service: "ctz-local-media",
      mode: "private-vault",
      vaultRoot,
      image: ["image/png", "image/jpeg", "image/webp"],
      video: ["video/mp4", "video/webm"],
    });
    return;
  }
  if (url.pathname === "/products/parse" && req.method === "POST") {
    try {
      const body = await readJson(req);
      const buffer = Buffer.from(String(body.base64 || ""), "base64");
      if (!buffer.length) return json(res, 400, { error: "EMPTY_PRODUCT_FILE" });
      const result = await parseProductFile({
        fileName: body.fileName || "products",
        mimeType: body.mimeType || "",
        buffer,
      });
      json(res, 200, {
        ok: true,
        ...result,
        summary: summarizeParsedProducts(result.products),
      });
      return;
    } catch (error) {
      console.error("Product parse failed", error);
      json(res, 500, { error: errorMessage(error, "PRODUCT_PARSE_FAILED") });
      return;
    }
  }
  if (url.pathname === "/agent-tasks/content-studio" && req.method === "POST") {
    try {
      const body = await readJson(req);
      const result = await enqueueAndRunContentStudioTask({
        authorization: req.headers.authorization || "",
        input: body.input || {},
      });
      json(res, result.error ? 422 : 201, {
        ok: !result.error,
        task: result.task,
        campaign: result.campaign || null,
        error: result.error?.message || null,
      });
      return;
    } catch (error) {
      console.error("Agent task failed", error);
      json(res, 500, { error: errorMessage(error, "AGENT_TASK_FAILED") });
      return;
    }
  }
  if (url.pathname === "/agent-tasks/run" && req.method === "POST") {
    try {
      const body = await readJson(req);
      const results = await runQueuedAgentTasks({ limit: Number(body.limit || 3) });
      json(res, 200, { ok: true, results });
      return;
    } catch (error) {
      console.error("Agent worker failed", error);
      json(res, 500, { error: errorMessage(error, "AGENT_WORKER_FAILED") });
      return;
    }
  }
  if (url.pathname === "/media" && req.method === "POST") {
    try {
      const body = await readJson(req);
      const buffer = Buffer.from(String(body.base64 || ""), "base64");
      if (!buffer.length) return json(res, 400, { error: "EMPTY_MEDIA" });
      const productFolder = safeSegment(body.productFolder || body.productId || "product");
      const campaignFolder = safeSegment(body.campaignFolder || body.campaignId || "campaign");
      const mediaSet = safeSegment(body.mediaSetId || "set");
      const fileName = safeSegment(body.fileName || "media.bin");
      const relativePath = path.join(productFolder, campaignFolder, mediaSet, fileName);
      const fullPath = path.resolve(vaultRoot, relativePath);
      if (!fullPath.startsWith(vaultRoot)) return json(res, 400, { error: "INVALID_PATH" });
      await mkdir(path.dirname(fullPath), { recursive: true });
      await writeFile(fullPath, buffer, { flag: "wx" });
      json(res, 201, {
        ok: true,
        storage: "local-private-vault",
        relativePath: relativePath.replaceAll(path.sep, "/"),
        absolutePath: fullPath,
        byteSize: buffer.length,
      });
      return;
    } catch (error) {
      console.error("Local media write failed", error);
      json(res, 500, { error: errorMessage(error, "LOCAL_MEDIA_WRITE_FAILED") });
      return;
    }
  }
  json(res, 404, { error: "NOT_FOUND" });
});

server.listen(port, "127.0.0.1", () => {
  console.log(`CTZ local media service: http://127.0.0.1:${port}/health`);
});
