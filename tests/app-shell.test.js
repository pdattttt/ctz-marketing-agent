import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const appSource = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");

describe("application shell", () => {
  it("does not expose the removed content settings screen", () => {
    expect(appSource).not.toContain('navButton("settings"');
    expect(appSource).not.toContain("renderSettings");
    expect(appSource).not.toContain("brandForm");
    expect(appSource).not.toContain("Thiết lập content");
    expect(appSource).toContain('if (activeView === "settings") activeView = "studio";');
  });

  it("allows campaign edits to update hashtags", () => {
    expect(appSource).toContain('name="hashtags"');
    expect(appSource).toContain("normalizeHashtagsInput");
    expect(appSource).toContain("const updated = editCampaign(campaign, { title, caption, hashtags, variants, compliance });");
  });
});
