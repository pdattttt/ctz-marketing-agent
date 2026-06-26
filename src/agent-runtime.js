export const CONTENT_STUDIO_WORKFLOW = [
  { id: "command", agent: "Boss Command Agent", label: "Phân tích lệnh Boss" },
  { id: "product", agent: "Product Knowledge Agent", label: "Kiểm tra hồ sơ sản phẩm" },
  { id: "creative", agent: "Creative Studio Agent", label: "Tạo copy, prompt và media AI" },
  { id: "compliance", agent: "Compliance Guard Agent", label: "Kiểm tra claims, image prompt và rule nền tảng" },
  { id: "vault", agent: "Media Vault Agent", label: "Lưu media nội bộ" },
  { id: "approval", agent: "Boss Approval Agent", label: "Chờ Boss xem và duyệt" },
];

export function createAgentTask({
  workflow = "content_studio.generate",
  title = "CTZ Agent Task",
  input = {},
  steps = CONTENT_STUDIO_WORKFLOW,
  now = new Date().toISOString(),
} = {}) {
  return {
    id: globalThis.crypto?.randomUUID?.() || `task_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    workflow,
    title,
    input,
    status: "queued",
    currentStepId: steps[0]?.id || null,
    steps: steps.map((step) => ({
      ...step,
      status: "pending",
      message: "",
      startedAt: null,
      completedAt: null,
    })),
    output: null,
    error: null,
    createdAt: now,
    updatedAt: now,
  };
}

export function startAgentTask(task, now = new Date().toISOString()) {
  return { ...task, status: "running", updatedAt: now };
}

export function updateAgentStep(task, stepId, patch = {}, now = new Date().toISOString()) {
  let nextCurrentStepId = task.currentStepId;
  const steps = task.steps.map((step) => {
    if (step.id !== stepId) return step;
    if (patch.status === "running") nextCurrentStepId = step.id;
    return {
      ...step,
      ...patch,
      startedAt: patch.status === "running" && !step.startedAt ? now : step.startedAt,
      completedAt: ["completed", "failed", "waiting_boss"].includes(patch.status) ? now : step.completedAt,
    };
  });
  return {
    ...task,
    steps,
    status: patch.status === "failed" ? "failed" : task.status === "queued" ? "running" : task.status,
    currentStepId: nextCurrentStepId,
    updatedAt: now,
  };
}

export function completeAgentTask(task, output = {}, now = new Date().toISOString()) {
  return {
    ...task,
    status: "completed",
    output,
    currentStepId: null,
    updatedAt: now,
  };
}

export function waitForBoss(task, message = "Chờ Boss xem và duyệt.", now = new Date().toISOString()) {
  const withStep = updateAgentStep(task, "approval", { status: "waiting_boss", message }, now);
  return {
    ...withStep,
    status: "waiting_boss",
    updatedAt: now,
  };
}

export function failAgentTask(task, error, stepId = task.currentStepId, now = new Date().toISOString()) {
  const message = error instanceof Error ? error.message : String(error || "UNKNOWN_ERROR");
  const withStep = stepId ? updateAgentStep(task, stepId, { status: "failed", message }, now) : task;
  return {
    ...withStep,
    status: "failed",
    error: message,
    updatedAt: now,
  };
}
