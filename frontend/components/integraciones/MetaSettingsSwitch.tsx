"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

export function HelpTooltip({ label, text }: { label: string; text: string }) {
  const tooltipId = useId();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ top: 0, left: 0, above: false });

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!buttonRef.current?.contains(event.target as Node) && !tipRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const closeOnScroll = () => setOpen(false);
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    window.addEventListener("scroll", closeOnScroll, true);
    window.addEventListener("resize", closeOnScroll);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
      window.removeEventListener("scroll", closeOnScroll, true);
      window.removeEventListener("resize", closeOnScroll);
    };
  }, [open]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={`Ayuda: ${label}`}
        aria-expanded={open}
        aria-describedby={open ? tooltipId : undefined}
        onClick={() => {
          if (!open && buttonRef.current) {
            const rect = buttonRef.current.getBoundingClientRect();
            setPosition({
              top: rect.top > 180 ? rect.top - 8 : rect.bottom + 8,
              left: Math.max(12, Math.min(rect.left, window.innerWidth - 308)),
              above: rect.top > 180,
            });
          }
          setOpen((value) => !value);
        }}
        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-zinc-600 text-[11px] font-semibold text-zinc-400 transition hover:border-cyan-500 hover:text-cyan-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400"
      >
        ?
      </button>
      {open && createPortal(
        <div
          id={tooltipId}
          ref={tipRef}
          role="tooltip"
          style={{ top: position.top, left: position.left, transform: position.above ? "translateY(-100%)" : undefined }}
          className="fixed z-[100] w-[min(296px,calc(100vw-24px))] rounded-lg border border-zinc-600 bg-zinc-800 px-3 py-2 text-xs leading-relaxed text-zinc-100 shadow-2xl"
        >
          {text}
        </div>,
        document.body,
      )}
    </>
  );
}

export function SettingsSwitch({
  checked,
  label,
  help,
  disabled,
  onChange,
}: {
  checked: boolean;
  label: string;
  help?: string;
  disabled?: boolean;
  onChange: () => void;
}) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-3 border-b border-zinc-800/60 py-2 last:border-b-0">
      <span className="min-w-0">
        <span className="flex items-center gap-1.5 text-xs font-medium text-zinc-200">
          <span>{label}</span>
          {help ? <HelpTooltip label={label} text={help} /> : null}
        </span>
      </span>
      <button
        type="button"
        role="switch"
        aria-label={label}
        aria-checked={checked}
        disabled={disabled}
        onClick={onChange}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition disabled:opacity-60 ${
          checked
            ? "border-emerald-500/60 bg-emerald-500/30"
            : "border-zinc-700 bg-zinc-800"
        }`}
      >
        <span
          className={`inline-block h-5 w-5 transform rounded-full bg-white transition ${
            checked ? "translate-x-5" : "translate-x-0.5"
          }`}
        />
      </button>
    </div>
  );
}
