"use client";

import { EXPERIMENTS } from "@/lib/landing/entryExperiments";
import { ToggleSwitch } from "./LandingEditorForm";

export function EntryExperimentCard({ mask = 0, onChange }: {
  mask?: number;
  onChange(mask: number): void;
}) {
  return (
    <section className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
      <h3 className="text-sm font-semibold text-zinc-200">Pruebas A/B</h3>
      <p className="text-sm text-zinc-400">
        Cada opción activa se prueba en la mitad de los visitantes. La combinación se conserva en este navegador.
      </p>
      {EXPERIMENTS.map(([bit, label]) => (
        <div key={bit} className="flex items-center justify-between gap-4 text-sm">
          <span>{label}</span>
          <ToggleSwitch
            checked={Boolean(mask & bit)}
            label={label}
            onChange={enabled => onChange(enabled ? mask | bit : mask & ~bit)}
          />
        </div>
      ))}
    </section>
  );
}
