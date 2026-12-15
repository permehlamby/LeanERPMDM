import { useState } from "react";
import { THEMES, THEME_LABEL, applyTheme, loadTheme, type Theme } from "./theme";

/** The "Udseende" choice of the header: Neutral, Fiori-inspired or F&O-inspired. */
export function ThemeSwitch() {
  const [theme, setTheme] = useState<Theme>(() => loadTheme());
  return (
    <label className="small">
      Udseende{" "}
      <select value={theme} aria-label="Udseende" onChange={(e) => { const t = e.target.value as Theme; setTheme(t); applyTheme(t); }}>
        {THEMES.map((t) => <option key={t} value={t}>{THEME_LABEL[t]}</option>)}
      </select>
    </label>
  );
}
