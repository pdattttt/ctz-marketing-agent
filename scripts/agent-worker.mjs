import { runQueuedAgentTasks } from "./agent-queue.mjs";

const limitArg = process.argv.find((arg) => arg.startsWith("--limit="));
const limit = Number(limitArg?.split("=")[1] || process.env.CTZ_AGENT_WORKER_LIMIT || 3);

try {
  const results = await runQueuedAgentTasks({ limit });
  console.log(JSON.stringify({
    ok: true,
    processed: results.length,
    taskIds: results.map((result) => result.task?.id).filter(Boolean),
  }, null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
