"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import styles from "./MetaPurchaseDeliveryHistory.module.css";

type Delivery = {
  id: number;
  landing_label: string | null;
  operation_reference: string | null;
  event_id: string;
  amount: number | null;
  currency: string | null;
  purchase_type: "first" | "repeat" | null;
  status: "sent" | "failed";
  meta_response: { events_received?: number; error_code?: number; error_subcode?: number; trace_id?: string };
  created_at: string;
};
const date = new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "short" });
const amount = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 20, useGrouping: true });

export function MetaPurchaseDeliveryHistory({ userId }: { userId: string }) {
  const [state, setState] = useState<{ loading: boolean; error: boolean; rows?: Delivery[] }>({ loading: false, error: false });
  async function load() {
    setState(previous => ({ ...previous, loading: true, error: false }));
    const { data, error } = await supabase.from("meta_purchase_delivery_history")
      .select("id,landing_label,operation_reference,event_id,amount,currency,purchase_type,status,meta_response,created_at")
      .eq("user_id", userId).order("created_at", { ascending: false }).limit(50);
    setState({ loading: false, error: Boolean(error), rows: (data ?? []) as Delivery[] });
  }
  return <details className={styles.history} onToggle={event => {
    if (event.currentTarget.open && !state.loading && !state.rows) void load();
  }}>
    <summary className={styles.summary}>
      <svg aria-hidden="true" className={styles.historyIcon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 11a9 9 0 1 1 2.8 7.6M3 5v6h6M12 7v5l3.5 2" />
      </svg>
      <span>Historial de envíos de compras</span>
      <svg aria-hidden="true" className={styles.chevron} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="m5 8 5 5 5-5" /></svg>
    </summary>
    <div className={styles.content}>
      <div className={styles.toolbar}>
        <span>Últimos 50 envíos a Meta</span>
        <button className="ui-button ui-button-secondary" type="button" disabled={state.loading} onClick={() => void load()}>
          Actualizar
        </button>
      </div>
      {state.loading && <p role="status" className={styles.message}>Consultando envíos…</p>}
      {state.error && <p role="alert" className={styles.message}>No se pudo cargar el historial.</p>}
      {state.rows?.length ? <table role="table" aria-label="Envíos de compras a Meta" className={styles.table}>
        <thead role="rowgroup"><tr role="row">
          {["Landing y fecha", "Importe", "Operación", "Respuesta de Meta"].map(title =>
            <th key={title} role="columnheader" scope="col">{title}</th>)}
        </tr></thead>
        <tbody role="rowgroup">{state.rows.map(row => <tr key={row.id} role="row">
          <td role="cell" className={styles.landing}>
            <strong>{row.landing_label || "—"}</strong>
            <time className={styles.secondary} dateTime={row.created_at}>{date.format(new Date(row.created_at))}</time>
          </td>
          <td role="cell" className={styles.amount}>
            <strong>{row.amount == null ? "—" : amount.format(row.amount)} {row.currency}</strong>
            <span className={styles.secondary}>{row.purchase_type === "repeat" ? "Recompra" : row.purchase_type === "first" ? "Primera compra" : "—"}</span>
          </td>
          <td role="cell" className={styles.operation}>
            <span className={styles.mobileLabel} aria-hidden="true">Operación </span>
            <span>{row.operation_reference || "—"}</span>
            <span className={styles.secondary}>Evento <code>{row.event_id}</code></span>
          </td>
          <td role="cell" className={styles.response}>
            <span className={row.status === "sent" ? styles.accepted : styles.failed}>{row.status === "sent" ? "Aceptado" : "Fallido"}</span>
            {row.meta_response.error_code != null && <span className={styles.secondary}>Error {row.meta_response.error_code}</span>}
            {row.meta_response.trace_id && <span className={styles.secondary}>Traza <code>{row.meta_response.trace_id}</code></span>}
          </td>
        </tr>)}</tbody>
      </table> : !state.loading && state.rows && !state.error && <p className={styles.message}>Todavía no hay envíos registrados.</p>}
    </div>
  </details>;
}
