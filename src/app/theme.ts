/** The look of the app. A theme is a value of data-theme on <html>; src/styles.css holds the variables and rules of each. The choice is kept per browser. */
export const THEMES = ["neutral", "fiori", "fo"] as const;
export type Theme = (typeof THEMES)[number];

export const THEME_LABEL: Record<Theme, string> = {
  neutral: "Neutral",
  fiori: "Fiori-inspireret",
  fo: "F&O-inspireret",
};

export const THEME_KEY = "mdm-ui.theme";
export const DEFAULT_THEME: Theme = "neutral";

/** A saved value that is not one of the themes (an old name, garbage) falls back on the default. */
export function parseTheme(raw: string | null | undefined): Theme {
  return (THEMES as readonly string[]).includes(raw ?? "") ? (raw as Theme) : DEFAULT_THEME;
}

export function loadTheme(storage: Pick<Storage, "getItem"> = localStorage): Theme {
  try { return parseTheme(storage.getItem(THEME_KEY)); } catch { return DEFAULT_THEME; }
}

export function applyTheme(theme: Theme, root: HTMLElement = document.documentElement, storage: Pick<Storage, "setItem"> = localStorage): void {
  root.dataset.theme = theme;
  try { storage.setItem(THEME_KEY, theme); } catch { /* private mode: the theme still applies for this visit */ }
}
