import { columnLabel, columnTooltip, type ConversionColumnKey } from "./conversionPageShared";
import { conversionMilestones, isMilestoneColumn, milestoneColumns, milestonePayloadColumns } from "./conversionMilestones";

export function ConversionColumnCheckbox({ column, checked, onChange, label, description }: {
  column: ConversionColumnKey;
  checked: boolean;
  onChange: () => void;
  label?: string;
  description?: string;
}) {
  const note = description ?? (columnTooltip(column, "technical") + (isMilestoneColumn(column) ? " Incluye la columna contigua del evento de Meta asociado." : ""));
  return <label title={note} className="flex cursor-help items-center gap-2 rounded border border-zinc-800 bg-zinc-900/40 px-2 py-1.5 text-[11px] text-zinc-300">
    <input type="checkbox" checked={checked} onChange={onChange}
      className="h-3.5 w-3.5 shrink-0 rounded border-zinc-700 bg-zinc-900" />
    <span className={label ? "min-w-0 break-words" : "min-w-0 break-words font-mono"}>{label ?? columnLabel(column, "technical")}</span>
    <span className="sr-only">{note}</span>
  </label>;
}

export function ConversionMilestonePayloadPermissions({ enabled, onToggle }: {
  enabled: ReadonlySet<ConversionColumnKey>;
  onToggle: (column: ConversionColumnKey) => void;
}) {
  return <fieldset className="mt-4">
    <legend className="mb-2 text-xs font-semibold text-zinc-200">JSON de hitos en Vista técnica</legend>
    <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
      {milestoneColumns.map(milestone => {
        const column = milestonePayloadColumns[milestone];
        if (!column) return null;
        const { label } = conversionMilestones[milestone];
        return <ConversionColumnCheckbox key={column} column={column} label={label}
          description={`Permite consultar el JSON guardado de ${label} y su detalle disponible.`}
          checked={enabled.has(column)} onChange={() => onToggle(column)} />;
      })}
    </div>
  </fieldset>;
}
