"use client";

import { EXPERIMENTS } from "@/lib/landing/entryExperiments";
import { useId } from "react";
import { ToggleSwitch } from "./LandingEditorForm";

export function EntryExperimentCard({ mask = 0, onChange }: {
  mask?: number;
  onChange(mask: number): void;
}) {
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className="ui-card overflow-hidden">
      <header className="border-b border-[var(--color-border)] bg-[var(--color-bg-3)] px-4 py-3.5">
        <h3 id={headingId} className="text-sm font-semibold text-zinc-100">Pruebas A/B</h3>
        <p className="mt-1 max-w-xl text-xs leading-relaxed text-zinc-400">
          Cada opción activa se prueba en la mitad de los visitantes. La combinación se conserva en ese navegador.
        </p>
      </header>
      <div className="grid gap-2 p-3 sm:p-4">
        {EXPERIMENTS.map(([bit, label]) => {
          const checked = Boolean(mask & bit);
          return (
            <div key={bit} data-selected={checked}
              className="ui-choice-surface flex min-h-11 items-center justify-between gap-3 rounded-lg border px-3 py-2">
              <span className="min-w-0 text-sm font-medium text-zinc-200">{label}</span>
              <div className="shrink-0">
                <ToggleSwitch
                  checked={checked}
                  label={label}
                  onChange={enabled => onChange(enabled ? mask | bit : mask & ~bit)}
                />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
