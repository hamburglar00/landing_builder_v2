"use client";

import { useSyncExternalStore, type ReactNode } from "react";

const desktopQuery = "(min-width: 80rem)";

function subscribe(onChange: () => void) {
  const media = window.matchMedia(desktopQuery);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function isDesktop() {
  return window.matchMedia(desktopQuery).matches;
}

export function LandingEditorPane({ as: Pane = "div", label, className, independent = true, children }: {
  as?: "div" | "aside";
  label: string;
  className: string;
  independent?: boolean;
  children: ReactNode;
}) {
  const desktop = useSyncExternalStore(subscribe, isDesktop, () => false);
  return (
    <Pane
      role={Pane === "div" ? "region" : undefined}
      aria-label={label}
      tabIndex={desktop && independent ? 0 : undefined}
      className={`${className}${independent ? " xl:overflow-y-auto xl:overscroll-y-contain" : ""}`}
    >
      {children}
    </Pane>
  );
}
