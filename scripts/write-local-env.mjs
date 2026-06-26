import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const appRoot = fileURLToPath(new URL("../", import.meta.url));
const workspaceRoot = fileURLToPath(new URL("../../", import.meta.url));
const storefrontRoot = `${workspaceRoot}halong-sales-mvp\\`;
const executable = fileURLToPath(new URL("../node_modules/.bin/supabase.cmd", import.meta.url));
const sharedServerEnv = `${workspaceRoot}.env.local.server`;
const appServerEnv = `${appRoot}.env.local.server`;

const raw = execFileSync(executable, ["status", "-o", "env"], {
  cwd: workspaceRoot,
  encoding: "utf8",
  shell: true,
});

const values = Object.fromEntries(
  raw.split(/\r?\n/)
    .map((line) => line.match(/^([A-Z0-9_]+)="?(.*?)"?$/))
    .filter(Boolean)
    .map((match) => [match[1], match[2].replace(/"$/, "")]),
);

if (!values.API_URL || !(values.PUBLISHABLE_KEY || values.ANON_KEY)) {
  throw new Error("Shared Supabase local stack is not returning API URL/publishable key.");
}

const publishableKey = values.PUBLISHABLE_KEY || values.ANON_KEY;
const frontendEnv = [
  "# Generated for the shared CTZ Supabase stack",
  `VITE_SUPABASE_URL=${values.API_URL}`,
  `VITE_SUPABASE_PUBLISHABLE_KEY=${publishableKey}`,
  "",
].join("\n");

writeFileSync(`${appRoot}.env.local`, [
  frontendEnv.trimEnd(),
  `VITE_SUPABASE_FUNCTIONS_URL=${values.API_URL}/functions/v1`,
  "VITE_APP_URL=http://127.0.0.1:4174",
  "",
].join("\n"), "utf8");

writeFileSync(`${storefrontRoot}.env.local`, [
  frontendEnv.trimEnd(),
  "VITE_ALLOW_DEMO=false",
  "",
].join("\n"), "utf8");

if (!existsSync(sharedServerEnv)) {
  if (existsSync(appServerEnv)) {
    copyFileSync(appServerEnv, sharedServerEnv);
  } else {
    writeFileSync(sharedServerEnv, [
      "# Server-only local secrets. Do not import this file in frontend code.",
      `SUPABASE_URL=${values.API_URL}`,
      `CTZ_SUPABASE_PUBLIC_URL=${values.API_URL}`,
      `SUPABASE_ANON_KEY=${values.ANON_KEY || publishableKey || ""}`,
      `SUPABASE_SERVICE_ROLE_KEY=${values.SERVICE_ROLE_KEY || ""}`,
      "CTZ_APP_ORIGIN=http://127.0.0.1:4174",
      "CTZ_TOKEN_ENCRYPTION_KEY=change-this-local-demo-token-key-32chars",
      "CTZ_GOOGLE_CLIENT_ID=",
      "CTZ_GOOGLE_CLIENT_SECRET=",
      "CTZ_TIKTOK_CLIENT_KEY=",
      "CTZ_TIKTOK_CLIENT_SECRET=",
      "CTZ_META_APP_ID=",
      "CTZ_META_APP_SECRET=",
      "CTZ_META_GRAPH_VERSION=v23.0",
      "OPENAI_API_KEY=",
      "CTZ_COPY_MODEL=gpt-4.1-mini",
      "CTZ_IMAGE_MODEL=gpt-image-2",
      "CTZ_IMAGE_SIZE=1024x1536",
      "CTZ_IMAGE_QUALITY=medium",
      "CTZ_IMAGE_FORMAT=png",
      "GEMINI_API_KEY=",
      "CTZ_GEMINI_TEXT_MODEL=gemini-2.5-flash",
      "CTZ_GEMINI_IMAGE_MODEL=gemini-2.5-flash-image",
      "CTZ_GEMINI_IMAGE_MIME_TYPE=image/jpeg",
      "CTZ_GEMINI_VIDEO_MODEL=veo-3.0-fast-generate-001",
      "",
    ].join("\n"), "utf8");
  }
}

console.log("Wrote shared Supabase env files for CTZ Studio and storefront.");
