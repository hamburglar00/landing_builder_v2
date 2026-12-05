"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  buildFunnelContactsFromConversions,
  getConversionGerenciaLabels,
  scopeConversionStagesToGerencia,
  type ConversionRow,
  type FetchDateRange,
  type GerenciaAvailabilitySummary,
} from "@/lib/conversionsDb";
import { computeStatsTruthMetrics } from "@/lib/conversionStats";
import { UNKNOWN_MANAGER, type ConversionManagerDirectory } from "@/lib/conversionManagers";
import { formatCurrencyAmount, type ReportingCurrency } from "@/lib/currency";
import CustomSelect from "@/components/ui/CustomSelect";

type Props = {
  fetchConversionsForMonth: (range: FetchDateRange) => Promise<ConversionRow[]>;
  fetchAvailabilityForMonth: (range: FetchDateRange) => Promise<GerenciaAvailabilitySummary[]>;
  gerenciaByPhone: Record<string, string[]>;
  activePhonesByGerenciaLabel?: Record<string, string[]>;
  landingOptions?: LandingPerformanceFilterOption[];
  globalRows?: ConversionRow[];
  managerDirectory?: ConversionManagerDirectory;
  globalRange?: FetchDateRange | null;
  globalGerenciaLabels?: string[];
  globalRefreshing?: boolean;
  onGlobalRefresh?: () => Promise<void> | void;
  useGlobalFilters?: boolean;
  premiumThreshold: number;
  storageKey: string;
  currency: ReportingCurrency;
};

export type LandingPerformanceFilterOption = {
  id: string;
  name: string;
  userId?: string;
  gerenciaLabels: string[];
};

type Row = {
  key: string;
  label: string;
  contactos: number;
  pctInicioConversacion: number;
  mensajes: number;
  cargas: number;
  montoCargado: number;
  disponibilidad: number | null;
  pctCarga: number;
  pctRecarga: number;
};

type SortKey = "label" | "contactos" | "pctInicioConversacion" | "mensajes" | "cargas" | "montoCargado" | "disponibilidad" | "pctCarga" | "pctRecarga" | "cost" | "gasto" | "roas";
type SortDirection = "asc" | "desc";

const FIRST_DATA_MONTH = "2026-01";

function currentMonthValue(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function monthRange(monthValue: string): FetchDateRange {
  const [yearRaw, monthRaw] = monthValue.split("-");
  const year = Number(yearRaw);
  const monthIndex = Number(monthRaw) - 1;
  if (!Number.isFinite(year) || !Number.isFinite(monthIndex)) {
    return monthRange(currentMonthValue());
  }
  return {
    start: new Date(year, monthIndex, 1, 0, 0, 0, 0),
    end: new Date(year, monthIndex + 1, 0, 23, 59, 59, 999),
  };
}

function monthLabel(monthValue: string): string {
  const [yearRaw, monthRaw] = monthValue.split("-");
  const date = new Date(Number(yearRaw), Number(monthRaw) - 1, 1);
  if (!Number.isFinite(date.getTime())) return monthValue;
  return new Intl.DateTimeFormat("es-AR", { month: "long", year: "numeric" }).format(date);
}

function formatDateOnly(date: Date): string {
  return date.toLocaleDateString("es-AR", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}

function formatRangeLabel(range: FetchDateRange | null | undefined): string {
  const startDate = range?.start ? new Date(range.start) : null;
  const endDate = range?.end ? new Date(range.end) : null;
  if (!startDate || !endDate || Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) return "Maximo";
  const start = formatDateOnly(startDate);
  const end = formatDateOnly(endDate);
  return start === end ? start : `${start} - ${end}`;
}

function monthOptions(firstMonthValue = FIRST_DATA_MONTH): Array<{ value: string; label: string }> {
  const now = new Date();
  const [firstYearRaw, firstMonthRaw] = firstMonthValue.split("-");
  const firstYear = Number(firstYearRaw);
  const firstMonthIndex = Number(firstMonthRaw) - 1;
  const firstDate = new Date(firstYear, firstMonthIndex, 1);
  const monthCount = Number.isFinite(firstDate.getTime())
    ? ((now.getFullYear() - firstDate.getFullYear()) * 12) + now.getMonth() - firstDate.getMonth() + 1
    : 1;

  return Array.from({ length: Math.max(monthCount, 1) }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth() - index, 1);
    const value = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    return { value, label: monthLabel(value) };
  });
}

function parseAmount(value: string): number {
  const normalized = value.replace(/\./g, "").replace(",", ".");
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 }).format(value || 0);
}

function formatPercent(value: number): string {
  return `${new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 }).format(value || 0)}%`;
}

function formatOptionalPercent(value: number | null): string {
  return value === null ? "-" : formatPercent(value);
}

function extractDisplayGerenciaId(label: string): string {
  const text = String(label ?? "");
  const explicit = text.match(/\(ID\s*(\d+)\)/i);
  if (explicit?.[1]) return explicit[1];
  const legacy = text.match(/\bGerencia\s+(\d+)\b/i);
  return legacy?.[1] ?? "";
}

export function labelsMatchGerenciaLabel(targetLabel: string, labels: string[]): boolean {
  const target = String(targetLabel ?? "").trim();
  if (!target) return false;
  const targetId = extractDisplayGerenciaId(target);
  return labels.some((label) => {
    const candidate = String(label ?? "").trim();
    if (!candidate) return false;
    const candidateId = extractDisplayGerenciaId(candidate);
    if (targetId && candidateId) return targetId === candidateId;
    return candidate === target;
  });
}

function canonicalGerenciaLabel(
  label: string,
  availabilityById: Map<string, GerenciaAvailabilitySummary>,
): string {
  const displayId = extractDisplayGerenciaId(label);
  if (!displayId) return label;
  return availabilityById.get(`external:${displayId}`)?.label ??
    availabilityById.get(`internal:${displayId}`)?.label ??
    label;
}

function availabilityKeyForSummary(row: GerenciaAvailabilitySummary): string {
  if (row.gerenciaExternalId !== null && Number.isFinite(row.gerenciaExternalId)) {
    return `external:${row.gerenciaExternalId}`;
  }
  if (row.gerenciaId !== null && Number.isFinite(row.gerenciaId)) {
    return `internal:${row.gerenciaId}`;
  }
  return "";
}

function findAvailabilityForLabel(
  label: string,
  byLabel: Map<string, GerenciaAvailabilitySummary>,
  byId: Map<string, GerenciaAvailabilitySummary>,
): GerenciaAvailabilitySummary | null {
  const displayId = extractDisplayGerenciaId(label);
  if (displayId) {
    return byId.get(`external:${displayId}`) ?? byId.get(`internal:${displayId}`) ?? byLabel.get(label) ?? null;
  }
  return byLabel.get(label) ?? null;
}

function formatRoas(value: number): string {
  return `${new Intl.NumberFormat("es-AR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value || 0)}x`;
}

export default function GerenciasPerformancePanel({
  fetchConversionsForMonth,
  fetchAvailabilityForMonth,
  gerenciaByPhone,
  managerDirectory,
  landingOptions = [],
  globalRows,
  globalRange,
  globalGerenciaLabels = [],
  globalRefreshing = false,
  onGlobalRefresh,
  useGlobalFilters = false,
  premiumThreshold,
  storageKey,
  currency,
}: Props) {
  const [month, setMonth] = useState(currentMonthValue());
  const [landingFilter, setLandingFilter] = useState("__all__");
  const [rows, setRows] = useState<ConversionRow[]>([]);
  const [availabilityRows, setAvailabilityRows] = useState<GerenciaAvailabilitySummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [globalCost, setGlobalCost] = useState("");
  const [costByGerencia, setCostByGerencia] = useState<Record<string, string>>({});
  const [costStorageReadyKey, setCostStorageReadyKey] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("label");
  const [sortDirection, setSortDirection] = useState<SortDirection>("asc");
  const [metaAdsOnly, setMetaAdsOnly] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");

  const groupedByManager = Boolean(managerDirectory);
  const groupLabel = groupedByManager ? "Gerente" : "Gerencia (ID)";
  const reportLabel = groupedByManager ? "Desempeño por Gerente" : "Desempeño por Gerencias";
  const costStorageKey = groupedByManager
    ? `pbadmin-manager-performance-costs:v1:${storageKey}:${currency}`
    : `gerencias-performance-costs:v2:${storageKey}:${currency}`;
  const monthSelectOptions = useMemo(() => monthOptions(), []);
  const selectedLanding = useMemo(
    () => landingOptions.find((option) => option.id === landingFilter) ?? null,
    [landingFilter, landingOptions],
  );
  const selectedLandingLabelSet = useMemo(
    () => selectedLanding ? new Set(selectedLanding.gerenciaLabels) : null,
    [selectedLanding],
  );
  useEffect(() => {
    if (landingFilter === "__all__") return;
    if (!landingOptions.some((option) => option.id === landingFilter)) {
      setLandingFilter("__all__");
    }
  }, [landingFilter, landingOptions]);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(costStorageKey) ??
        (!groupedByManager && currency === "ARS"
          ? window.localStorage.getItem(`gerencias-performance-costs:v1:${storageKey}`)
          : null);
      setCostByGerencia(raw ? JSON.parse(raw) as Record<string, string> : {});
    } catch {
      setCostByGerencia({});
    } finally {
      setCostStorageReadyKey(costStorageKey);
    }
  }, [costStorageKey, currency, storageKey, groupedByManager]);

  useEffect(() => {
    if (costStorageReadyKey !== costStorageKey) return;
    try {
      window.localStorage.setItem(costStorageKey, JSON.stringify(costByGerencia));
    } catch {
      // LocalStorage puede no estar disponible en modo privado; el calculo sigue funcionando en memoria.
    }
  }, [costByGerencia, costStorageKey, costStorageReadyKey]);

  const loadMonth = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const range = useGlobalFilters ? globalRange : monthRange(month);
      const [availability] = await Promise.all([
        range ? fetchAvailabilityForMonth(range) : Promise.resolve([]),
        useGlobalFilters ? Promise.resolve(onGlobalRefresh?.()) : Promise.resolve(),
      ]);
      if (!useGlobalFilters) {
        const data = await fetchConversionsForMonth(range ?? monthRange(month));
        setRows(data);
      }
      setAvailabilityRows(availability);
    } catch (e) {
      console.error(e);
      setError(e instanceof Error ? e.message : "No se pudo cargar el desempeño por gerencias.");
    } finally {
      setLoading(false);
    }
  }, [fetchAvailabilityForMonth, fetchConversionsForMonth, globalRange, month, onGlobalRefresh, useGlobalFilters]);

  useEffect(() => {
    void loadMonth();
  }, [loadMonth]);

  const performanceRows = useMemo<Row[]>(() => {
    const sourceRows = useGlobalFilters ? (globalRows ?? []) : rows;
    const selectedGlobalLabelSet = useGlobalFilters && globalGerenciaLabels.length > 0
      ? new Set(globalGerenciaLabels)
      : null;
    const allLabels = new Set<string>();
    if (!managerDirectory && selectedGlobalLabelSet) {
      for (const label of selectedGlobalLabelSet) allLabels.add(label);
    } else if (!managerDirectory && !useGlobalFilters && selectedLandingLabelSet) {
      for (const label of selectedLandingLabelSet) allLabels.add(label);
    } else if (!managerDirectory) {
      for (const labels of Object.values(gerenciaByPhone)) {
        for (const label of labels) allLabels.add(label);
      }
    }
    for (const row of managerDirectory ? [] : availabilityRows) {
      if (selectedGlobalLabelSet) {
        if (selectedGlobalLabelSet.has(row.label)) allLabels.add(row.label);
      } else if (!selectedLandingLabelSet || selectedLandingLabelSet.has(row.label)) {
        allLabels.add(row.label);
      }
    }

    const rowsByGerencia = new Map<string, ConversionRow[]>();
    const availabilityByLabel = new Map(availabilityRows.map((row) => [row.label, row]));
    const availabilityById = new Map<string, GerenciaAvailabilitySummary>();
    for (const row of availabilityRows) {
      const key = availabilityKeyForSummary(row);
      if (key) availabilityById.set(key, row);
    }
    const cleanRows = sourceRows.filter((row) => (
      !String(row.test_event_code ?? "").trim() &&
      (useGlobalFilters || !metaAdsOnly || Boolean(row.from_meta_ads)) &&
      (
        useGlobalFilters ||
        !selectedLanding ||
        String(row.landing_id ?? "").trim() === selectedLanding.id ||
        (
          String(row.landing_name ?? "").trim() === selectedLanding.name &&
          (!selectedLanding.userId || String(row.user_id ?? "") === selectedLanding.userId)
        )
      )
    ));
    for (const row of managerDirectory ? [] : cleanRows) {
      const labels = getConversionGerenciaLabels(row, gerenciaByPhone);
      if (labels.length === 0) continue;
      const targetLabels = selectedGlobalLabelSet
        ? Array.from(selectedGlobalLabelSet).filter((label) => labelsMatchGerenciaLabel(label, labels))
        : labels.map((label) => canonicalGerenciaLabel(label, availabilityById));
      for (const label of targetLabels) {
        // A historical row can contain Contact from one landing and Purchase
        // received by another gerencia. Scope each stage independently so the
        // same physical DB row does not move all three metrics together.
        const scopedRow = scopeConversionStagesToGerencia(
          row,
          gerenciaByPhone,
          (stageLabels) => labelsMatchGerenciaLabel(label, stageLabels),
        );
        if (!scopedRow) continue;
        allLabels.add(label);
        const bucket = rowsByGerencia.get(label) ?? [];
        bucket.push(scopedRow);
        rowsByGerencia.set(label, bucket);
      }
    }

    if (managerDirectory) {
      for (const row of cleanRows) {
        const keys = new Set((["contact", "lead", "registration", "purchase"] as const)
          .map(stage => managerDirectory.key(row, stage)));
        for (const key of keys) {
          const scoped = managerDirectory.scope(row, key, gerenciaByPhone);
          if (!scoped) continue;
          allLabels.add(key);
          const bucket = rowsByGerencia.get(key) ?? [];
          bucket.push(scoped);
          rowsByGerencia.set(key, bucket);
        }
      }
    }
    const managerAvailability = new Map<string, {samples: number; active: number}>();
    if (managerDirectory) for (const item of availabilityRows) {
      if (selectedGlobalLabelSet && !selectedGlobalLabelSet.has(item.label)) continue;
      const key = managerDirectory.agencyOwner(String(item.gerenciaExternalId ?? ""));
      const total = managerAvailability.get(key) ?? {samples: 0, active: 0};
      total.samples += item.sampleCount;
      total.active += item.activeSampleCount;
      managerAvailability.set(key, total);
    }
    return Array.from(allLabels)
      .sort((a, b) => a.localeCompare(b, "es"))
      .map((label) => {
        const gerenciaRows = rowsByGerencia.get(label) ?? [];
        const funnel = buildFunnelContactsFromConversions(gerenciaRows);
        const truth = computeStatsTruthMetrics({
          conversions: gerenciaRows,
          funnelContacts: funnel,
          allConversions: gerenciaRows,
          premiumThreshold,
        });
        const contactos = truth.uniqueContacts;
        const mensajes = truth.uniqueLeadsLinkedToContact;
        const cargas = truth.totalPurchases;
        const montoCargado = truth.totalRevenue;
        const availability = findAvailabilityForLabel(label, availabilityByLabel, availabilityById);
        const total = managerAvailability.get(label);
        return {
          key: label,
          label: managerDirectory?.label(label) ?? label,
          contactos,
          pctInicioConversacion: contactos > 0 ? (mensajes / contactos) * 100 : 0,
          mensajes,
          cargas,
          montoCargado,
          disponibilidad: managerDirectory ? (total?.samples ? total.active / total.samples * 100 : null) : availability?.availabilityPct ?? null,
          pctCarga: mensajes > 0 ? (truth.firstLoadPurchasersLinkedToLead / mensajes) * 100 : 0,
          pctRecarga: truth.firstLoadPurchasersLinkedToLead > 0
            ? (truth.repeatFromFirstInRange / truth.firstLoadPurchasersLinkedToLead) * 100
            : 0,
        };
      });
  }, [availabilityRows, gerenciaByPhone, globalGerenciaLabels, globalRows, managerDirectory, metaAdsOnly, premiumThreshold, rows, selectedLanding, selectedLandingLabelSet, useGlobalFilters]);

  const effectiveLoading = loading || globalRefreshing;

  const visiblePerformanceRows = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    if (!query) return performanceRows;
    return performanceRows.filter((row) => row.label.toLowerCase().includes(query));
  }, [performanceRows, searchTerm]);

  const totals = useMemo(() => {
    return visiblePerformanceRows.reduce(
      (acc, row) => {
        const cost = parseAmount(costByGerencia[`${month}::${row.key}`] ?? "");
        const gasto = row.mensajes * cost;
        return {
          contactos: acc.contactos + row.contactos,
          pctInicioConversacion: acc.pctInicioConversacion + row.pctInicioConversacion,
          mensajes: acc.mensajes + row.mensajes,
          cargas: acc.cargas + row.cargas,
          montoCargado: acc.montoCargado + row.montoCargado,
          pctCarga: acc.pctCarga + row.pctCarga,
          pctRecarga: acc.pctRecarga + row.pctRecarga,
          gasto: acc.gasto + gasto,
          roas: acc.roas + (gasto > 0 ? row.montoCargado / gasto : 0),
          roasCount: acc.roasCount + (gasto > 0 ? 1 : 0),
        };
      },
      {
        contactos: 0,
        pctInicioConversacion: 0,
        mensajes: 0,
        cargas: 0,
        montoCargado: 0,
        pctCarga: 0,
        pctRecarga: 0,
        gasto: 0,
        roas: 0,
        roasCount: 0,
      },
    );
  }, [costByGerencia, month, visiblePerformanceRows]);
  const rowAverageDivisor = visiblePerformanceRows.length || 1;
  const roasAverageDivisor = totals.roasCount || 1;

  const applyGlobalCost = () => {
    setCostByGerencia((prev) => {
      const next = { ...prev };
      for (const row of visiblePerformanceRows) {
        if (row.key === UNKNOWN_MANAGER) continue;
        next[`${month}::${row.key}`] = globalCost;
      }
      return next;
    });
  };

  const getCost = useCallback((row: Row) => parseAmount(costByGerencia[`${month}::${row.key}`] ?? ""), [costByGerencia, month]);
  const getGasto = useCallback((row: Row) => row.mensajes * getCost(row), [getCost]);
  const getRoas = useCallback((row: Row) => {
    const gasto = getGasto(row);
    return gasto > 0 ? row.montoCargado / gasto : 0;
  }, [getGasto]);
  const showRoas = useMemo(() => visiblePerformanceRows.some((row) => getGasto(row) > 0), [getGasto, visiblePerformanceRows]);
  const columnCount = showRoas ? 12 : 11;

  const sortedRows = useMemo(() => {
    const valueFor = (row: Row): number | string => {
      if (sortKey === "label") return row.label;
      if (sortKey === "cost") return getCost(row);
      if (sortKey === "gasto") return getGasto(row);
      if (sortKey === "roas") return getRoas(row);
      if (sortKey === "disponibilidad") return row.disponibilidad ?? -1;
      return row[sortKey];
    };
    return [...visiblePerformanceRows].sort((a, b) => {
      const av = valueFor(a);
      const bv = valueFor(b);
      const result = typeof av === "string" || typeof bv === "string"
        ? String(av).localeCompare(String(bv), "es")
        : av - bv;
      return sortDirection === "asc" ? result : -result;
    });
  }, [getCost, getGasto, getRoas, visiblePerformanceRows, sortDirection, sortKey]);

  const toggleSort = (key: SortKey) => {
    setSortKey((currentKey) => {
      if (currentKey === key) {
        setSortDirection((currentDirection) => currentDirection === "asc" ? "desc" : "asc");
        return currentKey;
      }
      setSortDirection(key === "label" ? "asc" : "desc");
      return key;
    });
  };

  const sortIcon = (key: SortKey) => {
    if (sortKey !== key) return "\u25B3";
    return sortDirection === "asc" ? "\u25B2" : "\u25BC";
  };

  const exportPdf = async () => {
    try {
      const { jsPDF } = await import("jspdf");
      const periodLabel = useGlobalFilters ? formatRangeLabel(globalRange) : monthLabel(month);
      const visibleTitle = `${reportLabel} - ${periodLabel}`;
      const reportTitle = `${visibleTitle} - ${currency}`;
      const landingLabel = useGlobalFilters ? "Filtro global" : selectedLanding?.name || "Todas las landings";
      const filters = [
        `Periodo: ${periodLabel}`,
        `Moneda: ${currency}`,
        `Landing: ${landingLabel}`,
        ...(!useGlobalFilters ? [`Meta Ads: ${metaAdsOnly ? "Si" : "No"}`] : []),
        ...(globalGerenciaLabels.length > 0 ? [`Gerencia: ${globalGerenciaLabels.join(", ")}`] : []),
        `Busqueda: ${searchTerm.trim() || "-"}`,
        `Orden: ${sortKey} ${sortDirection === "asc" ? "ascendente" : "descendente"}`,
      ];

      const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a3", compress: true });
      doc.setProperties({ title: reportTitle, subject: reportLabel });

      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const margin = 10;
      const tableWidth = pageWidth - (margin * 2);
      const primary = [78, 216, 135] as const;
      const primaryDark = [9, 18, 24] as const;
      const secondaryDark = [13, 24, 32] as const;
      const tableHead = [20, 32, 43] as const;
      const border = [43, 58, 74] as const;
      const text = [225, 232, 240] as const;
      const muted = [139, 154, 173] as const;
      const paper = [7, 12, 18] as const;
      const rowEven = [12, 19, 27] as const;
      const rowOdd = [16, 24, 34] as const;

      const money = (value: number) => formatCurrencyAmount(value, currency).replace(/\s+/g, " ").trim();
      const safeFilename = `${reportTitle}.pdf`.replace(/[\\/:*?"<>|]/g, "-");
      const fitText = (value: string, maxWidth: number): string => {
        const clean = String(value ?? "");
        const lines = doc.splitTextToSize(clean, Math.max(maxWidth, 4));
        return Array.isArray(lines) ? String(lines[0] ?? "") : String(lines ?? "");
      };
      const fitLines = (value: string, maxWidth: number, maxLines = 2): string[] => {
        const clean = String(value ?? "");
        const lines = doc.splitTextToSize(clean, Math.max(maxWidth, 4));
        return (Array.isArray(lines) ? lines : [String(lines ?? "")]).slice(0, maxLines).map(String);
      };

      const columns = [
        { key: "label", label: groupLabel, width: showRoas ? 36 : 42, align: "left" as const },
        { key: "disponibilidad", label: "Disponibilidad", width: showRoas ? 22 : 25, align: "center" as const },
        { key: "contactos", label: "Contactos", width: showRoas ? 17 : 20, align: "center" as const },
        { key: "inicio", label: "% inicio conversación", width: showRoas ? 23 : 26, align: "center" as const },
        { key: "mensajes", label: "Mensajes", width: showRoas ? 18 : 20, align: "center" as const },
        { key: "cargas", label: "Cargas", width: showRoas ? 17 : 19, align: "center" as const },
        { key: "monto", label: "Monto", width: showRoas ? 25 : 29, align: "center" as const },
        { key: "pctCarga", label: "% Carga", width: showRoas ? 18 : 21, align: "center" as const },
        { key: "pctRecarga", label: "% Recarga", width: showRoas ? 19 : 22, align: "center" as const },
        { key: "cost", label: "Costo/msj", width: showRoas ? 21 : 24, align: "center" as const },
        { key: "gasto", label: "Gasto", width: showRoas ? 23 : 33, align: "center" as const },
        ...(showRoas ? [{ key: "roas", label: "ROAS", width: 18, align: "center" as const }] : []),
      ];
      const totalBaseWidth = columns.reduce((sum, column) => sum + column.width, 0);
      const normalizedColumns = columns.map((column) => ({
        ...column,
        width: (column.width / totalBaseWidth) * tableWidth,
      }));

      const tableRows = sortedRows.map((row) => {
        const cost = getCost(row);
        const gasto = getGasto(row);
        return {
          kind: "body" as const,
          values: [
            row.label,
            formatOptionalPercent(row.disponibilidad),
            formatNumber(row.contactos),
            formatPercent(row.pctInicioConversacion),
            formatNumber(row.mensajes),
            formatNumber(row.cargas),
            money(row.montoCargado),
            formatPercent(row.pctCarga),
            formatPercent(row.pctRecarga),
            cost > 0 ? money(cost) : "-",
            money(gasto),
            ...(showRoas ? [gasto > 0 ? formatRoas(getRoas(row)) : "-"] : []),
          ],
        };
      });

      const footerRows = [
        {
          kind: "average" as const,
          values: [
            "Promedio",
            "-",
            formatNumber(totals.contactos / rowAverageDivisor),
            formatPercent(totals.pctInicioConversacion / rowAverageDivisor),
            formatNumber(totals.mensajes / rowAverageDivisor),
            formatNumber(totals.cargas / rowAverageDivisor),
            money(totals.montoCargado / rowAverageDivisor),
            formatPercent(totals.pctCarga / rowAverageDivisor),
            formatPercent(totals.pctRecarga / rowAverageDivisor),
            "-",
            money(totals.gasto / rowAverageDivisor),
            ...(showRoas ? [totals.roasCount > 0 ? formatRoas(totals.roas / roasAverageDivisor) : "-"] : []),
          ],
        },
        {
          kind: "total" as const,
          values: [
            "Totales",
            "-",
            formatNumber(totals.contactos),
            "-",
            formatNumber(totals.mensajes),
            formatNumber(totals.cargas),
            money(totals.montoCargado),
            "-",
            "-",
            "-",
            money(totals.gasto),
            ...(showRoas ? [totals.gasto > 0 ? formatRoas(totals.montoCargado / totals.gasto) : "-"] : []),
          ],
        },
      ];

      const drawPageBackground = () => {
        doc.setFillColor(...paper);
        doc.rect(0, 0, pageWidth, pageHeight, "F");
      };

      const drawHeader = () => {
        doc.setFillColor(...primaryDark);
        doc.roundedRect(margin, 9, tableWidth, 30, 4, 4, "F");
        doc.setFillColor(...primary);
        doc.rect(margin + 8, 35.8, tableWidth - 16, 1.2, "F");
        doc.setTextColor(255, 255, 255);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(17);
        doc.text(fitText(visibleTitle, 145), margin + 8, 21);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8);
        doc.setTextColor(...muted);
        doc.text("Reporte de rendimiento para los filtros aplicados", margin + 8, 29);

        doc.setFontSize(7.2);
        let chipX = pageWidth - margin - 8;
        let chipY = 18;
        filters.slice().reverse().forEach((filter) => {
          const chipText = fitText(filter, 64);
          const chipWidth = Math.min(doc.getTextWidth(chipText) + 8, 68);
          if (chipX - chipWidth < margin + 128) {
            chipX = pageWidth - margin - 8;
            chipY += 7.2;
          }
          chipX -= chipWidth;
          doc.setFillColor(...secondaryDark);
          doc.setDrawColor(...border);
          doc.roundedRect(chipX, chipY - 4.5, chipWidth, 6.2, 3, 3, "FD");
          doc.setTextColor(...text);
          doc.text(chipText, chipX + 4, chipY);
          chipX -= 3;
        });
      };

      const drawSummary = (startY: number) => {
        const cards = [
          { label: "Contactos", value: formatNumber(totals.contactos) },
          { label: "Mensajes", value: formatNumber(totals.mensajes) },
          { label: "Cargas", value: formatNumber(totals.cargas) },
          { label: "Monto cargado", value: money(totals.montoCargado) },
        ];
        const gap = 3.2;
        const cardWidth = (tableWidth - gap * 3) / 4;
        cards.forEach((card, index) => {
          const x = margin + index * (cardWidth + gap);
          doc.setFillColor(...secondaryDark);
          doc.setDrawColor(...border);
          doc.roundedRect(x, startY, cardWidth, 15.5, 3, 3, "FD");
          doc.setFont("helvetica", "bold");
          doc.setFontSize(6.3);
          doc.setTextColor(...muted);
          doc.text(card.label.toUpperCase(), x + 4, startY + 5.2);
          doc.setFontSize(10.5);
          doc.setTextColor(...text);
          doc.text(fitText(card.value, cardWidth - 8), x + 4, startY + 11.8);
        });
      };

      const drawTableHead = (startY: number) => {
        let x = margin;
        doc.setFont("helvetica", "bold");
        doc.setFontSize(5.7);
        normalizedColumns.forEach((column) => {
          doc.setFillColor(...tableHead);
          doc.setDrawColor(...border);
          doc.rect(x, startY, column.width, 8.5, "FD");
          doc.setTextColor(...text);
          const labelLines = fitLines(column.label, column.width - 2.5, 2);
          const textX = column.align === "left" ? x + 2.2 : x + (column.width / 2);
          doc.text(labelLines, textX, startY + (labelLines.length > 1 ? 3.4 : 5.5), { align: column.align });
          x += column.width;
        });
      };

      const drawRow = (values: string[], startY: number, rowIndex: number, kind: "body" | "average" | "total") => {
        let x = margin;
        const rowHeight = kind === "body" ? 7.1 : 7.8;
        const isFooter = kind !== "body";
        const fill = kind === "total" ? [13, 44, 38] : kind === "average" ? [14, 34, 42] : rowIndex % 2 === 0 ? rowEven : rowOdd;
        doc.setFont("helvetica", isFooter ? "bold" : "normal");
        doc.setFontSize(isFooter ? 6.4 : 6.1);
        normalizedColumns.forEach((column, columnIndex) => {
          doc.setFillColor(fill[0], fill[1], fill[2]);
          doc.setDrawColor(...border);
          doc.rect(x, startY, column.width, rowHeight, "FD");
          const rawValue = values[columnIndex] ?? "";
          const isMoneyColumn = ["monto", "gasto"].includes(column.key);
          if (isMoneyColumn) {
            doc.setTextColor(...primary);
          } else {
            doc.setTextColor(...text);
          }
          const clipped = fitText(rawValue, column.width - 3);
          const textX = column.align === "left" ? x + 2.2 : x + (column.width / 2);
          doc.text(clipped, textX, startY + 4.8, { align: column.align });
          x += column.width;
        });
        return rowHeight;
      };

      const drawPageFooter = () => {
        const pageNumber = doc.getNumberOfPages();
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7);
        doc.setTextColor(...muted);
        doc.text(`Pagina ${pageNumber}`, pageWidth - margin, pageHeight - 5, { align: "right" });
      };

      drawPageBackground();
      drawHeader();
      drawSummary(44);
      let y = 67;
      drawTableHead(y);
      y += 8.5;

      const allRows = tableRows.length > 0 ? tableRows : [{ kind: "body" as const, values: ["No hay datos para los filtros aplicados.", ...Array(normalizedColumns.length - 1).fill("")] }];
      const rowsToDraw = [...allRows, ...footerRows];
      rowsToDraw.forEach((row, rowIndex) => {
        const neededHeight = row.kind === "body" ? 7.1 : 7.8;
        if (y + neededHeight > pageHeight - 12) {
          drawPageFooter();
          doc.addPage("a3", "landscape");
          drawPageBackground();
          drawHeader();
          y = 16;
          drawTableHead(y);
          y += 8.5;
        }
        y += drawRow(row.values, y, rowIndex, row.kind);
      });
      drawPageFooter();

      doc.save(safeFilename);
    } catch (error) {
      console.error("Error exporting performance PDF", error);
      setError("No se pudo generar el PDF. Intentá nuevamente en unos segundos.");
    }
  };

  const SortHeader = ({ sort, children }: { sort: SortKey; children: ReactNode }) => (
    <button
      type="button"
      onClick={() => toggleSort(sort)}
      className="inline-flex w-full items-center justify-center gap-0.5 text-center font-medium leading-tight text-zinc-300 transition hover:text-zinc-100"
      title="Ordenar columna"
    >
      <span>{children}</span>
      <span className={sortKey === sort ? "text-zinc-100" : "text-zinc-600"}>{sortIcon(sort)}</span>
    </button>
  );

  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-3 sm:p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h3 className="w-full shrink-0 text-sm font-semibold text-zinc-100 md:w-auto md:mr-1">{reportLabel}</h3>
        {!useGlobalFilters && (
          <>
        <CustomSelect
          value={month}
          options={monthSelectOptions}
          onChange={(nextValue) => setMonth(nextValue || currentMonthValue())}
          className="w-full shrink-0 sm:w-[126px]"
          buttonClassName="h-8 bg-zinc-950 text-xs font-medium"
          title="Seleccionar mes"
        />
        <CustomSelect
          value={landingFilter}
          options={[
            { value: "__all__", label: "Todas las landings" },
            ...landingOptions.map((option) => ({
              value: option.id,
              label: option.name || "Landing sin nombre",
            })),
          ]}
          onChange={(nextValue) => setLandingFilter(nextValue || "__all__")}
          className="w-full shrink-0 sm:w-[180px] lg:w-[190px]"
          buttonClassName="h-8 bg-zinc-950 text-xs font-medium"
          title="Filtrar desempeno por landing"
        />
        <button
          type="button"
          onClick={() => setMetaAdsOnly((value) => !value)}
          aria-pressed={metaAdsOnly}
          className="inline-flex h-8 w-full shrink-0 items-center justify-between gap-2 rounded-lg border border-zinc-700 bg-zinc-950 px-2 text-[11px] font-medium text-zinc-300 transition hover:border-zinc-600 sm:w-auto sm:justify-start"
          title="Filtrar metricas por origen Meta Ads"
        >
          <span>Meta Ads</span>
          <span className={`relative inline-flex h-4 w-7 rounded-full border transition ${metaAdsOnly ? "border-cyan-400/60 bg-cyan-500/30" : "border-zinc-600 bg-zinc-800"}`}>
            <span className={`absolute top-0.5 h-2.5 w-2.5 rounded-full transition ${metaAdsOnly ? "left-3.5 bg-cyan-300" : "left-0.5 bg-zinc-400"}`} />
          </span>
        </button>
          </>
        )}
        <input
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder={managerDirectory ? "Buscar gerente o ID..." : "Buscar gerencia o ID..."}
          aria-label={managerDirectory ? "Buscar gerente por nombre o ID" : "Buscar gerencia por nombre o ID"}
          className="h-8 w-full min-w-0 shrink-0 rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-xs text-zinc-100 placeholder:text-zinc-500 md:ml-auto md:w-[190px] lg:w-[205px]"
        />
        <button
          type="button"
          onClick={() => void loadMonth()}
          disabled={effectiveLoading}
          className="h-8 w-full shrink-0 rounded-lg border border-zinc-700 bg-zinc-800 px-3 text-xs font-medium text-zinc-200 transition hover:bg-zinc-700 disabled:opacity-60 sm:w-[104px]"
        >
          {effectiveLoading ? "Actualizando..." : "Actualizar"}
        </button>
        <button
          type="button"
          onClick={exportPdf}
          disabled={effectiveLoading}
          className="h-8 w-full shrink-0 rounded-lg border border-emerald-700 bg-emerald-900/20 px-3 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-900/35 disabled:opacity-60 sm:w-[108px]"
        >
          Exportar PDF
        </button>
      </div>

      {error ? (
        <p className="rounded-lg border border-red-900/50 bg-red-950/30 px-3 py-2 text-xs text-red-300">{error}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-zinc-700">
          <table className="min-w-[1080px] table-fixed text-[9.5px] leading-tight md:min-w-full lg:text-[10px]">
            <colgroup>
              <col className={showRoas ? "w-[12%]" : "w-[14%]"} />
              <col className={showRoas ? "w-[10%]" : "w-[11%]"} />
              <col className={showRoas ? "w-[7%]" : "w-[8%]"} />
              <col className={showRoas ? "w-[9%]" : "w-[10%]"} />
              <col className={showRoas ? "w-[7%]" : "w-[8%]"} />
              <col className={showRoas ? "w-[6%]" : "w-[7%]"} />
              <col className={showRoas ? "w-[9%]" : "w-[10%]"} />
              <col className={showRoas ? "w-[7%]" : "w-[8%]"} />
              <col className={showRoas ? "w-[7%]" : "w-[8%]"} />
              <col className={showRoas ? "w-[11%]" : "w-[10%]"} />
              <col className={showRoas ? "w-[8%]" : "w-[6%]"} />
              {showRoas && <col className="w-[7%]" />}
            </colgroup>
            <thead className="bg-zinc-800/95">
              <tr>
                <th className="px-1.5 py-2"><SortHeader sort="label">{groupLabel}</SortHeader></th>
                <th className="px-1.5 py-2">
                  <SortHeader sort="disponibilidad">Disponibilidad</SortHeader>
                </th>
                <th className="px-1.5 py-2"><SortHeader sort="contactos">Contactos</SortHeader></th>
                <th className="px-1.5 py-2"><SortHeader sort="pctInicioConversacion">% inicio conversación</SortHeader></th>
                <th className="px-1.5 py-2"><SortHeader sort="mensajes">Mensajes</SortHeader></th>
                <th className="px-1.5 py-2"><SortHeader sort="cargas">Cargas</SortHeader></th>
                <th className="px-1.5 py-2"><SortHeader sort="montoCargado">Monto</SortHeader></th>
                <th className="px-1.5 py-2"><SortHeader sort="pctCarga">% Carga</SortHeader></th>
                <th className="px-1.5 py-2"><SortHeader sort="pctRecarga">% Recarga</SortHeader></th>
                <th className="px-1.5 py-2">
                  <div className="flex flex-col items-center gap-1.5">
                    <SortHeader sort="cost">Costo/msj ({currency})</SortHeader>
                    <div className="flex w-full items-center justify-center gap-1">
                      <input
                        value={globalCost}
                        onChange={(e) => setGlobalCost(e.target.value)}
                        inputMode="decimal"
                        placeholder="0"
                        aria-label={`Costo por mensaje general en ${currency}`}
                        className="h-7 w-12 rounded border border-zinc-700 bg-zinc-950 px-1.5 text-center text-[10px] font-normal text-zinc-100 placeholder:text-zinc-500"
                      />
                      <button
                        type="button"
                        onClick={applyGlobalCost}
                        className="h-7 rounded border border-zinc-700 bg-zinc-800 px-1.5 text-[10px] font-medium text-zinc-200 transition hover:bg-zinc-700"
                      >
                        Aplicar
                      </button>
                    </div>
                  </div>
                </th>
                <th className="px-1.5 py-2"><SortHeader sort="gasto">Gasto</SortHeader></th>
                {showRoas && <th className="px-1.5 py-2"><SortHeader sort="roas">ROAS</SortHeader></th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800">
              {visiblePerformanceRows.length === 0 ? (
                <tr>
                  <td colSpan={columnCount} className="px-3 py-8 text-center text-zinc-500">
                    {managerDirectory
                      ? "No hay resultados por gerente."
                      : searchTerm.trim()
                        ? "No hay gerencias que coincidan con la busqueda."
                        : "No hay gerencias configuradas para comparar."}
                  </td>
                </tr>
              ) : sortedRows.map((row) => {
                const costKey = `${month}::${row.key}`;
                const costRaw = costByGerencia[costKey] ?? "";
                const gasto = getGasto(row);
                const roas = getRoas(row);
                return (
                  <tr key={row.key} className="bg-zinc-950/40">
                    <td className="px-1.5 py-2 text-center font-medium text-zinc-100" title={row.label}>
                      <div className="truncate">{row.label}</div>
                    </td>
                    <td
                      className="px-1.5 py-2 text-center text-zinc-200"
                      title="Porcentaje de solicitudes reales donde la gerencia era candidata y tenia al menos un telefono activo."
                    >
                      {formatOptionalPercent(row.disponibilidad)}
                    </td>
                    <td className="px-1.5 py-2 text-center text-zinc-200">{formatNumber(row.contactos)}</td>
                    <td className="px-1.5 py-2 text-center text-zinc-200">{formatPercent(row.pctInicioConversacion)}</td>
                    <td className="px-1.5 py-2 text-center text-amber-300">{formatNumber(row.mensajes)}</td>
                    <td className="px-1.5 py-2 text-center text-sky-300">{formatNumber(row.cargas)}</td>
                    <td className="px-1.5 py-2 text-center font-semibold text-emerald-300">{formatCurrencyAmount(row.montoCargado, currency)}</td>
                    <td className="px-1.5 py-2 text-center text-zinc-200">{formatPercent(row.pctCarga)}</td>
                    <td className="px-1.5 py-2 text-center text-zinc-200">{formatPercent(row.pctRecarga)}</td>
                    <td className="px-1.5 py-2 text-center">
                      {row.key === UNKNOWN_MANAGER ? "–" : <input
                        value={costRaw}
                        onChange={(e) => {
                          const value = e.target.value;
                          setCostByGerencia((prev) => ({ ...prev, [costKey]: value }));
                        }}
                        inputMode="decimal"
                        placeholder="0"
                        className="h-7 w-16 rounded border border-zinc-700 bg-zinc-900 px-1.5 text-center text-[10px] text-zinc-100"
                      />}
                    </td>
                    <td className="px-1.5 py-2 text-center font-semibold text-emerald-300">{formatCurrencyAmount(gasto, currency)}</td>
                    {showRoas && (
                      <td className="px-1.5 py-2 text-center font-semibold text-cyan-300">
                        {gasto > 0 ? formatRoas(roas) : "-"}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="border-t border-zinc-700 bg-zinc-900/80">
              <tr>
                <td className="px-1.5 py-2 text-center font-semibold text-zinc-100">Promedio</td>
                <td className="px-1.5 py-2 text-center text-zinc-500">-</td>
                <td className="px-1.5 py-2 text-center font-semibold text-zinc-200">{formatNumber(totals.contactos / rowAverageDivisor)}</td>
                <td className="px-1.5 py-2 text-center font-semibold text-zinc-200">
                  {formatPercent(totals.pctInicioConversacion / rowAverageDivisor)}
                </td>
                <td className="px-1.5 py-2 text-center font-semibold text-amber-300">{formatNumber(totals.mensajes / rowAverageDivisor)}</td>
                <td className="px-1.5 py-2 text-center font-semibold text-sky-300">{formatNumber(totals.cargas / rowAverageDivisor)}</td>
                <td className="px-1.5 py-2 text-center font-semibold text-emerald-300">{formatCurrencyAmount(totals.montoCargado / rowAverageDivisor, currency)}</td>
                <td className="px-1.5 py-2 text-center font-semibold text-zinc-200">{formatPercent(totals.pctCarga / rowAverageDivisor)}</td>
                <td className="px-1.5 py-2 text-center font-semibold text-zinc-200">{formatPercent(totals.pctRecarga / rowAverageDivisor)}</td>
                <td className="px-1.5 py-2 text-center text-zinc-500">-</td>
                <td className="px-1.5 py-2 text-center font-semibold text-emerald-300">{formatCurrencyAmount(totals.gasto / rowAverageDivisor, currency)}</td>
                {showRoas && (
                  <td className="px-1.5 py-2 text-center font-semibold text-cyan-300">
                    {totals.roasCount > 0 ? formatRoas(totals.roas / roasAverageDivisor) : "-"}
                  </td>
                )}
              </tr>
              <tr className="border-t border-zinc-800/80">
                <td className="px-1.5 py-2 text-center font-semibold text-zinc-100">Totales</td>
                <td className="px-1.5 py-2 text-center text-zinc-500">-</td>
                <td className="px-1.5 py-2 text-center font-semibold text-zinc-200">{formatNumber(totals.contactos)}</td>
                <td className="px-1.5 py-2 text-center text-zinc-500">-</td>
                <td className="px-1.5 py-2 text-center font-semibold text-amber-300">{formatNumber(totals.mensajes)}</td>
                <td className="px-1.5 py-2 text-center font-semibold text-sky-300">{formatNumber(totals.cargas)}</td>
                <td className="px-1.5 py-2 text-center font-semibold text-emerald-300">{formatCurrencyAmount(totals.montoCargado, currency)}</td>
                <td className="px-1.5 py-2 text-center text-zinc-500">-</td>
                <td className="px-1.5 py-2 text-center text-zinc-500">-</td>
                <td className="px-1.5 py-2 text-center text-zinc-500">-</td>
                <td className="px-1.5 py-2 text-center font-semibold text-emerald-300">{formatCurrencyAmount(totals.gasto, currency)}</td>
                {showRoas && (
                  <td className="px-1.5 py-2 text-center font-semibold text-cyan-300">
                    {totals.gasto > 0 ? formatRoas(totals.montoCargado / totals.gasto) : "-"}
                  </td>
                )}
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </section>
  );
}
