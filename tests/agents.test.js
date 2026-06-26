import { describe, expect, it } from "vitest";
import { CTZ_AGENTS, agentsByArea, agentsForView, getAgentById } from "../src/agents.js";

describe("CTZ workflow agents", () => {
  it("defines the core internal workflow agents Boss needs", () => {
    expect(CTZ_AGENTS.map((agent) => agent.id)).toEqual(expect.arrayContaining([
      "boss-command-agent",
      "product-knowledge-agent",
      "product-intake-agent",
      "creative-studio-agent",
      "compliance-agent",
      "media-vault-agent",
      "boss-approval-agent",
      "publishing-agent",
      "infrastructure-agent",
    ]));
  });

  it("keeps every agent routable to a visible workflow view", () => {
    const views = ["studio", "products", "approvals", "publishing"];
    for (const agent of CTZ_AGENTS) {
      expect(agent.name).toBeTruthy();
      expect(views).toContain(agent.ownerView);
      expect(["active", "partial"]).toContain(agent.status);
      expect(agent.inputs.length).toBeGreaterThan(0);
      expect(agent.outputs.length).toBeGreaterThan(0);
    }
  });

  it("groups and finds agents by workflow", () => {
    expect(getAgentById("creative-studio-agent").ownerView).toBe("studio");
    expect(agentsForView("products").map((agent) => agent.id)).toEqual(expect.arrayContaining([
      "product-knowledge-agent",
      "product-intake-agent",
    ]));
    expect(Object.keys(agentsByArea())).toContain("Sáng tạo");
  });
});
