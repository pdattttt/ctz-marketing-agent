import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const file = resolve(process.argv[2] || ".env.staging.public.local");
const required = [
  "VITE_SUPABASE_URL",
  "VITE_SUPABASE_PUBLISHABLE_KEY",
  "VITE_SUPABASE_FUNCTIONS_URL",
  "VITE_APP_URL",
];
const forbidden = [
  "SUPABASE_SERVICE_ROLE_KEY",
  "OPENAI_API_KEY",
  "GEMINI_API_KEY",
  "CTZ_GOOGLE_CLIENT_SECRET",
  "CTZ_META_APP_SECRET",
  "CTZ_TIKTOK_CLIENT_SECRET",
  "CTZ_TOKEN_ENCRYPTION_KEY",
];

if (!existsSync(file)) {
  console.error(`Missing env file: ${file}`);
  process.exit(1);
}

const entries = new Map();
for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith("#")) continue;
  const index = trimmed.indexOf("=");
  if (index === -1) continue;
  entries.set(trimmed.slice(0, index), trimmed.slice(index + 1));
}

const errors = [];

for (const key of required) {
  const value = entries.get(key);
  if (!value || /<|>|YOUR_PROJECT|project-ref|vercel-preview-url/i.test(value)) {
    errors.push(`${key} must be set to a real staging value.`);
  }
}

for (const key of entries.keys()) {
  if (!key.startsWith("VITE_")) {
    errors.push(`${key} is not browser-safe for Vercel frontend env.`);
  }
}

for (const key of forbidden) {
  if (entries.has(key)) {
    errors.push(`${key} must stay in Supabase Edge Function secrets, not Vercel.`);
  }
}

const supabaseUrl = entries.get("VITE_SUPABASE_URL") || "";
const functionsUrl = entries.get("VITE_SUPABASE_FUNCTIONS_URL") || "";
const appUrl = entries.get("VITE_APP_URL") || "";

if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(supabaseUrl)) {
  errors.push("VITE_SUPABASE_URL must look like https://<project-ref>.supabase.co.");
}

if (functionsUrl !== `${supabaseUrl}/functions/v1`) {
  errors.push("VITE_SUPABASE_FUNCTIONS_URL must equal VITE_SUPABASE_URL + /functions/v1.");
}

if (!/^https:\/\/.+/i.test(appUrl) || /localhost|127\.0\.0\.1/i.test(appUrl)) {
  errors.push("VITE_APP_URL must be the https Vercel staging URL, not localhost.");
}

if (errors.length) {
  console.error("CTZ staging env check failed:");
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

console.log(`CTZ staging env looks safe: ${file}`);
