import type { DateRange } from "@/components/conversiones/DateRangeFilter";
import type { ConversionRow } from "@/lib/conversionsDb";
import { isRepeatPurchase } from "@/lib/conversionJourneyStats";
import { internalConversionStage, internalEventName, internalEventNameForStage, projectInternalConversion } from "@/lib/internalConversionEvents";
import { capiColumnsFor, selectedConversionEvent } from "./conversionCapiColumns";
import { conversionMilestones, isMilestoneColumn, milestonePayloadColumns } from "./conversionMilestones";

const ADDITIONAL_TRACE_COLUMNS = [
  "view_content_event_id", "view_content_event_time", "view_content_status_capi", "view_content_payload_raw",
  "initiate_checkout_event_id", "initiate_checkout_event_time", "initiate_checkout_status_capi", "initiate_checkout_payload_raw",
  "mkt_username_requested_at", "mkt_username_sent_at",
] as const;

export const ALL_COLUMNS = [
  "phone","email","form_fn","form_ln","form_email","form_phone","fn","ln","ct","st","zip","country","fbp","fbc","from_meta_ads","meta_pixel_id","pixel_id","dataset_id","pixel_attribution_source","pixel_attribution_conversion_id","source_platform","ctwa_clid","atrio_id","atrio_client_id","atrio_slug","atrio_players_id",
  "contact_event_id","contact_event_time","sendContactPixel","contact_payload_raw","lead_event_id","lead_event_time","lead_payload_raw",
  "purchase_event_id","purchase_event_time","purchase_payload_raw","timestamp","clientIP","agentuser",
  "estado","valor","currency","workspace_resolution_source","purchase_type","purchase_capi_route","purchase_capi_route_reason","contact_status_capi","lead_status_capi","registration_status_capi","purchase_status_capi",
  "observaciones","external_id","test_event_code","landing","landing_resolution","facebook","portofolio","cp","campana","conjunto","anuncio","utm_campaign","telefono_asignado","assigned_gerencia_label","promo_code",
  "lead_bot_phone","lead_player_username","lead_agency_id","lead_gerencia_label","lead_incoming_promo_code","lead_atrio_id","lead_atrio_players_id","lead_attribution_status","lead_attribution_conversion_id",
  "registration_event_id","registration_event_time","registration_player_username","registration_payload_raw",
  "registration_bot_phone","registration_agency_id","registration_gerencia_label","registration_incoming_promo_code","registration_atrio_id","registration_atrio_players_id","registration_attribution_status","registration_attribution_conversion_id",
  "purchase_bot_phone","purchase_player_username","purchase_agency_id","purchase_gerencia_label","purchase_incoming_promo_code","purchase_atrio_id","purchase_atrio_players_id","purchase_attribution_status","purchase_attribution_conversion_id",
  "device_type","geo_city","geo_region","geo_country","geo_source",
  "cuit_cuil","inferred_sex","sex_source",
  "internal_event","meta_origin_evidence",
  "cta_clicked_event_id","cta_clicked_event_time","conversation_started_event_id","conversation_started_event_time","purchase_confirmed_event_id","purchase_confirmed_event_time",
  ...ADDITIONAL_TRACE_COLUMNS, "confirmed_registration_event_time", "gateway_entry_event_time",
] as const;

export type ConversionColumnKey = (typeof ALL_COLUMNS)[number];

export type ConversionTableView = "technical" | "friendly";

export const ATTRIBUTION_DETAIL_COLUMNS = [
  "lead_gerencia_label", "lead_attribution_conversion_id", "purchase_gerencia_label", "purchase_attribution_conversion_id",
] as const satisfies readonly ConversionColumnKey[];

const DETAIL_ONLY_COLUMNS = new Set<ConversionColumnKey>([
  "lead_bot_phone", "lead_agency_id", "lead_incoming_promo_code",
  "purchase_bot_phone", "purchase_agency_id", "purchase_incoming_promo_code",
  "lead_player_username", "lead_atrio_id", "lead_atrio_players_id",
  "registration_bot_phone", "registration_player_username", "registration_agency_id",
  "registration_incoming_promo_code", "registration_atrio_id", "registration_atrio_players_id",
  "purchase_player_username", "purchase_atrio_id", "purchase_atrio_players_id",
  "contact_event_time", "lead_event_time", "registration_event_time", "purchase_event_time",
  ...Object.values(milestonePayloadColumns),
  ...ATTRIBUTION_DETAIL_COLUMNS,
]);

const GROUPED_TABLE_COLUMNS: readonly ConversionColumnKey[] = [
  ...capiColumnsFor("view_content"),
  "cta_clicked_event_time", "sendContactPixel", ...capiColumnsFor("contact"),
  "confirmed_registration_event_time", ...capiColumnsFor("registration"),
  "gateway_entry_event_time",
  "conversation_started_event_time", ...capiColumnsFor("lead"),
  "mkt_username_requested_at", "mkt_username_sent_at",
  ...capiColumnsFor("initiate_checkout"),
  "purchase_confirmed_event_time", ...capiColumnsFor("purchase"),
];
const groupedTableColumns = new Set<ConversionColumnKey>(GROUPED_TABLE_COLUMNS);

function orderTableColumns(columns: readonly ConversionColumnKey[]): ConversionColumnKey[] {
  const visible = columns.filter(column => !DETAIL_ONLY_COLUMNS.has(column));
  const enabled = new Set(visible);
  return [...visible.filter(column => !groupedTableColumns.has(column)),
    ...GROUPED_TABLE_COLUMNS.filter(column => enabled.has(column))];
}

export const CONFIGURABLE_COLUMNS = orderTableColumns(ALL_COLUMNS);

export function clearConfiguredTableColumns(current: ReadonlySet<ConversionColumnKey>) {
  return new Set([...current].filter(column => DETAIL_ONLY_COLUMNS.has(column)));
}

export function columnsForInteractiveTable(columns: readonly ConversionColumnKey[], view: ConversionTableView) {
  const visible = new Set(columnsForTableView(columns, view));
  return orderTableColumns(view === "technical" ? columns : [...visible, ...columns.filter(column =>
    isMilestoneColumn(column) && !visible.has(column))]);
}

/** La vista técnica suma al final la columna «Detalle». */
export function interactiveTableColumnCount(columns: readonly ConversionColumnKey[], view: "technical" | "friendly" = "friendly") {
  return 3 + columns.length + columns.filter(isMilestoneColumn).length + (view === "technical" ? 1 : 0);
}

export const FRIENDLY_HIDDEN_COLUMNS = new Set<ConversionColumnKey>([
  "zip",
  "form_fn",
  "form_ln",
  "form_email",
  "form_phone",
  "fbc",
  "fbp",
  "dataset_id",
  "source_platform",
  "ctwa_clid",
  "atrio_id",
  "atrio_client_id",
  "atrio_slug",
  "atrio_players_id",
  "contact_event_id",
  "contact_event_time",
  "sendContactPixel",
  "contact_payload_raw",
  "lead_event_id",
  "lead_event_time",
  "lead_payload_raw",
  "purchase_event_id",
  "purchase_event_time",
  "purchase_payload_raw",
  "clientIP",
  "agentuser",
  "purchase_capi_route",
  "purchase_capi_route_reason",
  "contact_status_capi",
  "lead_status_capi",
  "registration_status_capi",
  "purchase_status_capi",
  "observaciones",
  "device_type",
  "geo_city",
  "geo_region",
  "geo_country",
  "geo_source",
  "cuit_cuil",
  "inferred_sex",
  "sex_source",
  "external_id",
  "test_event_code",
  "lead_bot_phone",
  "lead_player_username",
  "lead_agency_id",
  "lead_gerencia_label",
  "lead_incoming_promo_code",
  "lead_atrio_id",
  "lead_atrio_players_id",
  "lead_attribution_status",
  "lead_attribution_conversion_id",
  "registration_event_id",
  "registration_event_time",
  "registration_player_username",
  "registration_payload_raw",
  "registration_bot_phone",
  "registration_agency_id",
  "registration_gerencia_label",
  "registration_incoming_promo_code",
  "registration_atrio_id",
  "registration_atrio_players_id",
  "registration_attribution_status",
  "registration_attribution_conversion_id",
  "purchase_bot_phone",
  "purchase_player_username",
  "purchase_agency_id",
  "purchase_gerencia_label",
  "purchase_incoming_promo_code",
  "purchase_atrio_id",
  "purchase_atrio_players_id",
  "purchase_attribution_status",
  "purchase_attribution_conversion_id",
  "cta_clicked_event_id", "cta_clicked_event_time",
  "confirmed_registration_event_time", "gateway_entry_event_time",
  "conversation_started_event_id", "conversation_started_event_time",
  "purchase_confirmed_event_id", "purchase_confirmed_event_time",
  ...ADDITIONAL_TRACE_COLUMNS,
]);

const FRIENDLY_COLUMN_LABELS: Record<ConversionColumnKey, string> = {
  confirmed_registration_event_time: "Cuenta creada",
  gateway_entry_event_time: "Ingresó al gateway",
  phone: "Teléfono",
  email: "Correo electrónico",
  form_fn: "Nombre formulario",
  form_ln: "Apellido formulario",
  form_email: "Email formulario",
  form_phone: "Teléfono formulario",
  fn: "Nombre",
  ln: "Apellido",
  ct: "Ciudad",
  st: "Provincia",
  zip: "Código postal",
  country: "País",
  fbp: "ID de navegador Meta",
  fbc: "ID de clic Meta",
  from_meta_ads: "Origen Meta Ads",
  meta_pixel_id: "Píxel recibido",
  pixel_id: "Píxel usado para CAPI",
  dataset_id: "Dataset utilizado",
  pixel_attribution_source: "Origen del Pixel",
  pixel_attribution_conversion_id: "Conversión de referencia",
  source_platform: "Plataforma de origen",
  ctwa_clid: "ID de clic a WhatsApp",
  atrio_id: "ID de Atrio",
  atrio_client_id: "Cliente Atrio interno",
  atrio_slug: "Slug de Atrio",
  atrio_players_id: "Jugador Atrio",
  view_content_event_id: "ID de ViewContent",
  view_content_event_time: "Hora de ViewContent",
  view_content_status_capi: "Envío CAPI de ViewContent",
  view_content_payload_raw: "Detalle CAPI de ViewContent",
  initiate_checkout_event_id: "ID de InitiateCheckout",
  initiate_checkout_event_time: "Hora de InitiateCheckout",
  initiate_checkout_status_capi: "Envío CAPI de InitiateCheckout",
  initiate_checkout_payload_raw: "Detalle CAPI de InitiateCheckout",
  mkt_username_requested_at: "Solicitud de usuario por WhatsApp",
  mkt_username_sent_at: "Entrega de usuario por WhatsApp",
  contact_event_id: "ID de captura",
  contact_event_time: "Hora de captura",
  sendContactPixel: "Envío de Contact por Pixel informado",
  contact_payload_raw: "Datos técnicos de Contact",
  lead_event_id: "ID del evento Lead",
  lead_event_time: "Hora del evento Lead",
  lead_payload_raw: "Datos técnicos de Lead",
  purchase_event_id: "ID del evento Purchase",
  purchase_event_time: "Hora del evento Purchase",
  purchase_payload_raw: "Datos técnicos de Purchase",
  timestamp: "Fecha y hora",
  clientIP: "Dirección IP",
  agentuser: "Navegador",
  estado: "Evento Meta seleccionado",
  internal_event: "Etapa interna",
  meta_origin_evidence: "Evidencia de Meta Ads",
  cta_clicked_event_id: "ID interno de Contact",
  cta_clicked_event_time: "Hora interna de Contact",
  conversation_started_event_id: "ID interno del primer mensaje",
  conversation_started_event_time: "Hora interna del primer mensaje",
  purchase_confirmed_event_id: "ID interno de la compra",
  purchase_confirmed_event_time: "Hora interna de la compra",
  valor: "Valor",
  currency: "Workspace",
  workspace_resolution_source: "Como se resolvio el workspace",
  purchase_type: "Tipo de compra",
  purchase_capi_route: "Ruta de Purchase",
  purchase_capi_route_reason: "Motivo de la ruta",
  contact_status_capi: "Envío CAPI de Contact",
  lead_status_capi: "Envío CAPI de Lead",
  registration_status_capi: "Envío CAPI de registro",
  purchase_status_capi: "Envío CAPI de Purchase",
  observaciones: "Observaciones",
  external_id: "ID externo",
  test_event_code: "Test Event Code",
  landing: "Landing",
  landing_resolution: "Resolución de landing",
  facebook: "Facebook",
  portofolio: "Portofolio",
  cp: "Cuenta publicitaria",
  campana: "Campaña",
  conjunto: "Conjunto de anuncios",
  anuncio: "Anuncio",
  utm_campaign: "Campaña UTM",
  telefono_asignado: "Teléfono asignado",
  assigned_gerencia_label: "Gerencia asignada",
  promo_code: "Código promocional",
  lead_bot_phone: "Bot que recibió el Lead",
  lead_agency_id: "Agency ID del Lead",
  lead_gerencia_label: "Gerencia receptora del Lead",
  lead_incoming_promo_code: "Promoción recibida en Lead",
  lead_atrio_id: "ID de Atrio en Lead",
  lead_atrio_players_id: "Jugador Atrio en Lead",
  lead_attribution_status: "Resolución del Lead",
  lead_attribution_conversion_id: "Linaje del Lead",
  purchase_bot_phone: "Bot que recibió la compra",
  purchase_agency_id: "Agency ID de la compra",
  purchase_gerencia_label: "Gerencia receptora de la compra",
  purchase_incoming_promo_code: "Promoción recibida en compra",
  purchase_atrio_id: "ID de Atrio en compra",
  purchase_atrio_players_id: "Jugador Atrio en compra",
  purchase_attribution_status: "Resolución de la compra",
  purchase_attribution_conversion_id: "Linaje de la compra",
  device_type: "Dispositivo",
  geo_city: "Ciudad por geolocalización",
  geo_region: "Provincia por geolocalización",
  geo_country: "País por geolocalización",
  geo_source: "Origen de geolocalización",
  cuit_cuil: "CUIT / CUIL",
  inferred_sex: "Sexo inferido",
  sex_source: "Origen del sexo",
  lead_player_username: "Jugador recibido en Lead",
  registration_event_id: "ID de CompleteRegistration",
  registration_event_time: "Hora de registro completo",
  registration_player_username: "Jugador creado",
  registration_payload_raw: "Datos tecnicos de registro",
  registration_bot_phone: "Bot del registro",
  registration_agency_id: "Agency ID del registro",
  registration_gerencia_label: "Gerencia del registro",
  registration_incoming_promo_code: "Promocion recibida en registro",
  registration_atrio_id: "ID de Atrio en registro",
  registration_atrio_players_id: "Jugador Atrio en registro",
  registration_attribution_status: "Resolucion del registro",
  registration_attribution_conversion_id: "Linaje del registro",
  purchase_player_username: "Jugador recibido en compra",
};

export function columnsForTableView(
  columns: readonly ConversionColumnKey[],
  view: ConversionTableView,
): ConversionColumnKey[] {
  if (view === "technical") return [...columns];
  const visible = columns.filter((column) => !FRIENDLY_HIDDEN_COLUMNS.has(column));
  // Existing saved column preferences must still explain the two meanings.
  if (visible.includes("estado") && !visible.includes("internal_event")) visible.splice(visible.indexOf("estado"), 0, "internal_event");
  return visible;
}

export const COLUMN_NOTES: Partial<Record<ConversionColumnKey | "id", string>> = {
  confirmed_registration_event_time: "Fecha confirmada de creación de la cuenta en el casino.",
  gateway_entry_event_time: "Fecha en que Atrio registró el ingreso visible al gateway.",
  view_content_event_id: "Identificador de ViewContent registrado para este recorrido.",
  view_content_event_time: "Hora Unix del ViewContent más reciente.",
  view_content_status_capi: "Estado del envío de ViewContent a Meta.",
  view_content_payload_raw: "Entradas, solicitudes y respuestas registradas para ViewContent.",
  initiate_checkout_event_id: "Identificador de InitiateCheckout registrado para este recorrido.",
  initiate_checkout_event_time: "Hora Unix del InitiateCheckout más reciente.",
  initiate_checkout_status_capi: "Estado del envío de InitiateCheckout a Meta.",
  initiate_checkout_payload_raw: "Entradas, solicitudes y respuestas registradas para InitiateCheckout.",
  mkt_username_requested_at: "Fecha del pedido de usuario recibido desde API2.",
  mkt_username_sent_at: "Fecha de entrega de usuario informada por API2 tras el mensaje saliente de WhatsApp.",
  id: "ID interno de la fila de conversion en la tabla.",
  timestamp: "Fecha y hora de creacion de la fila (created_at).",
  phone: "Telefono recibido en payload (normalizado a digitos). Puede actualizarse con LEAD/PURCHASE.",
  email: "Email recibido en payload.",
  form_fn: "Nombre escrito en el formulario opcional previo a WhatsApp. Es trazabilidad: LEAD/registro/PURCHASE pueden pisar el campo Nombre principal.",
  form_ln: "Apellido escrito en el formulario opcional previo a WhatsApp. Es trazabilidad: LEAD/registro/PURCHASE pueden pisar el campo Apellido principal.",
  form_email: "Email escrito en el formulario opcional previo a WhatsApp, guardado solo si tiene formato valido.",
  form_phone: "Telefono escrito en el formulario opcional previo a WhatsApp, guardado solo si puede normalizarse como telefono plausible.",
  cuit_cuil: "CUIT/CUIL recibido en payload (normalizado a digitos).",
  inferred_sex: "Sexo inferido desde prefijo CUIT/CUIL: 20/23=male, 27=female, resto=unknown.",
  sex_source: "Origen del sexo inferido: cuit_cuil, name_catalog o unknown.",
  fn: "Nombre (first name) recibido en payload.",
  ln: "Apellido (last name) recibido en payload.",
  ct: "Ciudad recibida en payload o enriquecida por geolocalizacion.",
  st: "Provincia/estado recibido en payload o enriquecido por geolocalizacion.",
  zip: "Codigo postal recibido en payload o enriquecido por geolocalizacion.",
  country: "Pais recibido en payload o enriquecido por geolocalizacion.",
  fbp: "Parametro fbp de Meta enviado por la fuente.",
  fbc: "Parametro fbc de Meta enviado por la fuente.",
  from_meta_ads: "Origen publicitario identificado con evidencia registrada. Un utm_campaign por sí solo no acredita Meta Ads.",
  meta_origin_evidence: "Método, parámetros y valores que justificaron la clasificación del origen. No significa que Meta haya atribuido el evento a una campaña.",
  internal_event: "Última etapa interna del recorrido. En Atrio, el saludo automático confirma el ingreso al gateway y el primer mensaje escrito se cuenta por separado.",
  cta_clicked_event_id: "Identidad del CTA interno, conservada aunque Meta reciba Lead o CompleteRegistration.",
  cta_clicked_event_time: "Fecha original del CTA interno en segundos Unix.",
  conversation_started_event_id: "Identidad del primer mensaje humano de este recorrido. No es el Lead publicitario del CTA.",
  conversation_started_event_time: "Fecha original del primer mensaje humano de este recorrido en segundos Unix.",
  purchase_confirmed_event_id: "Identidad de la compra confirmada, con su clasificación first/repeat existente.",
  purchase_confirmed_event_time: "Fecha original de la compra confirmada en segundos Unix.",
  geo_source: "Fuente usada para completar geo: payload, ip, phone_prefix o none.",
  meta_pixel_id: "Pixel ID recibido en el payload de entrada (landing/chatrace/whatsapp_cloud_api/backend).",
  pixel_id: "Pixel ID efectivo usado para CAPI.",
  dataset_id: "Dataset de Meta usado para Conversions API for Business Messaging en recorridos WhatsApp Cloud API.",
  pixel_attribution_source: "Origen confiable usado para resolver el pixel de Purchase: payload, Contact raiz, landing o configuracion unica.",
  pixel_attribution_conversion_id: "UUID de la conversion raiz que aporto el pixel, cuando la atribucion se resolvio por una fila anterior.",
  source_platform: "Origen declarado del payload (ej: landing, chatrace, whatsapp_cloud_api, atrio).",
  ctwa_clid: "Click ID crudo de anuncios Click-to-WhatsApp. Solo se conserva para recorridos Click-to-WhatsApp controlados.",
  atrio_id: "ID unico del cliente/asesor de Atrio asociado al recorrido. Cumple el rol de agency_id para Atrio.",
  atrio_client_id: "UUID interno de la configuracion Atrio seleccionada en el constructor.",
  atrio_slug: "Slug publico de Atrio usado por la landing para redirigir al webchat.",
  atrio_players_id: "Identificador del jugador/cliente dentro de Atrio, si Atrio lo informa.",
  contact_event_id: "ID original de captura para atribucion y deduplicacion. En el CTA de Atrio, el evento publicitario se guarda tambien en Lead o CompleteRegistration; no implica otro envio Contact.",
  contact_event_time: "Fecha original de la captura (unix). El CTA de Atrio conserva esta fecha al registrar su evento elegido.",
  sendContactPixel: "Indicador de Contact por Pixel informado por la fuente. La confirmación de Meta solo se registra para CAPI.",
  contact_payload_raw: "Captura original del CTA para trazabilidad, incluido el evento de Meta congelado cuando el destino es Atrio.",
  lead_event_id: "Event ID del Lead enviado por CAPI.",
  lead_event_time: "Event time (unix) del Lead.",
  lead_payload_raw: "JSON del primer mensaje de WhatsApp, incluidos LEAD histórico y FIRST_CUSTOMER_MESSAGE. En recorridos antiguos también puede contener la captura que originó el Lead de Meta.",
  purchase_event_id: "Event ID del Purchase enviado por CAPI.",
  purchase_event_time: "Event time (unix) del Purchase.",
  purchase_payload_raw: "Payload crudo recibido para action=PURCHASE (trazabilidad).",
  clientIP: "IP recibida en payload (clientIP/client_ip_address).",
  agentuser: "User-Agent recibido en payload (agentuser/client_user_agent).",
  estado: "Último evento Meta seleccionado para un hito registrado. La compra conserva prioridad. Consultar su estado CAPI para conocer la entrega; la etapa operativa se muestra por separado.",
  valor: "Monto de compra/carga recibido para Purchase.",
  currency: "Workspace/moneda asociada a la conversion y al monto (por ejemplo ARS o PYG).",
  workspace_resolution_source: "Nota de trazabilidad sobre la senal usada por backend para separar ARS/PYG.",
  purchase_type: "Tipo de compra: first (primera) o repeat (recompra).",
  purchase_capi_route: "Ruta fijada antes del primer envío de Purchase: website o business_messaging.",
  purchase_capi_route_reason: "Motivo por el que se eligió la ruta de envío de Purchase.",
  contact_status_capi: "Resultado de envio CAPI para Contact. Puede ser omitido si detectamos crawler de Meta.",
  lead_status_capi: "Resultado de envio CAPI para Lead. Puede ser omitido por configuracion del pixel.",
  registration_status_capi: "Resultado de envio CAPI para CompleteRegistration. Por defecto queda omitido hasta activar su switch.",
  purchase_status_capi: "Resultado de envio CAPI para Purchase. Indica si First o Repeat fue omitido por su switch del pixel.",
  observaciones: "Notas internas de procesamiento (tokens de estado/error).",
  external_id: "ID externo de usuario/contacto para matching en Meta (hasheado al enviar).",
  test_event_code: "Codigo de test de Meta (si se envio en modo prueba).",
  landing: "Landing que se mostró al visitante, seleccionada por parámetro, ruta o selección aleatoria.",
  landing_resolution: "Cómo se eligió la landing: parámetro URL, ruta directa o selección automática desde la raíz. Sin dato si no se registró.",
  facebook: "Facebook desde el que se hizo la publicidad, recibido en el parámetro facebook del enlace.",
  portofolio: "Portofolio desde el que se hizo la publicidad, recibido en el parámetro portofolio del enlace.",
  cp: "Cuenta publicitaria desde la que se hizo la publicidad, recibida en el parámetro cp del enlace.",
  campana: "Campaña recibida en el parámetro campana del enlace.",
  conjunto: "Conjunto de anuncios recibido en el parámetro conjunto del enlace.",
  anuncio: "Anuncio recibido en el parámetro anuncio del enlace.",
  utm_campaign: "UTM campaign recibida en payload.",
  telefono_asignado: "Telefono de destino asignado para derivacion (landing/chatrace/whatsapp_cloud_api).",
  assigned_gerencia_label: "Gerencia historica asociada al telefono asignado al momento de crear/procesar la fila.",
  promo_code: "Codigo de promo/track para matchear Contact->Lead->Purchase.",
  lead_bot_phone: "Bot de WhatsApp que realmente recibio el Lead segun el payload.",
  lead_agency_id: "agency_id crudo recibido con el Lead.",
  lead_gerencia_label: "Gerencia resuelta para el receptor real del Lead.",
  lead_incoming_promo_code: "promo_code recibido, aunque no se use por ser incompatible con el receptor.",
  lead_atrio_id: "atrio_id recibido con action=LEAD.",
  lead_atrio_players_id: "players_id recibido con action=LEAD desde Atrio.",
  lead_attribution_status: "Explica como se resolvieron receptor, promo y linaje del Lead.",
  lead_attribution_conversion_id: "Fila confiable usada como linaje para el Lead.",
  purchase_bot_phone: "Bot de WhatsApp que realmente recibio la compra segun el payload.",
  purchase_agency_id: "agency_id crudo recibido con la compra.",
  purchase_gerencia_label: "Gerencia resuelta para el receptor real de la compra.",
  purchase_incoming_promo_code: "promo_code recibido, aunque no se use por ser incompatible con el receptor.",
  purchase_atrio_id: "atrio_id recibido con action=PURCHASE.",
  purchase_atrio_players_id: "players_id recibido con action=PURCHASE desde Atrio.",
  purchase_attribution_status: "Explica como se resolvieron receptor, promo, first/repeat y linaje de la compra.",
  purchase_attribution_conversion_id: "Fila confiable de la misma gerencia usada para heredar la atribucion de la compra.",
  device_type: "Tipo de dispositivo reportado por la fuente (mobile/tablet/desktop).",
  geo_city: "Ciudad enriquecida por geolocalizacion IP.",
  geo_region: "Region/provincia enriquecida por geolocalizacion IP.",
  geo_country: "Pais enriquecido por geolocalizacion IP.",
  lead_player_username: "player_username recibido con action=LEAD. Puede venir vacio o igual al telefono.",
  registration_event_id: "ID de CompleteRegistration recibido o elegido para el CTA de Atrio. El nombre publicitario no prueba por si solo un alta exitosa.",
  registration_event_time: "Event time (unix) del registro completo.",
  registration_player_username: "player_username creado por la gerencia para ese jugador.",
  registration_payload_raw: "Payload crudo recibido para action=COMPLETEREGISTRATION.",
  registration_bot_phone: "Bot de WhatsApp que recibio/creo el registro.",
  registration_agency_id: "agency_id crudo recibido con el registro.",
  registration_gerencia_label: "Gerencia resuelta para el registro.",
  registration_incoming_promo_code: "promo_code recibido en el registro.",
  registration_atrio_id: "atrio_id recibido con action=COMPLETEREGISTRATION.",
  registration_atrio_players_id: "players_id recibido con action=COMPLETEREGISTRATION desde Atrio.",
  registration_attribution_status: "Explica como se vinculo el registro con una fila previa.",
  registration_attribution_conversion_id: "Fila usada como linaje para el registro.",
  purchase_player_username: "player_username recibido con action=PURCHASE.",
};

const FRIENDLY_COLUMN_NOTES: Partial<Record<ConversionColumnKey | "id", string>> = {
  id: "Numero interno del registro para poder ubicarlo rapido.",
  timestamp: "Momento en que se registro este contacto o movimiento.",
  phone: "Telefono del cliente o jugador que llego al sistema.",
  email: "Correo del cliente, si lo tenemos.",
  fn: "Nombre del cliente. Puede venir de WhatsApp, formulario o del bot.",
  ln: "Apellido del cliente, si lo tenemos disponible.",
  ct: "Ciudad informada o detectada para este contacto.",
  st: "Provincia o estado informado o detectado.",
  country: "Pais asociado al contacto.",
  from_meta_ads: "Indica si el recorrido parece venir de una publicidad de Meta.",
  pixel_attribution_source: "De donde tomamos el Pixel usado para atribuir la conversion.",
  pixel_attribution_conversion_id: "Registro anterior usado como referencia para mantener la atribucion.",
  estado: "Evento elegido para Meta. Puede diferir del hito interno y no garantiza que se haya enviado.",
  valor: "Monto cargado o comprado en este evento.",
  currency: "Workspace/moneda donde quedo registrado el movimiento.",
  workspace_resolution_source: "Como decidimos en que workspace guardar el registro.",
  purchase_type: "Indica si fue primera compra o recompra.",
  utm_campaign: "Campana UTM que venia en el enlace, si existia.",
  telefono_asignado: "Telefono o asesor al que derivamos originalmente al cliente.",
  assigned_gerencia_label: "Gerencia a la que se derivo el cliente al inicio del recorrido.",
  promo_code: "Codigo unico usado para unir contacto, lead y compra.",
};

export function columnTooltip(
  col: ConversionColumnKey | "id",
  view: ConversionTableView = "technical",
): string {
  if (view === "friendly") {
    return FRIENDLY_COLUMN_NOTES[col] ?? COLUMN_NOTES[col] ?? String(col);
  }
  return COLUMN_NOTES[col] ?? String(col);
}

export function truncateId(id: string, len = 8): string {
  if (!id) return "-";
  return id.length > len ? `${id.slice(0, len)}...` : id;
}

export function truncateText(value: string, len = 35): string {
  if (!value) return "-";
  return value.length > len ? `${value.slice(0, len)}...` : value;
}

export function formatIntegerWithThousands(value: number): string {
  return new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 }).format(
    Math.max(0, Math.trunc(value || 0)),
  );
}

export function normalizePhone(value: string | null | undefined): string {
  return String(value ?? "").replace(/\D/g, "");
}

type TableSearchRow = Record<string, unknown>;

const TABLE_SEARCH_TEXT_FIELDS = [
  "phone",
  "email",
  "promo_code",
  "external_id",
  "utm_campaign",
  "landing",
  "landing_resolution",
  "facebook",
  "portofolio",
  "cp",
  "campana",
  "conjunto",
  "anuncio",
  "telefono_asignado",
  "assigned_gerencia_label",
  "landing_name",
  "estado",
  "purchase_type",
  "currency",
  "workspace_resolution_source",
  "meta_pixel_id",
  "pixel_id",
  "dataset_id",
  "source_platform",
  "atrio_id",
  "atrio_slug",
  "atrio_players_id",
  "lead_atrio_players_id",
  "purchase_atrio_players_id",
  "device_type",
  "fn",
  "ln",
  "ct",
  "st",
  "country",
  "geo_city",
  "geo_region",
  "geo_country",
  "contact_event_id",
  "lead_event_id",
  "purchase_event_id",
] as const;

export function conversionMatchesTableSearch(row: TableSearchRow, rawSearch: string): boolean {
  const query = rawSearch.trim().toLowerCase();
  if (!query) return true;

  const queryDigits = normalizePhone(query);
  const isPhoneSearch = queryDigits.length >= 8 && /^[\d\s()+.-]+$/.test(rawSearch.trim());
  if (isPhoneSearch) {
    return normalizePhone(String(row.phone ?? "")) === queryDigits
      || [row.facebook, row.portofolio, row.cp].some(value => String(value ?? "").trim().toLowerCase() === query);
  }

  const hay = [...TABLE_SEARCH_TEXT_FIELDS
    .map((field) => field === "landing_resolution" ? `${row[field] || ""} ${landingResolutionLabel(row[field])}` : row[field])
      , displayInternalConversionStage(row), internalEventName(row), displayMetaOriginEvidence(row.meta_origin_evidence)]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return hay.includes(query);
}

export function normalizeSexValue(value: unknown): string {
  const raw = String(value ?? "").trim().toLowerCase();
  if (!raw) return "";
  if (raw === "m" || raw === "male" || raw === "masculino" || raw === "hombre") return "male";
  if (raw === "f" || raw === "female" || raw === "femenino" || raw === "mujer") return "female";
  return "unknown";
}

export const displayConversionStage = selectedConversionEvent;

type ColorRow = Parameters<typeof selectedConversionEvent>[0] & Parameters<typeof internalEventName>[0] & {
  observaciones?: string | null;
  purchase_type?: string | null;
};

export function conversionRowColor(row: ColorRow, stage?: ReturnType<typeof internalConversionStage>): string {
  const selected = selectedConversionEvent(row);
  if (selected === "purchase" || (stage ?? internalConversionStage(row)) === "purchase") {
    return isRepeatPurchase(row) ? "bg-violet-950/20" : "bg-rose-950/18";
  }
  switch (selected) {
    case "InitiateCheckout": return "bg-emerald-950/25";
    case "CompleteRegistration": return "bg-sky-950/25";
    case "LeadSubmitted":
    case "lead": return "bg-amber-950/18";
    case "ViewContent":
    case "contact":
    default: return "bg-zinc-950/40";
  }
}

export function internalColumnValue(row: ConversionRow, column: ConversionColumnKey): string | undefined {
  switch (column) {
    case "cta_clicked_event_id":
    case "conversation_started_event_id":
    case "purchase_confirmed_event_id":
    case "lead_player_username":
    case "purchase_player_username":
    case "registration_player_username":
    case "registration_bot_phone":
    case "registration_agency_id":
    case "registration_gerencia_label":
    case "registration_incoming_promo_code":
    case "registration_attribution_status":
    case "registration_attribution_conversion_id":
      return String(row[column] ?? "") || "-";
  }
}

function internalMilestoneKey(row: Pick<ConversionRow, "mkt_username_requested_at" | "mkt_username_sent_at">,
  stage: ReturnType<typeof internalConversionStage>) {
  return stage !== "purchase" && row.mkt_username_sent_at ? "username_sent"
    : stage !== "purchase" && row.mkt_username_requested_at ? "username_requested" : internalEventNameForStage(stage);
}

export function prepareConversionTableRow(row: ConversionRow) {
  const projected = projectInternalConversion(row);
  const stage = internalConversionStage(projected);
  return { projected, stage, currentMilestone: internalMilestoneKey(row, stage) } as const;
}

export function formatInternalConversionStage(key: string, technical: boolean): string {
  return (technical ? key : Object.values(conversionMilestones).find(milestone => milestone.key === key)?.label) || "Sin medición";
}

export function displayInternalConversionStage(row: Parameters<typeof internalEventName>[0] &
  Pick<ConversionRow, "mkt_username_requested_at" | "mkt_username_sent_at">, technical = false): string {
  return formatInternalConversionStage(internalMilestoneKey(row, internalConversionStage(row)), technical);
}

export function displayMetaOriginEvidence(value: unknown, technical = false): string {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "Sin evidencia registrada";
  const evidence = value as { classification?: unknown; method?: unknown; parameters?: unknown };
  if (technical) return JSON.stringify(value);
  if (evidence.classification !== "meta_ads") return "Origen no identificado";
  const parameters = Array.isArray(evidence.parameters) ? evidence.parameters.filter(item => typeof item === "string").join(", ") : "";
  return `${String(evidence.method || "Meta Ads")}${parameters ? ` · ${parameters}` : ""}`;
}

export function todayRange(): DateRange {
  const now = new Date();
  return {
    start: new Date(now.getFullYear(), now.getMonth(), now.getDate()),
    end: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999),
  };
}

export function isSameDateRange(a: DateRange | null, b: DateRange | null): boolean {
  if (a === null && b === null) return true;
  if (a === null || b === null) return false;
  return a.start.getTime() === b.start.getTime() && a.end.getTime() === b.end.getTime();
}

export function sexLabel(value: string): string {
  if (value === "male") return "Masculino";
  if (value === "female") return "Femenino";
  return "Sin inferir";
}

export function columnLabel(
  col: ConversionColumnKey,
  view: ConversionTableView = "technical",
): string {
  if (isMilestoneColumn(col)) return view === "friendly" ? conversionMilestones[col].label : col;
  if (view === "friendly") return FRIENDLY_COLUMN_LABELS[col];
  if (col === "contact_payload_raw") return "cta_input_payload";
  if (col === "lead_payload_raw") return "conversation_input_payload";
  if (col === "lead_attribution_status") return "conversation_attribution_status";
  if (col === "purchase_payload_raw") return "purchase_confirmed_input_payload";
  if (col === "landing_resolution") return "Resolución de landing";
  if (col === "currency") return "Workspace";
  if (col === "workspace_resolution_source") return "Como se resolvio el workspace";
  if (col === "assigned_gerencia_label") return "Nombre gerencia (ID)";
  return col;
}

export function landingResolutionLabel(value: unknown): string {
  if (value === "url_parameter") return "Parámetro URL";
  if (value === "path") return "Ruta";
  if (value === "automatic") return "Automática";
  return "Sin dato";
}

export function friendlyPurchaseType(value: unknown): string {
  const normalized = String(value ?? "").trim().toLowerCase();
  if (normalized === "first") return "Primera compra";
  if (normalized === "repeat") return "Recompra";
  return normalized || "-";
}

export function friendlySourcePlatform(value: unknown): string {
  const normalized = String(value ?? "").trim().toLowerCase();
  if (normalized === "landing") return "Landing";
  if (normalized === "chatrace") return "Chatrace";
  if (normalized === "whatsapp_cloud_api") return "WhatsApp Cloud API";
  if (normalized === "atrio") return "Atrio";
  return normalized || "-";
}

export function friendlyPixelAttributionSource(value: unknown): string {
  const normalized = String(value ?? "").trim().toLowerCase();
  const labels: Record<string, string> = {
    explicit_payload: "Evento recibido",
    stored_attribution: "Atribución guardada",
    contact_context: "Contact de origen",
    explicit_stored_payload: "Evento anterior",
    chatrace_context: "Contexto de Chatrace",
    promo_root: "Promoción de origen",
    landing_id: "Landing asignada",
    landing_tag: "Etiqueta de la landing",
    single_configured_pixel: "Único Pixel configurado",
  };
  return labels[normalized] ?? (normalized || "-");
}

export function friendlyWorkspaceResolutionSource(value: unknown): string {
  const normalized = String(value ?? "").trim().toLowerCase();
  const labels: Record<string, string> = {
    payload: "Informado por la landing",
    event_gerencia: "Resuelto por la gerencia receptora",
    lineage: "Heredado del recorrido previo",
    promo_tag: "Detectado por el codigo promocional",
    phone_prefix: "Detectado por el pais del telefono",
    landing: "Detectado por la landing",
    pixel_config: "Detectado por la configuracion del pixel",
    whatsapp_cloud_api_assignment: "Heredado de WhatsApp Cloud API",
    legacy_default: "Registro historico",
  };
  return labels[normalized] ?? (normalized || "-");
}
