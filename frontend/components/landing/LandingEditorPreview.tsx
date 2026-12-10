"use client";

import type { ReactNode } from "react";
import type { LandingThemeConfig } from "@/lib/landing/types";
import { LandingPreview } from "./LandingPreview";
import { EditorPreviewFrame } from "./EditorPreviewFrame";
import { LandingEditorPane } from "./LandingEditorPane";

/** Shared by the client and administrator editors. */
export function LandingEditorPreview({ config, children }: { config: LandingThemeConfig; children: ReactNode }) {
  const help = "La vista previa es aproximada. Para una vista certera, abrí el enlace de la landing.";

  return (
    <LandingEditorPane as="aside" label="Vista previa y gerencias asignadas" className="my-8 w-full min-w-0 max-w-[380px] xl:my-0 xl:pb-4">
      <section aria-label="Vista previa" className="xl:overflow-hidden xl:rounded-2xl xl:border xl:border-[var(--color-border)] xl:bg-[rgba(11,15,21,0.72)] xl:shadow-[var(--shadow-card)]">
        <div className="mb-3 flex items-center justify-between xl:mb-0 xl:px-3 xl:py-3">
          <p className="text-xs font-medium text-zinc-500 xl:font-semibold xl:text-[var(--color-text)]">Vista previa</p>
          <span className="hidden xl:block"><span className="ui-badge">En vivo</span></span>
        </div>
        <div aria-label="Contenido de la vista previa" className="xl:px-3 xl:pb-5">
          <div className="xl:overflow-hidden xl:rounded-xl xl:border xl:border-[var(--color-border-subtle)]">
            {config.template === "template9" || config.template === "template10" ? <LandingPreview config={config} /> : (
              <EditorPreviewFrame><LandingPreview config={config} /></EditorPreviewFrame>
            )}
          </div>
          <p className="mt-3 text-[11px] leading-4 text-[var(--color-text-disabled)]">{help}</p>
        </div>
      </section>
      {children}
    </LandingEditorPane>
  );
}
