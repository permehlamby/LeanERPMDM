import { describe, it, expect } from "vitest";
import { DEFAULT_THEME, THEMES, THEME_KEY, applyTheme, loadTheme, parseTheme } from "../src/app/theme";

describe("themes", () => {
  it("offers neutral, fiori and fo and starts neutral", () => {
    expect([...THEMES]).toEqual(["neutral", "fiori", "fo"]);
    expect(DEFAULT_THEME).toBe("neutral");
  });
  it("keeps a saved theme and falls back on neutral for anything else", () => {
    expect(parseTheme("fiori")).toBe("fiori");
    expect(parseTheme("fo")).toBe("fo");
    expect(parseTheme("sap")).toBe("neutral");
    expect(parseTheme(null)).toBe("neutral");
    expect(loadTheme({ getItem: () => "fo" })).toBe("fo");
    expect(loadTheme({ getItem: () => { throw new Error("blocked"); } })).toBe("neutral");
  });
  it("sets data-theme on the root and saves the choice", () => {
    const root = { dataset: {} as Record<string, string> } as unknown as HTMLElement;
    const saved: Record<string, string> = {};
    applyTheme("fiori", root, { setItem: (k, v) => { saved[k] = v; } });
    expect(root.dataset.theme).toBe("fiori");
    expect(saved[THEME_KEY]).toBe("fiori");
  });
});
