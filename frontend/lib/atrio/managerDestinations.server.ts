import { isSameOriginRequest } from "@/lib/http/sameOrigin";
import { templateChannel } from "../landing/channels";
export type DestinationClient = { id: string; user_id: string; workspace_currency: string; atrio_id: string; bot_directory?: unknown; directory_retired_at?: string | null };
export type DestinationLanding = { id: string; user_id: string; workspace_currency: string; config: unknown };
export type DestinationBackend = {
  authenticate(token: string): Promise<boolean>;
  clients(token: string, ids: string[]): Promise<DestinationClient[]>;
  landing(token: string, id: string): Promise<DestinationLanding | null>;
  workspaceClients(token: string, owner: string, workspace: string): Promise<DestinationClient[]>;
  call(action: "directory" | "configuration" | "configure" | "reset", input: object): Promise<unknown>;
  assign(token: string, landingId: string, clientIds: string[]): Promise<void>;
  cacheDirectory?(token: string, clients: DestinationClient[], result: unknown): Promise<boolean>;
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const providers = ["rey_de_ases", "ases_del_norte", "ganamos_net", "multi_skin"];
const json = (body: object, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function handleManagerDestinations(request: Request, backend: DestinationBackend) {
  try {
    if (request.method !== "POST") return json({ error: "Método no permitido." }, 405);
    if (!isSameOriginRequest(request)) return json({ error: "Origen no permitido." }, 403);
    const token = request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
    if (!token || !await backend.authenticate(token)) return json({ error: "Sesión no válida." }, 401);
    if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return json({ error: "Solicitud no válida." }, 415);
    const raw = await request.text();
    if (new TextEncoder().encode(raw).length > 16384) return json({ error: "Solicitud demasiado grande." }, 413);
    const input = JSON.parse(raw);
    if (!input || typeof input !== "object" || Array.isArray(input)) return json({ error: "Solicitud no válida." }, 400);
    if (input.action === "directory" || input.action === "reset") {
      if (!Array.isArray(input.clientIds) || !input.clientIds.length || input.clientIds.length > 100 || input.clientIds.some((id: unknown) => typeof id !== "string" || !uuid.test(id))) return json({ error: "Asesores no válidos." }, 400);
      if (input.action === "reset" && !["usage_count", "messages_received"].includes(input.metric)) return json({ error: "Métrica no válida." }, 400);
      const ids = [...new Set<string>(input.clientIds)];
      const clients = await backend.clients(token, ids);
      if (clients.length !== ids.length || clients.some(client => !uuid.test(client.atrio_id))) return json({ error: "No tenés acceso a estos asesores." }, 403);
      const current = clients.filter(client => !client.directory_retired_at);
      const stalePage = current.length !== clients.length;
      if (input.action === "reset" && stalePage) return json({ error: "La lista de asesores cambió. Actualizá la página antes de reiniciar la métrica." }, 409);
      if (!current.length) return json({ advisors: [], directoryChanged: true });
      const result=await backend.call(input.action, { advisor_ids: [...new Set(current.map(client => client.atrio_id))], ...(input.action === "reset" ? { metric: input.metric } : {}) }) as object;
      const directoryChanged=input.action==="directory"&&backend.cacheDirectory?await backend.cacheDirectory(token,current,result):false;
      return json(input.action==="directory"?{...result,directoryChanged:stalePage || directoryChanged}:result);
    }
    if (!["configuration", "configurations", "configure"].includes(input.action) || !uuid.test(input.landingId)) return json({ error: "Destino no válido." }, 400);
    const requestedProviders: string[] = input.action === "configurations" ? input.targetProviders : [input.targetProvider];
    if (!Array.isArray(requestedProviders) || !requestedProviders.length || requestedProviders.length > providers.length ||
        requestedProviders.some(provider => !providers.includes(provider)) || new Set(requestedProviders).size !== requestedProviders.length) {
      return json({ error: "Destino no válido." }, 400);
    }
    const landing = await backend.landing(token, input.landingId);
    if (!landing) return json({ error: "No tenés acceso a esta landing." }, 403);
    const config = landing.config && typeof landing.config === "object" ? landing.config as Record<string, unknown> : {};
    // An owned landing starts as Template 1. Reading the workspace's bots must
    // work while editing its first Atrio configuration, before anything is saved.
    // Writes still require the saved template and casino to match.
    if (input.action === "configure") {
      if (templateChannel(String(config.template)) !== "atrio" || config.ctaDestination !== "atrio") return json({ error: "Guardá la landing con destino Atrio antes de configurar los bots." }, 409);
      if (["template7", "template9"].includes(String(config.template)) && (config.targetProvider || "rey_de_ases") !== input.targetProvider) return json({ error: "El casino elegido no coincide con el guardado en la landing." }, 409);
    }
    const workspace = await backend.workspaceClients(token, landing.user_id, landing.workspace_currency);
    const clients = workspace.filter(client => !client.directory_retired_at);
    if (workspace.length && !clients.length && input.action !== "configure") {
      const directory = { advisors: [] };
      return input.action === "configuration"
        ? json({ configuration: null, directory })
        : json({ configurations: Object.fromEntries(requestedProviders.map(provider => [provider, null])), directory });
    }
    if (!clients.length || clients.some(client => !uuid.test(client.atrio_id))) return json({ error: "No hay asesores válidos en este workspace." }, 409);
    const scope = { landing_id: landing.id, target_provider: input.targetProvider, allowed_advisor_ids: clients.map(client => client.atrio_id) };
    const readDirectory = async () => {
      const result = await backend.call("directory", { advisor_ids: scope.allowed_advisor_ids });
      const deleted = (result as { deleted_advisor_ids?: string[] } | null)?.deleted_advisor_ids;
      if (deleted?.length && backend.cacheDirectory) {
        const deletedIds = new Set(deleted.map(id => id.toLowerCase()));
        const affected = clients.filter(client => deletedIds.has(client.atrio_id.toLowerCase()));
        await backend.cacheDirectory(token, affected, result);
      }
      return result;
    };
    if (input.action === "configurations") {
      const [configurations, directory] = await Promise.all([
        Promise.all(requestedProviders.map(async provider => {
          const result = await backend.call("configuration", { ...scope, target_provider: provider });
          return [provider, (result as { configuration?: unknown })?.configuration === null ? null : result];
        })),
        readDirectory(),
      ]);
      return json({ configurations: Object.fromEntries(configurations), directory });
    }
    if (input.action === "configuration") {
      const [configuration, directory] = await Promise.all([backend.call("configuration", scope), readDirectory()]);
      return json({ configuration: (configuration as { configuration?: unknown })?.configuration === null ? null : configuration, directory });
    }
    if (!["fixed", "weighted_random", "fair"].includes(input.mode) || !["usage_count", "messages_received"].includes(input.criterion) ||
        !Array.isArray(input.destinations) || input.destinations.length < 1 || input.destinations.length > 100 ||
        input.destinations.some((d: unknown) => !d || typeof d !== "object" || !uuid.test(String(Reflect.get(d, "connection_id"))) || !Number.isInteger(Reflect.get(d, "weight")) || Reflect.get(d, "weight") < 1 || Reflect.get(d, "weight") > 1000) ||
        new Set(input.destinations.map((d: { connection_id: string }) => d.connection_id)).size !== input.destinations.length ||
        (input.mode === "fixed" && input.destinations.length !== 1)) return json({ error: "Elegí destinos válidos; el modo fijo requiere un solo bot." }, 400);
    if (input.destinations.length > 1) {
      const directory = await readDirectory() as { advisors: { connections: { connection_id: string; target_provider: string; manager_type: string; active: boolean }[] }[] };
      const eligible = new Set(directory.advisors.flatMap(a => a.connections)
        .filter(bot => bot.active && bot.target_provider === input.targetProvider && bot.manager_type === "mkt")
        .map(bot => bot.connection_id));
      if (input.destinations.some((d: { connection_id: string }) => !eligible.has(d.connection_id))) {
        return json({ error: "Full Carga requiere un único destino activo para este casino. Para repartir, seleccioná solo bots MKT." }, 409);
      }
    }
    // Validate and atomically save the explicit pool before expanding authorization:
    // a rejected pool must never alter the legacy landing's eligible advisors.
    const saved = await backend.call("configure", { ...scope, mode: input.destinations.length === 1 ? "fixed" : input.mode, criterion: input.criterion, destinations: input.destinations });
    try { await backend.assign(token, landing.id, clients.map(client => client.id)); }
    catch { return json({ error: "Los destinos se guardaron, pero falta vincularlos con la landing. Volvé a guardar la landing para completar.", saved: true }, 503); }
    return json(saved as object);
  } catch {
    return json({ error: "No se pudieron guardar o consultar los destinos. Reintentá." }, 503);
  }
}
