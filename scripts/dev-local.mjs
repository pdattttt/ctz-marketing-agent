import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const workspaceRoot = fileURLToPath(new URL("../../", import.meta.url));
const supabase = fileURLToPath(new URL("../node_modules/.bin/supabase.cmd", import.meta.url));
const vite = fileURLToPath(new URL("../node_modules/.bin/vite.cmd", import.meta.url));

let shuttingDown = false;
const children = [];

function shutdown(code = 0) {
  shuttingDown = true;
  for (const child of children) child.kill();
  process.exit(code);
}

function runSetup() {
  const result = spawnSync("node", ["scripts/setup-local-supabase.mjs"], {
    cwd: root,
    stdio: "inherit",
    shell: false,
  });
  if (result.status !== 0) process.exit(result.status || 1);
}

function start(label, command, args, cwd = root) {
  const child = spawn(command, args, {
    cwd,
    stdio: "inherit",
    shell: command.toLowerCase().endsWith(".cmd"),
  });
  child.on("exit", (code) => {
    if (shuttingDown) return;
    console.error(`${label} stopped with code ${code}`);
    shutdown(code || 1);
  });
  children.push(child);
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

runSetup();
start("media-service", "node", ["scripts/media-service.mjs"]);
start("supabase-functions", supabase, existsSync(`${workspaceRoot}.env.local.server`)
  ? ["functions", "serve", "--env-file", ".env.local.server"]
  : ["functions", "serve"], workspaceRoot);
start("vite", vite, ["--host", "127.0.0.1", "--port", "4174"]);
