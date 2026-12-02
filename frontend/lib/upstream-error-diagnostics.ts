const BODY_LIMIT = 8_192;
const BODY_TIMEOUT_MS = 500;
const DIAGNOSTIC_KEYS = ["status", "statusCode", "code", "errorCode", "type", "title", "message", "errorMessage", "error_description", "description", "reason", "detail", "error", "errors"];

type Diagnostic = string | number | boolean | Diagnostic[] | { [key: string]: Diagnostic };

function safeMessage(value: string): string {
  return value
    .replace(/\b(?:https?:\/\/|www\.)[^\s<>"']+/gi, "[url]")
    .replace(/\b(?:bearer|basic)\s+\S+/gi, "[authorization]")
    .replace(/["']?\b(?:pass(?:word|wd)?|contrase(?:ñ|n)a|clave|user(?:name)?|player(?:_?id)?|cookie|authorization|[\w-]*(?:token|secret|ticket|key)|cb[uv]|alias|cuit|dni|phone|email)["']?\s*[=:]\s*(?:"[^"]*"|'[^']*'|[^\s,;<>]+)/gi, "[redacted]")
    .replace(/[\w.%+-]+@[\w.-]+\.[a-z]{2,}/gi, "[email]")
    .replace(/(?:\+?\d[\d ().-]{6,}\d)/g, "[number]")
    .replace(/\b[A-Za-z0-9_./+\-=]{24,}\b/g, "[opaque]")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .trim().slice(0, 320);
}

export function diagnosticBody(value: unknown, depth = 0): Diagnostic | undefined {
  if (depth > 3) return;
  if (typeof value === "string") return safeMessage(value) || undefined;
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) {
    const entries = value.slice(0, 4).map(item => diagnosticBody(item, depth + 1)).filter(item => item !== undefined);
    return entries.length ? entries : undefined;
  }
  if (!value || typeof value !== "object") return;
  const record = value as Record<string, unknown>;
  const fields = Object.fromEntries(DIAGNOSTIC_KEYS.flatMap(key => {
    if (!Object.hasOwn(record, key)) return [];
    const field = diagnosticBody(record[key], depth + 1);
    return field === undefined ? [] : [[key, field]];
  }));
  return Object.keys(fields).length ? fields : undefined;
}

export async function readErrorBody(response: Response) {
  if (!response.body) return { bodyState: "empty" };
  const contentType = response.headers.get("content-type") ?? "";
  if (!/(?:[/+]json|text\/(?:html|plain))/i.test(contentType)) return { bodyState: "unsupported_type" };
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    reader = response.clone().body?.getReader();
    if (!reader) return { bodyState: "empty" };
    const timeout = new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), BODY_TIMEOUT_MS); });
    const decoder = new TextDecoder();
    let bytes = 0;
    let text = "";
    for (;;) {
      const chunk = await Promise.race([reader.read(), timeout]);
      if (!chunk) return { bodyState: "timeout" };
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > BODY_LIMIT) return { bodyState: "too_large" };
      text += decoder.decode(chunk.value, { stream: true });
    }
    text += decoder.decode();
    if (!text.trim()) return { bodyState: "empty" };
    if (/[/+]json/i.test(contentType)) {
      const body = diagnosticBody(JSON.parse(text));
      return body === undefined ? { bodyState: "no_diagnostic_fields" } : { body, bodyState: "captured" };
    }
    // HTML may include session-bearing script, form fields and private page content.
    const message = /text\/html/i.test(contentType)
      ? /<(title|h1)(?:\s[^>]*)?>\s*([^<]+)<\/\1>/i.exec(text)?.[2] ?? ""
      : text;
    const body = safeMessage(message);
    return body ? { body, bodyState: "captured" } : { bodyState: "no_diagnostic_fields" };
  } catch {
    return { bodyState: "unreadable" };
  } finally {
    clearTimeout(timer);
    // A clone's cancellation can wait for the original branch to be consumed.
    void reader?.cancel().catch(() => undefined);
  }
}

export function logUpstreamDiagnostic(source: string, operation: string, status: number, payload: unknown) {
  const body = diagnosticBody(payload);
  console.warn(JSON.stringify({
    source, operation, status, body,
    bodyState: body === undefined ? "no_diagnostic_fields" : "captured",
  }));
}

export async function logUpstreamResponse(source: string, operation: string, response: Response) {
  console.warn(JSON.stringify({ source, operation, status: response.status, ...await readErrorBody(response) }));
}
