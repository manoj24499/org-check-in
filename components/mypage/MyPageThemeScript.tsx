"use client";

// Applies My Page's saved (or system) theme before first paint so a dark-mode employee never sees a flash of
// light. Only sets `data-mp-theme` on <html>; the styling is scoped to .mp (see app/my-page/mypage.css).
// Toggled in components/mypage/MyPageThemeToggle.tsx. Same server/client script trick as
// components/ThemeInitScript.tsx (React 19 warns about executable <script> rendered on the client).
const THEME_INIT = `(function(){try{var t=localStorage.getItem("mp_theme");if(t!=="light"&&t!=="dark"){t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}document.documentElement.setAttribute("data-mp-theme",t)}catch(e){}})()`;

export default function MyPageThemeScript() {
  return (
    <script
      id="mp-theme-init"
      type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: THEME_INIT }}
    />
  );
}
