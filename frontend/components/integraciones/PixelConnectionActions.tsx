"use client";

import { useEffect, useId, useRef, useState } from "react";
import { supabase } from "@/lib/supabaseClient";

type Credentials = { pixelConfigId: string; pixelId?: string } | { pixelId: string; token: string };

export function PixelConnectionActions({ credentials, saving, saveDisabled, onCancel, onSave }: {
  credentials: Credentials;
  saving: boolean;
  saveDisabled?: boolean;
  onCancel: () => void;
  onSave: () => void;
}) {
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [codeEntry, setCodeEntry] = useState<"automatic" | "optional" | "required">("automatic");
  const [testCode, setTestCode] = useState("");
  const codeId = useId();
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function testConnection() {
    if (request.current) return;
    const code = testCode.trim();
    if (codeEntry !== "automatic" && !code) {
      setResult({ ok: false, message: "Ingresá el código que aparece en Probar eventos de Meta." });
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setTesting(true);
    setResult(null);
    try {
      const { data } = await supabase.auth.getSession();
      if (controller.signal.aborted) return;
      if (!data.session?.access_token) {
        setResult({ ok: false, message: "Volvé a iniciar sesión para probar la conexión." });
        return;
      }
      const response = await fetch("/api/meta/connection", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session.access_token}` },
        body: JSON.stringify({ ...credentials, ...(code ? { testEventCode: code } : {}) }),
        signal: controller.signal,
      });
      const body = await response.json();
      if (controller.signal.aborted) return;
      if (body.code === "meta_test_code_required") setCodeEntry("required");
      setResult({ ok: response.ok && body.connected === true, message: body.message || "Meta no confirmó la conexión." });
    } catch {
      if (!controller.signal.aborted) setResult({ ok: false, message: "No pudimos comprobar la conexión. Volvé a intentar." });
    } finally {
      if (!controller.signal.aborted) {
        request.current = null;
        setTesting(false);
      }
    }
  }

  return <>
    {codeEntry !== "required" && <button type="button" disabled={saving || testing}
      aria-expanded={codeEntry === "optional"} aria-controls={codeEntry === "optional" ? codeId : undefined}
      onClick={() => {
        setCodeEntry(codeEntry === "automatic" ? "optional" : "automatic");
        setTestCode("");
        setResult(null);
      }}
      className="mb-2 text-xs font-semibold text-zinc-300 underline decoration-zinc-600 underline-offset-4 hover:text-zinc-100">
      Usar código de Meta (opcional)
    </button>}
    {codeEntry !== "automatic" && <label className="mb-2 block text-xs text-zinc-300">
      Código de Probar eventos de Meta
      <input id={codeId} name="meta-capi-test-event" value={testCode} maxLength={100} autoComplete="off" autoCapitalize="none" spellCheck={false}
        placeholder="Pegá el código del Administrador de eventos"
        disabled={testing} onChange={event => { setTestCode(event.target.value); setResult(null); }}
        onKeyDown={event => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing && !saving) {
            event.preventDefault();
            void testConnection();
          }
        }}
        className="mt-1 block h-9 w-full rounded-lg border border-zinc-700 px-3 text-sm" />
    </label>}
    {result && <p role={result.ok ? "status" : "alert"} className={`mb-3 rounded-lg border px-3 py-2 text-xs ${result.ok
      ? "border-emerald-700 bg-emerald-950 text-emerald-100" : "border-rose-700 bg-rose-950 text-rose-100"}`}>
      {result.message}
    </p>}
    <div className="flex flex-wrap justify-end gap-2">
      <button type="button" disabled={saving || testing} aria-busy={testing} onClick={() => void testConnection()}
        className="ui-button pixel-test-button mr-auto disabled:opacity-60">{testing ? "Probando…" : "Probar conexión"}</button>
      <button type="button" onClick={onCancel} className="ui-button pixel-cancel-button">Cancelar</button>
      <button type="button" disabled={saving || testing || saveDisabled} onClick={onSave}
        className="ui-button ui-button-primary disabled:opacity-60">{saving ? "Guardando…" : "Guardar"}</button>
    </div>
  </>;
}
