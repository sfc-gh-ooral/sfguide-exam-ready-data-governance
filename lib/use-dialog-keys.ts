"use client";

import { useEffect, useRef } from "react";

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select,textarea,[tabindex]:not([tabindex="-1"])';

/** While `open`: Escape calls `close`, Tab/Shift+Tab wrap inside the topmost dialog, focus moves into it, and focus returns to the opener on close. */
export function useDialogKeys(open: boolean, close: () => void) {
  const closeRef = useRef(close);
  useEffect(() => { closeRef.current = close; });
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    const topDialog = () => {
      const dialogs = document.querySelectorAll<HTMLElement>('[role="dialog"]');
      return dialogs[dialogs.length - 1] as HTMLElement | undefined;
    };
    const focusables = (d: HTMLElement) => Array.from(d.querySelectorAll<HTMLElement>(FOCUSABLE));
    const raf = requestAnimationFrame(() => {
      const d = topDialog();
      if (!d || d.contains(document.activeElement)) return;
      const items = focusables(d);
      if (items.length) items[0].focus();
      else { if (!d.hasAttribute("tabindex")) d.tabIndex = -1; d.focus(); }
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { closeRef.current(); return; }
      if (e.key !== "Tab") return;
      const d = topDialog();
      if (!d) return;
      const items = focusables(d);
      if (!items.length) {
        e.preventDefault();
        if (!d.hasAttribute("tabindex")) d.tabIndex = -1;
        d.focus();
        return;
      }
      const first = items[0], last = items[items.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (!active || !d.contains(active)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
      else if (e.shiftKey && (active === first || active === d)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKey);
      opener?.focus?.();
    };
  }, [open]);
}
