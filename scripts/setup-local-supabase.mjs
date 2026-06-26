import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const workspaceRoot = fileURLToPath(new URL("../../", import.meta.url));
const supabaseRoot = workspaceRoot;
const supabase = fileURLToPath(new URL("../node_modules/.bin/supabase.cmd", import.meta.url));
const container = "supabase_db_ctz-shared-supabase";

function run(command, args, options = {}) {
  return execFileSync(command, args, {
    cwd: options.cwd || supabaseRoot,
    encoding: "utf8",
    stdio: options.capture ? "pipe" : "inherit",
    shell: command.toLowerCase().endsWith(".cmd"),
  });
}

try {
  run(supabase, ["status"], { capture: true });
} catch {
  console.log("Starting shared local Supabase for CTZ Studio and storefront...");
  run(supabase, ["start"]);
}

function regclass(name) {
  return run("docker", [
    "exec", container, "psql", "-U", "postgres", "-d", "postgres", "-tAc",
    `select coalesce(to_regclass('${name}')::text,'')`,
  ], { capture: true }).trim();
}

const hasStorefront = Boolean(regclass("public.orders"));
const hasCtz = Boolean(regclass("public.ctz_profiles"));
const migrationFiles = readdirSync(`${supabaseRoot}supabase/migrations`)
  .filter((name) => name.endsWith(".sql"))
  .sort()
  .map((name) => [`supabase/migrations/${name}`, `/tmp/${name}`]);

const files = !hasStorefront
  ? [
      ...migrationFiles,
      ["supabase/seed-storefront.sql", "/tmp/seed-storefront.sql"],
      ["supabase/seed-ctz.sql", "/tmp/seed-ctz.sql"],
    ]
  : [
      ...(hasCtz ? [] : migrationFiles.filter(([relative]) => relative.includes("ctz_"))),
      ["supabase/migrations/202606240001_ctz_local_media_jobs.sql", "/tmp/202606240001_ctz_local_media_jobs.sql"],
      ["supabase/migrations/202606240002_ctz_campaign_delete_policy.sql", "/tmp/202606240002_ctz_campaign_delete_policy.sql"],
      ["supabase/migrations/202606250001_ctz_agent_task_queue.sql", "/tmp/202606250001_ctz_agent_task_queue.sql"],
      ["supabase/migrations/202606250002_ctz_oauth_service_role_grants.sql", "/tmp/202606250002_ctz_oauth_service_role_grants.sql"],
      ["supabase/seed-ctz.sql", "/tmp/seed-ctz.sql"],
    ];

for (const [relative, containerPath] of files) {
  const hostPath = `${supabaseRoot}${relative.replaceAll("/", "\\")}`;
  if (!existsSync(hostPath)) throw new Error(`Missing file ${hostPath}`);
  run("docker", ["cp", hostPath, `${container}:${containerPath}`]);
  run("docker", [
    "exec", container, "psql", "-U", "postgres", "-d", "postgres",
    "-v", "ON_ERROR_STOP=1", "-f", containerPath,
  ]);
}

await import("./write-local-env.mjs");

console.log("");
console.log("Shared local Supabase is ready:");
console.log("- Storefront: http://127.0.0.1:4173");
console.log("- CTZ Studio: http://127.0.0.1:4174");
console.log("- DB Studio:  http://127.0.0.1:54323");
console.log("- API:        http://127.0.0.1:54321");
console.log("- Media:      http://127.0.0.1:4175/health");
console.log("- Login:      admin@ctz.local / CtzLocal123!");
