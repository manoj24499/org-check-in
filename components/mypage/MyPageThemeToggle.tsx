"use client";

import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";

const STORAGE_KEY = "mp_theme";
const CHANGE_EVENT = "mp-theme-change";

type Theme = "light" | "dark";

let fadeTimer: number | undefined;

// The theme lives on <html data-mp-theme>, set before first paint by MyPageThemeScript. This store just
// mirrors that attribute.
function subscribe(cb: () => void) {
  window.addEventListener(CHANGE_EVENT, cb);
  return () => window.removeEventListener(CHANGE_EVENT, cb);
}
function getTheme(): Theme {
  return document.documentElement.getAttribute("data-mp-theme") === "dark" ? "dark" : "light";
}

/** Sidebar row (same look as the other side links) that switches My Page between light and dark. */
export default function MyPageThemeToggle() {
  const theme = useSyncExternalStore(subscribe, getTheme, () => "light" as Theme);
  const isDark = theme === "dark";

  function toggle() {
    const next: Theme = isDark ? "light" : "dark";
    // Fade the colours over half a second instead of snapping; removed again once the fade is done.
    const root = document.documentElement;
    root.classList.add("mp-theme-fade");
    window.clearTimeout(fadeTimer);
    fadeTimer = window.setTimeout(() => root.classList.remove("mp-theme-fade"), 600);
    root.setAttribute("data-mp-theme", next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Storage blocked: the theme still switches, it just won't be remembered.
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }

  const label = isDark ? "Switch to light theme" : "Switch to dark theme";

  return (
    <button type="button" role="switch" aria-checked={isDark} aria-label={label} title={label} className="side-link" onClick={toggle}>
      <span className="ico ico-turn">
        {isDark ? <Moon size={19} strokeWidth={1.9} aria-hidden /> : <Sun size={19} strokeWidth={1.9} aria-hidden />}
      </span>
      <span className="lbl">{isDark ? "Dark theme" : "Light theme"}</span>
    </button>
  );
}
