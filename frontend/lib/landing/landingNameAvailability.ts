/** A name already used by a NexoBet landing cannot be used here: both answer at /l/<name>
 * on the gateways. Asked once, when the public name is about to be fixed. */
export async function landingNameTakenInNexobet(name: string, send: typeof fetch = fetch): Promise<boolean> {
  const response = await send(`/api/landing-names/${encodeURIComponent(name)}?scope=nexobet`, { cache: "no-store" });
  const answer = response.ok ? await response.json().catch(() => null) as { taken?: unknown } | null : null;
  if (typeof answer?.taken !== "boolean") throw new Error("No pudimos comprobar el nombre. Probá de nuevo en unos segundos.");
  return answer.taken;
}
