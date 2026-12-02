import { useEffect, useState } from "react";
import { getThemeMode, subscribeThemeMode, type ThemeMode } from "./viz/vizUtils";

export function applyThemeMode(next: ThemeMode) {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.theme = next;
  try {
    localStorage.setItem("df-theme", next);
  } catch {
    // Ignore storage access restriction
  }
}

export function ThemeToggle() {
  const [theme, setTheme] = useState<ThemeMode>("dark");

  useEffect(() => {
    setTheme(getThemeMode());
    return subscribeThemeMode(setTheme);
  }, []);

  const toggle = () => {
    const next: ThemeMode = theme === "dark" ? "light" : "dark";
    setTheme(next);
    applyThemeMode(next);
  };

  return (
    <button
      type="button"
      className="icon-btn"
      onClick={toggle}
      aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
      title={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
    >
      <span aria-hidden="true">{theme === "dark" ? "☀" : "◐"}</span>
      <span className="theme-btn__label">{theme === "dark" ? "Light" : "Dark"}</span>
    </button>
  );
}
