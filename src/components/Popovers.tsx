"use client";

import { useEffect } from "react";

// Quick-action popovers are plain <details class="qa">. This keeps only one open at a time,
// closes it on an outside click or Esc, and keeps the open one whole on the screen.
export function Popovers() {
  useEffect(() => {
    const closeAll = (except?: Element | null) =>
      document.querySelectorAll<HTMLDetailsElement>("details.qa[open]").forEach((d) => {
        if (d !== except) d.open = false;
      });
    // A pop-over hangs from its button, to the right or to the left of it. With the button near an edge (a narrow
    // window, the side column moved under the page) part of it fell outside the page and could not be read
    // (found 2026-12-11: «Llegó la PO · registrarla» was cut at the left). It is moved sideways just enough to be whole.
    const fit = (d: HTMLDetailsElement) => {
      const pop = d.querySelector<HTMLElement>(":scope > .qa-pop");
      if (!pop) return;
      pop.style.transform = "";
      // On phones it is a sheet fixed to the bottom, with its own margins.
      if (!d.open || getComputedStyle(pop).position !== "absolute") return;
      const r = pop.getBoundingClientRect();
      const page = (d.closest("main") ?? document.documentElement).getBoundingClientRect();
      const min = Math.max(0, page.left) + 8;
      const max = Math.min(document.documentElement.clientWidth, page.right) - 8;
      const dx = r.left < min ? min - r.left : r.right > max ? Math.max(min - r.left, max - r.right) : 0;
      if (Math.abs(dx) >= 1) pop.style.transform = `translateX(${Math.round(dx)}px)`;
    };
    const onToggle = (e: Event) => {
      const d = e.target as HTMLDetailsElement;
      if (d.matches?.("details.qa") && d.open) {
        closeAll(d);
        fit(d);
        setTimeout(() => d.querySelector<HTMLElement>("input:not([type=hidden]), select, button[type=submit]")?.focus(), 0);
      }
    };
    const onClick = (e: MouseEvent) => {
      const inside = (e.target as Element).closest?.("details.qa");
      closeAll(inside);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeAll();
    const onResize = () => document.querySelectorAll<HTMLDetailsElement>("details.qa[open]").forEach(fit);
    // One that the page opens by itself (a link that lands on it) never fires "toggle" here.
    onResize();
    document.addEventListener("toggle", onToggle, true);
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("toggle", onToggle, true);
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, []);
  return null;
}
