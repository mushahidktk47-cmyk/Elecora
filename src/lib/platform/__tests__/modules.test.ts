import { describe, it, expect } from "vitest";
import {
  platformModules,
  getModuleBySlug,
  getLiveModules,
} from "../modules";

describe("platformModules", () => {
  it("lists exactly the ten modules of the Elecora vision", () => {
    expect(platformModules).toHaveLength(10);
  });

  it("every module has a unique slug, a name, a description and a status", () => {
    const slugs = new Set<string>();
    for (const platformModule of platformModules) {
      expect(platformModule.slug.trim()).not.toBe("");
      expect(slugs.has(platformModule.slug)).toBe(false);
      slugs.add(platformModule.slug);
      expect(platformModule.name.trim()).not.toBe("");
      expect(platformModule.description.trim()).not.toBe("");
      expect(["live", "planned"]).toContain(platformModule.status);
    }
  });

  it("live modules have a real href and planned modules have none", () => {
    for (const platformModule of platformModules) {
      if (platformModule.status === "live") {
        expect(platformModule.href).toBeDefined();
        expect(platformModule.href).toMatch(/^\//);
      } else {
        expect(platformModule.href).toBeUndefined();
      }
    }
  });

  it("marks only the Toolbox and the Knowledge Base as live", () => {
    const live = getLiveModules().map((platformModule) => platformModule.slug);
    expect(live.sort()).toEqual(["knowledge-base", "toolbox"]);
    expect(getModuleBySlug("toolbox")?.href).toBe("/calculators");
    expect(getModuleBySlug("knowledge-base")?.href).toBe("/learn");
  });

  it("returns undefined for an unknown slug", () => {
    expect(getModuleBySlug("does-not-exist")).toBeUndefined();
  });
});
