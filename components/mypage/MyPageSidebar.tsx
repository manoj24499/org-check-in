"use client";

import { useEffect, useRef, useState } from "react";
import { signOutEmployee } from "@/lib/employeeSession";
import { CalendarDays, ChartPie, Clock, Home, LogOut } from "lucide-react";
import { Wordmark } from "@/components/Logo";
import ChangePinButton from "@/components/ChangePinButton";
import MyPageThemeToggle from "@/components/mypage/MyPageThemeToggle";

const LINKS = [
  { id: "today", label: "Today", anim: "hop", Icon: Home },
  { id: "insights", label: "Hours & Overtime", short: "Hours", anim: "tick", Icon: Clock },
  { id: "workspace", label: "Calendar & Requests", short: "Calendar", anim: "flip", Icon: CalendarDays },
  { id: "leave", label: "Leave Balances", short: "Leave", anim: "spin", Icon: ChartPie },
] as const;

export default function MyPageSidebar({ name, initials, employeeCode }: { name: string; initials: string; employeeCode: string }) {
  const [active, setActive] = useState<string>(LINKS[0].id);
  // While a click is scrolling the page, the scroll watcher must not move the highlight (it would flicker through
  // every section on the way).
  const locked = useRef(false);
  const unlockTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Highlights the section you're reading: the last one whose top has passed a line 35% down the screen. A section
  // at the very end of the page (Leave Balances) can never scroll that high, so once the page is scrolled to the
  // bottom the last section wins instead.
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      if (locked.current) return;
      const present = LINKS.map((l) => ({ id: l.id, el: document.getElementById(l.id) })).filter((x): x is { id: (typeof LINKS)[number]["id"]; el: HTMLElement } => Boolean(x.el));
      if (present.length === 0) return;
      const line = window.innerHeight * 0.35;
      let current: string = present[0]!.id;
      for (const { id, el } of present) if (el.getBoundingClientRect().top <= line) current = id;
      const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      if (atBottom && window.scrollY > 0) current = present[present.length - 1]!.id;
      setActive(current);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  // A button that scrolls, not an `#anchor` link: nothing here should ever navigate or reload the page.
  function go(id: string) {
    setActive(id);
    locked.current = true;
    if (unlockTimer.current) clearTimeout(unlockTimer.current);
    // Release once the smooth scroll has stopped (no scroll event for 150 ms). The clicked section stays highlighted
    // until the person scrolls again, even where the page couldn't scroll it all the way to the top.
    const release = () => {
      if (unlockTimer.current) clearTimeout(unlockTimer.current);
      unlockTimer.current = setTimeout(() => {
        window.removeEventListener("scroll", release);
        locked.current = false;
      }, 150);
    };
    window.addEventListener("scroll", release, { passive: true });
    release();
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <div className="side-wrap">
      <aside className="side" aria-label="Sidebar">
        <div className="side-brand">
<<<<<<< HEAD
          <Logo variant="static" size={22} className="text-foreground" />
          <span>Trawos</span>
=======
          <Wordmark height={28} className="text-foreground" />
>>>>>>> 9ada87acb60fb98eb32db8f044d47fd837d1c3f5
        </div>

        <div className="side-profile">
          <span className="side-avatar">{initials}</span>
          <div style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
            <span style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{name}</span>
            <span className="sub">{employeeCode}</span>
          </div>
        </div>

        <nav className="side-nav" aria-label="Primary">
          <span className="side-heading">Menu</span>
          {LINKS.map((l) => (
            <button
              key={l.id}
              type="button"
              className={`side-link${active === l.id ? " side-on" : ""}`}
              aria-current={active === l.id ? "true" : undefined}
              onClick={() => go(l.id)}
            >
              <span className={`ico ico-${l.anim}`}>
                <l.Icon size={19} strokeWidth={1.9} aria-hidden />
              </span>
              <span className="lbl">{l.label}</span>
              <span className="lbl-short">{"short" in l ? l.short : l.label}</span>
            </button>
          ))}
        </nav>

        <div className="side-foot">
          <span className="side-heading">Account</span>
          <ChangePinButton variant="side" />
          <MyPageThemeToggle />
          <button type="button" className="side-link" onClick={() => void signOutEmployee().finally(() => window.location.assign("/login/employee"))}>
            <span className="ico ico-nudge">
              <LogOut size={19} strokeWidth={1.9} aria-hidden />
            </span>
            <span className="lbl">Sign Out</span>
          </button>
        </div>
      </aside>
    </div>
  );
}
