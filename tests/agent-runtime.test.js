import { describe, expect, it } from "vitest";
import {
  CONTENT_STUDIO_WORKFLOW,
  completeAgentTask,
  createAgentTask,
  failAgentTask,
  startAgentTask,
  updateAgentStep,
  waitForBoss,
} from "../src/agent-runtime.js";

describe("agent runtime", () => {
  it("keeps compliance after creative so generated image prompts are reviewed", () => {
    expect(CONTENT_STUDIO_WORKFLOW.map((step) => step.id)).toEqual([
      "command",
      "product",
      "creative",
      "compliance",
      "vault",
      "approval",
    ]);
  });

  it("runs a Content Studio task from queue to waiting for Boss", () => {
    let task = createAgentTask({ title: "Tạo ảnh CTZ", now: "2026-06-25T00:00:00.000Z" });
    expect(task.status).toBe("queued");
    expect(task.steps.map((step) => step.status)).toContain("pending");

    task = startAgentTask(task, "2026-06-25T00:00:01.000Z");
    task = updateAgentStep(task, "command", { status: "running", message: "Đang phân tích" }, "2026-06-25T00:00:02.000Z");
    task = updateAgentStep(task, "command", { status: "completed", message: "Đã phân tích" }, "2026-06-25T00:00:03.000Z");
    task = waitForBoss(task, "Chờ Boss duyệt", "2026-06-25T00:00:04.000Z");

    expect(task.status).toBe("waiting_boss");
    expect(task.steps.find((step) => step.id === "approval")).toEqual(expect.objectContaining({
      status: "waiting_boss",
      message: "Chờ Boss duyệt",
    }));
  });

  it("completes after Boss approval and records failures", () => {
    let task = waitForBoss(startAgentTask(createAgentTask()), "Chờ Boss duyệt");
    task = updateAgentStep(task, "approval", { status: "completed", message: "Boss đã duyệt" });
    task = completeAgentTask(task, { approvedByBoss: true });
    expect(task.status).toBe("completed");
    expect(task.output.approvedByBoss).toBe(true);

    const failed = failAgentTask(startAgentTask(createAgentTask()), new Error("OPENAI_API_KEY_MISSING"), "creative");
    expect(failed.status).toBe("failed");
    expect(failed.error).toBe("OPENAI_API_KEY_MISSING");
    expect(failed.steps.find((step) => step.id === "creative").status).toBe("failed");
  });
});
