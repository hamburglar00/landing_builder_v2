import { columnLabel, columnTooltip, type ConversionColumnKey } from "./conversionPageShared";
import { isMilestoneColumn } from "./conversionMilestones";

export function ConversionColumnCheckbox({ column, checked, onChange }: {
  column: ConversionColumnKey;
  checked: boolean;
  onChange: () => void;
}) {
  const note = columnTooltip(column, "technical") + (isMilestoneColumn(column) ? " Incluye la columna contigua del evento de Meta asociado." : "");
  return <label title={note} className="flex cursor-help items-center gap-2 rounded border border-zinc-800 bg-zinc-900/40 px-2 py-1.5 text-[11px] text-zinc-300">
    <input type="checkbox" checked={checked} onChange={onChange}
      className="h-3.5 w-3.5 shrink-0 rounded border-zinc-700 bg-zinc-900" />
    <span className="min-w-0 break-words font-mono">{columnLabel(column, "technical")}</span>
    <span className="sr-only">{note}</span>
  </label>;
}
