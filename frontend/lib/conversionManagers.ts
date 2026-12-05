import {scopeConversionStagesToGerencia, type ConversionJourneyStartRow, type ConversionRow} from "./conversionsDb";

export const ALL_MANAGERS = "__all__";
export const UNKNOWN_MANAGER = "__unknown__";
export const UNKNOWN_MANAGER_LABEL = "Sin gerente identificado";
type Stage = "contact" | "lead" | "registration" | "purchase";

function managerKey(workspace: string, administration?: number | null, user?: number | null) {
  return workspace && administration && user ? JSON.stringify([workspace, administration, user]) : "";
}

function agency(row: ConversionRow, stage: Stage) {
  if (stage === "purchase") return String(row.purchase_agency_id || row.purchase_gerencia_external_id || "");
  if (stage === "lead") return String(row.lead_agency_id || row.lead_gerencia_external_id || "");
  return String(row.assigned_gerencia_external_id || "");
}

export function conversionManagerDirectory(rows: readonly ConversionRow[]) {
  const names = new Map<string, {label: string; observed: number}>();
  const agencies = new Map<string, Set<string>>();
  const managersByAgencyOption = new Map<string, Set<string>>();
  const managersByAgencyRecord = new Map<number, Set<string>>();

  function addManager<T>(map: Map<T, Set<string>>, id: T, key: string) {
    const owners = map.get(id) ?? new Set<string>();
    owners.add(key);
    map.set(id, owners);
  }

  function remember(row: ConversionRow, stage: "lead" | "purchase") {
    const purchase = stage === "purchase";
    const user = purchase ? row.purchase_pbadmin_user_id : row.pbadmin_user_id;
    const admin = purchase ? row.purchase_pbadmin_administration_id : row.pbadmin_administration_id;
    const key = managerKey(row.user_id, admin, user);
    if (!key) return;
    const name = (purchase ? row.purchase_pbadmin_user_name : row.pbadmin_user_name)?.trim();
    const observed = Number(purchase ? row.purchase_event_time : row.lead_event_time) || 0;
    const known = names.get(key);
    if (!known || (name && observed >= known.observed)) {
      names.set(key, {label: name ? `${name} (ID ${user})` : `Gerente ${user}`, observed: name ? observed : -1});
    }
    const agencyRecord = purchase ? row.purchase_gerencia_id : row.lead_gerencia_id;
    if (agencyRecord != null) addManager(managersByAgencyRecord, agencyRecord, key);
    const id = agency(row, stage);
    if (!id) return;
    addManager(agencies, JSON.stringify([row.user_id, row.currency, id]), key);
    addManager(managersByAgencyOption, id, key);
    const label = (purchase ? row.purchase_gerencia_label : row.lead_gerencia_label)?.trim();
    if (label) addManager(managersByAgencyOption, label, key);
  }
  for (const row of rows) {
    if (String(row.test_event_code ?? "").trim()) continue;
    if (row.lead_event_id || row.conversation_started_event_id) remember(row, "lead");
    if (row.purchase_event_id || row.purchase_confirmed_event_id) remember(row, "purchase");
  }

  function assigned(workspace: string, currency: string, id: string) {
    const owners = agencies.get(JSON.stringify([workspace, currency, id]));
    return owners?.size === 1 ? [...owners][0] : UNKNOWN_MANAGER;
  }
  function key(row: ConversionRow, stage: Stage) {
    if (stage === "purchase") {
      return managerKey(row.user_id, row.purchase_pbadmin_administration_id, row.purchase_pbadmin_user_id) || UNKNOWN_MANAGER;
    }
    return managerKey(row.user_id, row.pbadmin_administration_id, row.pbadmin_user_id) ||
      (stage === "contact" ? assigned(row.user_id, row.currency, agency(row, "contact")) : UNKNOWN_MANAGER);
  }
  function matchesStart(row: ConversionJourneyStartRow, value: string) {
    return value === ALL_MANAGERS || assigned(row.user_id, row.workspace_currency ?? "", String(row.assigned_gerencia_external_id ?? "")) === value;
  }
  const label = (value: string) => names.get(value)?.label ?? UNKNOWN_MANAGER_LABEL;
  return {
    key, label, matchesStart,
    options: [...[...names.keys()].map(value => ({value, label: label(value)}))
      .sort((a, b) => a.label.localeCompare(b.label, "es")), {value: UNKNOWN_MANAGER, label: UNKNOWN_MANAGER_LABEL}],
    matchesAgency(value: string, id: string) {
      if (value === ALL_MANAGERS) return true;
      const owners = managersByAgencyOption.get(id);
      return value === UNKNOWN_MANAGER ? !owners?.size : owners?.has(value) === true;
    },
    availabilityOwner(recordId: number | null) {
      const owners = recordId === null ? undefined : managersByAgencyRecord.get(recordId);
      return owners?.size === 1 ? [...owners][0] : UNKNOWN_MANAGER;
    },
    scope(row: ConversionRow, value: string, gerenciaByPhone: Record<string, string[]>) {
      return value === ALL_MANAGERS ? row : scopeConversionStagesToGerencia(row, gerenciaByPhone, (_labels, stage) => key(row, stage) === value);
    },
  };
}

export type ConversionManagerDirectory = ReturnType<typeof conversionManagerDirectory>;
