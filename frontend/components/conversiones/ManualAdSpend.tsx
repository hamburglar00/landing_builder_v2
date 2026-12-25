"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import CustomSelect from "@/components/ui/CustomSelect";
import {
  spendMoney, spendPeriod, spendCents, summarizeSpend, validSpendInput,
  type SpendSource, type SpendFilters, type SpendChannel, type SpendCurrency,
  type SpendChange, type SpendData, type SpendRow,
} from "@/lib/manualAdSpend";

const field = "w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-base text-zinc-100 sm:text-xs";
const secondary = "min-h-11 rounded-lg border border-zinc-700 px-3 py-2 font-bold text-zinc-200 hover:bg-zinc-800 disabled:opacity-50 sm:min-h-9";
const dateText = (iso: string) => iso.split("-").reverse().join("/");
type Period = NonNullable<ReturnType<typeof spendPeriod>>;

export function useManualSpend(
  source: SpendSource | undefined, filters: SpendFilters | undefined,
  channel: SpendChannel, currency: SpendCurrency, range?: { start: Date; end: Date } | null,
) {
  const start = range?.start.getTime(), end = range?.end.getTime();
  const period = useMemo(() => spendPeriod(start != null && end != null ? { start: new Date(start), end: new Date(end) } : null), [start, end]);
  const query = useMemo(() => period && { channel, currency, from: period.previousFrom, to: period.to }, [channel, currency, period]);
  const key = JSON.stringify([source?.scope, query]);
  const [result, setResult] = useState<{ key: string; data?: SpendData }>();
  const [version, refresh] = useState(0);
  const [notice, setNotice] = useState<{ key: string; message: string }>();
  useEffect(() => {
    if (!query || !source) return;
    let current = true;
    source.load(query).then(data => { if (current) setResult({ key, data }); })
      .catch(() => { if (current) setResult({ key }); });
    return () => { current = false; };
  }, [key, source, query, version]);
  const loaded = result?.key === key;
  const data = loaded ? result.data : undefined;
  const summary = useMemo(() => data && period && filters ? summarizeSpend(data, period, filters) : null, [data, period, filters]);
  const reload = (message = "") => { setResult(undefined); setNotice({ key, message }); refresh(previous => previous + 1); };
  return { summary, key, query, source, period, loaded, data, reload, filters, message: notice?.key === key ? notice.message : "" };
}

type SpendState = ReturnType<typeof useManualSpend>;

export function ManualAdSpend({ state, registrations, firstBuyers, recovered, firstRevenue, totalRevenue }: {
  state: SpendState;
  registrations: number | null;
  firstBuyers: number;
  recovered: number;
  firstRevenue: number;
  totalRevenue: number;
}) {
  const { data, period, loaded, summary, source, query, filters } = state;
  if (!period || !query) return <p className="mt-4 text-xs text-zinc-400">Elegí un período de hasta 366 días para registrar y comparar inversión.</p>;
  if (!source || !filters) return null;
  if (!loaded) return <p role="status" className="mt-4 text-xs text-zinc-400">Consultando inversión…</p>;
  if (!data || !summary) return <div role="alert" className="mt-4 text-xs text-zinc-300">{state.message} No pudimos consultar la inversión. <button type="button" className={secondary} onClick={() => state.reload()}>Reintentar</button></div>;
  const format = (amount: number) => spendMoney(amount, query.currency);
  const cost = (count: number | null) => {
    const ratio = summary.cost(count);
    return ratio === null ? "—" : format(ratio);
  };
  const landings = [...summary.visible]
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
  const names = new Map(landings.map(l => [l.id, l.name]));
  return <section className="mt-4 space-y-3 rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 text-xs text-zinc-300">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="font-bold text-zinc-100">Inversión publicitaria</h4>
      <button type="button" className={secondary} onClick={() => state.reload()}>Actualizar inversión</button>
    </div>
    {state.message && <p role="status" className="text-emerald-300">{state.message}</p>}
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <div>Importe gastado<strong className="mt-1 block text-base text-zinc-100">{summary.current.length ? format(summary.money) : "Sin registros"}</strong></div>
      <div>Período anterior · {dateText(period.previousFrom)} – {dateText(period.previousTo)}<strong className="mt-1 block text-base">{summary.previousRows ? format(summary.previousMoney) : "Sin registros"}</strong></div>
      <div>Costo por registro<strong className="mt-1 block text-base">{cost(registrations)}</strong></div>
      <div>Costo por jugador con primera carga<strong className="mt-1 block text-base">{cost(firstBuyers)}</strong></div>
      <div>Primeras cargas<strong className="mt-1 block text-base">{format(firstRevenue)}</strong></div>
      <div>Recargas<strong className="mt-1 block text-base">{format(totalRevenue - firstRevenue)}</strong></div>
      <div>Jugadores recuperados<strong className="mt-1 block text-base">{recovered}</strong></div>
      <div>Costo por recuperado<strong className="mt-1 block text-base">{cost(recovered)}</strong></div>
    </div>
    <p className="text-zinc-400">Recuperados con evidencia en el historial visible de una carga anterior en otro recorrido de la misma cuenta.</p>
    {filters.unsupported
      ? <p role="status" className="text-amber-300">La inversión se filtra por canal, período, landing y campaña. Quitá los filtros adicionales para calcular costos y ROAS.</p>
      : summary.current.length > 0 && !summary.complete && summary.money === 0
        ? <p role="status" className="text-amber-300">Faltan días por registrar. Para mostrar un costo de cero, completá la inversión de cada landing del período.</p>
        : <p className="text-zinc-400">Los costos y el ROAS usan solo la inversión registrada. Si faltan días, son parciales. El gasto sin campaña se suma a la landing.</p>}
    <SpendEditor data={{ ...data, landings }} period={period} state={state} initialCampaign={filters.campaigns.length === 1 ? filters.campaigns[0] : ""}
      names={names} />
  </section>;
}

function SpendEditor({ state, period, data, initialCampaign, names }: {
  state: SpendState; period: Period; data: SpendData; initialCampaign: string; names: Map<string, string>;
}) {
  const { query, source, summary } = state;
  const [landing, setLanding] = useState(data.landings[0]?.id ?? "");
  const [day, setDay] = useState(period.to);
  const [campaign, setCampaign] = useState(initialCampaign);
  const [advertiser, setAdvertiser] = useState(data.advertiser ?? "");
  const [amount, setAmount] = useState("");
  const [rate, setRate] = useState("");
  const [usd, setUsd] = useState(false);
  const [notes, setNotes] = useState("");
  const [editing, setEditing] = useState<SpendRow>();
  const [removing, setRemoving] = useState<string>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [visible, setVisible] = useState(10);
  if (!source || !query || !summary) return null;
  const local = query.currency;
  const selected = names.has(landing) ? landing : "";
  const missing = selected ? summary.missingDays(selected) : [];
  const input = { landing_id: selected, day, campaign: campaign.trim(), advertiser: advertiser.trim(), notes: notes.trim(),
    currency: usd ? "USD" as const : local, amount: decimal(amount, 2), exchange_rate: usd ? decimal(rate, 6) : 1 };
  const valid = validSpendInput(input, local) && day >= period.from && day <= period.to;
  const edit = (row?: SpendRow) => {
    setEditing(row); setLanding(row?.landing_id ?? data.landings[0]?.id ?? ""); setDay(row?.day ?? period.to);
    setCampaign(row?.campaign ?? initialCampaign); setAdvertiser(row?.advertiser ?? data.advertiser ?? "");
    setAmount(row ? String(row.amount) : ""); setRate(row?.currency === "USD" ? String(row.exchange_rate) : "");
    setUsd(row?.currency === "USD"); setNotes(row?.notes ?? ""); setError(""); setRemoving(undefined);
  };
  const save = async (change: SpendChange) => {
    if (saving.current) return;
    saving.current = true; setBusy(true); setError("");
    try {
      await source.change(query, change);
      state.reload(change.action === "delete" ? "Inversión eliminada." : "Inversión guardada.");
    } catch (failure) {
      setError((failure as Error)?.message === "duplicate"
        ? "Ya hay una inversión para ese día, landing, campaña y publicista. Editá la fila existente."
        : "No pudimos guardar el cambio. Verificá los datos y actualizá la inversión antes de reintentar.");
    } finally { saving.current = false; setBusy(false); }
  };
  return <details className="space-y-3">
    <summary className="cursor-pointer py-2 font-bold text-emerald-300">Registrar y revisar inversión · {summary.current.length} filas</summary>
    {data.landings.length === 0 ? <p>No hay landings disponibles para esta selección.</p> :
      <form className="space-y-3" onSubmit={e => {
        e.preventDefault();
        if (!valid) { setError("Revisá el importe y el día. Usá hasta dos decimales para el importe y seis para la cotización, sin separador de miles."); return; }
        if (state.filters?.campaigns.length && !state.filters.campaigns.includes(input.campaign)) { setError("Ingresá una de las campañas seleccionadas o quitá el filtro."); return; }
        void save(editing ? { action: "update", id: editing.id, revision: editing.revision, input } : { action: "insert", input });
      }}>
        <fieldset disabled={busy} className="grid min-w-0 items-end gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <CustomSelect id="spend-landing" label="Landing" value={selected} options={data.landings.map(l => ({ value: l.id, label: l.name }))} onChange={setLanding} />
          <label>Día<input className={field} type="date" required min={period.from} max={period.to} value={day} onChange={e => setDay(e.target.value)} /></label>
          <CustomSelect id="spend-currency" label="Moneda del gasto" value={usd ? "USD" : local} options={[local, "USD"].map(value => ({ value, label: value }))} onChange={v => setUsd(v === "USD")} />
          <label className="font-bold">Importe gastado ({input.currency})<input className={field + " font-bold"} inputMode="decimal" required placeholder="0,00" value={amount} onChange={e => setAmount(e.target.value)} /></label>
          {usd && <label>Cotización del día ({local} por USD)<input className={field} required inputMode="decimal" value={rate} onChange={e => setRate(e.target.value)} /></label>}
          <label>Campaña (opcional)<input className={field} maxLength={120} placeholder="Nombre exacto de campaña" value={campaign} onChange={e => setCampaign(e.target.value)}/></label>
          <label>Publicista (opcional)<input className={field} maxLength={100} readOnly={Boolean(data.advertiser)} value={advertiser} onChange={e => setAdvertiser(e.target.value)} /></label>
          <label>Notas (opcional)<input className={field} maxLength={500} value={notes} onChange={e => setNotes(e.target.value)} /></label>
        </fieldset>
        {usd && valid && <p>Total en moneda del informe · {spendMoney(spendCents(input) / 100, local)}</p>}
        {missing.length > 0 && <details className="text-amber-300"><summary className="cursor-pointer">{missing.length} días sin inversión registrada en {names.get(selected)}</summary>
          <div className="mt-2 flex flex-wrap gap-2">{missing.map(d => <button key={d} type="button" disabled={busy} className={secondary} onClick={() => setDay(d)}>{dateText(d)}</button>)}</div></details>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={busy || !selected} aria-busy={busy} className="min-h-11 rounded-lg bg-emerald-400 px-4 py-2 font-bold text-zinc-950 hover:bg-emerald-300 disabled:opacity-50 sm:min-h-9">{busy ? "Guardando…" : editing ? "Guardar cambios" : "Registrar inversión"}</button>
          {editing && <button type="button" className={secondary} disabled={busy} onClick={() => edit()}>Cancelar</button>}
        </div>
      </form>}
    {error && <p role="alert" className="text-red-400">{error}</p>}
    {!!summary.advertisers.size && <div className="overflow-x-auto">
      <table className="w-full text-left"><caption className="py-2 text-left font-bold">Inversión por publicista</caption>
        <thead><tr><th>Publicista</th><th>Período actual</th><th>Período anterior</th></tr></thead>
        <tbody>{Array.from(summary.advertisers, ([label, values]) => <tr key={label}>
          <td className="break-all py-1">{label || "Sin asignar"}</td><td>{spendMoney(values.current / 100, local)}</td><td>{spendMoney(values.previous / 100, local)}</td>
        </tr>)}</tbody>
      </table>
    </div>}
    {summary.current.length > 0 && <div className="overflow-x-auto">
      <table className="w-full text-left"><caption className="py-2 text-left font-bold">Inversión del período</caption>
        <thead><tr><th>Día · Landing</th><th>Campaña · Publicista</th><th>Importe</th><th>Acciones</th></tr></thead>
        <tbody>{summary.current.slice(0, visible).map(row => <tr key={row.id} className="border-t border-zinc-800">
          <td className="min-w-36 break-all py-2">{dateText(row.day)} · {names.get(row.landing_id) ?? "Landing archivada"}</td>
          <td className="min-w-36 break-all">{row.campaign || "Sin campaña"} · {(row.advertiserLabel ?? row.advertiser) || "Sin asignar"}{row.notes && <p className="text-zinc-400">{row.notes}</p>}</td>
          <td className="min-w-32">{spendMoney(row.amount, row.currency)}{row.currency === "USD" && <p>× {row.exchange_rate} = {spendMoney(spendCents(row) / 100, local)}</p>}</td>
          <td className="min-w-48">
            {removing === row.id ? <>
              <p>¿Eliminar esta inversión?</p>
              <button type="button" className={secondary} disabled={busy} onClick={() => setRemoving(undefined)}>Cancelar</button>
              <button type="button" className={secondary} disabled={busy} onClick={() => void save({ action: "delete", id: row.id, revision: row.revision })}>Sí, eliminar</button>
            </> : <>
              <button type="button" className={secondary} disabled={busy || !names.has(row.landing_id)} onClick={() => edit(row)}>Editar</button>
              <button type="button" className={secondary} disabled={busy} onClick={() => setRemoving(row.id)}>Eliminar</button>
            </>}
          </td>
        </tr>)}</tbody>
      </table>
      {visible < summary.current.length && <button type="button" className={secondary} onClick={() => setVisible(v => v + 10)}>Ver más</button>}
    </div>}
  </details>;
}

function decimal(text: string, precision: number) {
  const normalized = text.trim().replace(",", ".");
  return /^\d+(?:\.\d+)?$/.test(normalized) && (normalized.split(".")[1]?.length ?? 0) <= precision ? Number(normalized) : NaN;
}
