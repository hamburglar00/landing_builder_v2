/** Importes ingresados a mano. No se consultan ni se modifican las campañas de Meta. */
export type SpendChannel = "atrio" | "whatsapp";
export type SpendCurrency = "ARS" | "PYG";
export type SpendLanding = { id: string; name: string };
export type SpendInput = {
  landing_id: string;
  day: string;
  campaign: string;
  advertiser: string;
  currency: SpendCurrency | "USD";
  amount: number;
  exchange_rate: number;
  notes: string;
};
export type SpendRow = SpendInput & { id: string; revision: number; advertiserLabel?: string };
export type SpendChange = { action: "insert"; input: SpendInput }
  | { action: "update"; id: string; revision: number; input: SpendInput }
  | { action: "delete"; id: string; revision: number };
export type SpendQuery = { channel: SpendChannel; currency: SpendCurrency; from: string; to: string };
export type SpendData = { rows: SpendRow[]; landings: SpendLanding[]; advertiser?: string };
export type SpendSource = {
  scope: string;
  load: (query: SpendQuery) => Promise<SpendData>;
  change: (query: SpendQuery, change: SpendChange) => Promise<void>;
};
export type SpendFilters = {
  landingId?: string;
  landingName?: string;
  campaigns: readonly string[];
  unsupported: boolean;
};

const isoDay = (time: number) => new Date(time).toISOString().slice(0, 10);
export function isSpendDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^20\d{2}-\d\d-\d\d$/.test(value)) return false;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && isoDay(ms) === value;
}
export function validSpendInput(input: SpendInput, currency: SpendCurrency) {
  const label = (value: unknown, size: number) => typeof value === "string" && value.length <= size && value.trim() === value;
  return !!input && typeof input.landing_id === "string" && !!input.landing_id && isSpendDay(input.day)
    && label(input.campaign, 120) && label(input.advertiser, 100) && label(input.notes, 500)
    && Number.isFinite(input.amount) && input.amount >= 0 && input.amount <= 1e12 && Number(input.amount.toFixed(2)) === input.amount
    && (input.currency === currency ? input.exchange_rate === 1
      : input.currency === "USD" && Number.isFinite(input.exchange_rate) && input.exchange_rate > 0 && input.exchange_rate <= 1e6
        && Number(input.exchange_rate.toFixed(6)) === input.exchange_rate)
    && input.amount * input.exchange_rate <= 1e12;
}

const DAY = 86_400_000;
/** Mismos días de calendario local del filtro de Estadísticas, aun con cambio de hora. */
export function spendPeriod(range?: { start: Date; end: Date } | null) {
  if (!range) return null;
  const time = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const from = time(range.start), to = time(range.end);
  if (!Number.isFinite(from) || !Number.isFinite(to) || from > to || to - from >= 366 * DAY) return null;
  return { from: isoDay(from), to: isoDay(to), previousFrom: isoDay(2 * from - to - DAY), previousTo: isoDay(from - DAY) };
}

/** Convertir el día que se registra y redondear una sola vez por fila en la moneda del informe. */
export function spendCents(row: SpendInput) {
  const hundredths = BigInt(Math.round(row.amount * 100));
  const rate = BigInt(Math.round(row.exchange_rate * 1e6));
  return Number((hundredths * rate + BigInt(500000)) / BigInt(1e6));
}
export const spendMoney = (amount: number, currency: string) =>
  currency + " " + amount.toLocaleString("es-AR", { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 });

export function summarizeSpend(data: SpendData, period: NonNullable<ReturnType<typeof spendPeriod>>, filter: SpendFilters) {
  const names = new Map(data.landings.map(item => [item.id, item.name]));
  const campaigns = new Map<string, number>(), landings = new Map<string, number>();
  const advertisers = new Map<string, { current: number; previous: number }>();
  const current: SpendRow[] = [];
  const recorded = new Map<string, Set<string>>();
  let cents = 0, previousCents = 0, previousRows = 0;
  for (const row of data.rows) {
    if (row.day < period.previousFrom || row.day > period.to
      || (filter.landingId && row.landing_id !== filter.landingId)
      || (filter.landingName && names.get(row.landing_id) !== filter.landingName)
      || (filter.campaigns.length && !filter.campaigns.includes(row.campaign))) continue;
    const value = spendCents(row);
    // A delegated dashboard can disambiguate names without exposing private account IDs.
    const label = row.advertiserLabel ?? row.advertiser;
    const person = advertisers.get(label) ?? { current: 0, previous: 0 };
    advertisers.set(label, person);
    if (row.day < period.from) {
      previousRows++;
      previousCents += value;
      person.previous += value;
      continue;
    }
    current.push(row);
    cents += value;
    person.current += value;
    const days = recorded.get(row.landing_id) ?? new Set<string>();
    days.add(row.day);
    recorded.set(row.landing_id, days);
    landings.set(row.landing_id, (landings.get(row.landing_id) ?? 0) + value);
    // Una fila sin campaña sólo aporta al total y a su landing. No se prorratea.
    if (row.campaign) campaigns.set(row.campaign, (campaigns.get(row.campaign) ?? 0) + value);
  }
  const visible = data.landings.filter(l => (!filter.landingId || l.id === filter.landingId)
    && (!filter.landingName || l.name === filter.landingName));
  const days = (Date.parse(period.to) - Date.parse(period.from)) / DAY + 1;
  const complete = visible.length > 0 && visible.every(l => recorded.get(l.id)?.size === days);
  return {
    current, advertisers, previousRows, visible, complete,
    cost(count: number | null) {
      if (filter.unsupported || !current.length || (!cents && !complete)) return null;
      return spendRatio(cents / 100, count);
    },
    money: cents / 100, previousMoney: previousCents / 100,
    missingDays(landingId: string) {
      const missing: string[] = [];
      const days = recorded.get(landingId);
      for (let day = Date.parse(period.from); day <= Date.parse(period.to); day += DAY) {
        const key = isoDay(day);
        if (!days?.has(key)) missing.push(key);
      }
      return missing;
    },
    denominator(row?: { campaign?: string; landing?: string }) {
      if (filter.unsupported) return 0;
      if (row?.campaign != null) return (campaigns.get(row.campaign) ?? 0) / 100;
      if (row?.landing != null) {
        let sum = 0;
        for (const [id, name] of names) if (name === row.landing) sum += landings.get(id) ?? 0;
        return sum / 100;
      }
      return cents / 100;
    },
  };
}
export function spendRatio(amount: number, base: number | null) {
  return base && base > 0 ? amount / base : null;
}

/** Solo recuperación comprobable: otro recorrido con una carga previa de la misma cuenta. */
export function recoveredAdPlayers<T>(history: T[], selected: T[], read: (row: T) => {
  player: string; journey: string; time: number; first: boolean;
} | null) {
  const earliest = new Map<string, { journey: string; time: number }>();
  for (const row of history) {
    const event = read(row);
    if (!event) continue;
    const previous = earliest.get(event.player);
    if (!previous || event.time < previous.time) earliest.set(event.player, event);
  }
  const recovered = new Set<string>();
  for (const row of selected) {
    const event = read(row);
    if (!event?.first) continue;
    const previous = earliest.get(event.player);
    if (previous && previous.time < event.time && previous.journey !== event.journey) recovered.add(event.player);
  }
  return recovered.size;
}
