// The places a person can ask the search bar for by name: every module and every section (tab) of the menu,
// plus the places inside a screen that people look for by their own name («Registrar una compra interna»,
// «Cierre de la semana», «Tabla de bateo»). Only what this person's role opens, with the names in their language.
// The matching itself is in section-search.ts (it also runs in the browser).
import { MODULES, NAV_GROUPS, type ModuleKey, type NavTab } from "./nav";
import { boardMayOpen, canManageAll, isBoard, isGerencia } from "./permissions";
import { plain, searchPlaces, type Place } from "./section-search";

type U = { role: string; lang: "ES" | "EN" } & Parameters<typeof canManageAll>[0];

const tabOpen = (tab: NavTab, user: U) =>
  (!tab.managerOnly || canManageAll(user)) && (!tab.adminOnly || isGerencia(user)) && (!tab.roles || tab.roles.includes(user.role)) && (!isBoard(user) || boardMayOpen(tab.href));

/**
 * Other names people use for a section. `also` = another name for the whole section: typing exactly that opens it
 * on Enter. `kw` = loose words about what is done there: they find the section, never open it by themselves.
 * Spanish and English together, because a person may type in either whatever the language of their screen.
 */
const WORDS: Record<string, { also?: string[]; kw?: string }> = {
  // MI DÍA
  "/mi-dia": { kw: "asuntos agenda dia inicio" },
  "/mi-dia/panorama": { also: ["panorama"], kw: "lo que viene cuidar" },
  "/mi-plan": { also: ["mi plan", "my plan", "semana", "week", "plan de la semana"], kw: "bloques horas capacidad reserva urgencias planear top 5" },
  "/mi-dia/calendario": { also: ["calendario", "calendar"], kw: "casos fechas" },
  "/mi-dia/reuniones": { also: ["reuniones de teams", "teams", "asistente de notas", "note taker"], kw: "meeting invitacion enlace calificacion sandler carnegie notas resumen" },
  "/mi-dia/equipo": { kw: "comparar personas actividad resultados" },
  "/tasks": { also: ["tareas", "mis pendientes", "tasks", "to do", "todo"], kw: "recordatorios" },
  "/comunicacion": { also: ["mensajes", "whatsapp", "messages"], kw: "llamadas registrar mensaje buzon" },
  "/email": { also: ["enviar correo", "escribir correo", "mandar correo", "send email"], kw: "mail" },
  "/correo/respuestas": { also: ["respuestas de correo"], kw: "correos recibidos contestaron" },
  // MERCADO
  "/mercado": { also: ["mercados", "explorar el mercado", "explorar", "empresas del mercado"], kw: "exploraciones" },
  "/mercado/prospectos": { also: ["prospectos", "prospects", "apollo"], kw: "prospeccion" },
  "/mercado/economia": { kw: "supersociedades financieros estados" },
  "/mercado/fuentes": { also: ["fuentes", "cargar datos"], kw: "importar excel supersociedades" },
  "/accounts": { also: ["cliente", "nuevo cliente", "new customer", "crear cliente"], kw: "nit rut camara empresas" },
  "/contacts": { also: ["contacto", "nuevo contacto", "new contact"], kw: "personas telefonos" },
  "/suppliers": { also: ["proveedor", "nuevo proveedor", "new supplier", "vendors"], kw: "sagrilaft reputacion calificacion" },
  // «Buscar en internet» is a block of this screen that appears once a part is typed: the name leads to the screen.
  "/localizar": { also: ["repuestos", "localizar", "buscar repuesto", "buscar proveedor", "buscar en internet", "buscar repuesto en internet", "buscar por internet", "search the internet", "find supplier", "parts"], kw: "pieza parte foto internet numero vendedores" },
  "/productos": { also: ["producto"], kw: "codigos catalogo" },
  // COMERCIAL
  "/deals": { also: ["necesidad", "nueva necesidad", "new need", "pedidos", "negocios", "oportunidades", "deals"], kw: "tablero solicitud cliente" },
  "/cotizaciones": { also: ["cotizaciones", "cotizacion", "quotes", "quote"], kw: "presentadas decision cliente" },
  "/cotizaciones/seguimientos": { also: ["seguimiento", "follow up"], kw: "recordar cliente pendientes" },
  "/comercial/foco": { also: ["negocios alto valor", "foco", "top 5"], kw: "esagara proteger" },
  "/visitas": { also: ["visita", "viajes", "misiones", "trips"], kw: "viaticos viaje planear" },
  "/comercial/comunicaciones": { also: ["ultimo contacto", "linea de comunicaciones"], kw: "contactar clientes" },
  "/comercial/perfiles": { also: ["diario", "perfiles"], kw: "sandler deseos" },
  "/comercial/dinero": { kw: "dinero camino del dinero" },
  "/comercial/fugas": { also: ["demoras", "fugas"], kw: "dinero retrasos" },
  "/comercial/esagara": { also: ["esagara", "excepciones", "margen"], kw: "umbral aprobacion" },
  "/comercial/metas": { also: ["metas", "mi meta", "goals"], kw: "bateo recetario marcador cartera" },
  "/comercial/presupuesto": { also: ["presupuesto de ventas", "sales budget"], kw: "metas del ano empresas" },
  "/comercial/mejora": { also: ["mejora"] },
  "/comercial/cierres": { also: ["resumen del dia", "resumen de la semana", "resumen del mes"], kw: "cierres" },
  "/comercial/cobertura": { kw: "ausencia respaldo vacaciones" },
  "/comercial/valor": { also: ["atributos"] },
  "/comercial/empresas": { also: ["empresas vendedoras", "companias que venden"], kw: "usa colombia" },
  // OPERACIONES
  "/compras/requerimientos": { also: ["requerimiento", "requerimientos de compra", "purchase requirements"], kw: "aprobacion stock autorizacion" },
  "/compras": { also: ["ordenes de compra", "orden de compra", "ordenes", "ordenes a proveedores", "purchase orders", "supplier po"], kw: "estado cancelar orden proveedor oc" },
  "/compras/internas": { also: ["compra interna", "registrar compra interna", "gastos internos", "internal purchase"], kw: "gasto recibo oficina" },
  "/logistica": { also: ["llegadas", "envios", "logistica", "shipments", "arrivals"], kw: "guia awb tracking embarque transito aduana" },
  "/operaciones/inventario": { also: ["bodega", "inventory"], kw: "existencias" },
  "/operaciones/despachos": { also: ["entregas", "despachos", "deliveries"], kw: "despachar cliente" },
  "/operaciones/sin-despachar": { also: ["sin despachar"] },
  "/operaciones/remisiones": { also: ["remision"], kw: "entregado firmado" },
  "/operaciones/por-facturar": { also: ["por facturar", "sin facturar", "to invoice"], kw: "factura" },
  "/operaciones/garantias": { also: ["garantia", "reclamos", "claims"] },
  "/operaciones/metricas": { also: ["metricas de operaciones"] },
  "/operaciones/transportadores": { also: ["transportador"], kw: "fletes peso tarifas" },
  "/operaciones/configuracion": { also: ["configuracion de operaciones"] },
  // ADMINISTRACIÓN
  "/administracion/documentos": { also: ["documentos", "documentos de contabilidad"], kw: "remision factura elaborar" },
  "/administracion/exposicion": { also: ["riesgo", "exposicion"] },
  "/administracion/tesoreria": { kw: "caja liquidez" },
  "/administracion/cobrar": { also: ["cobrar", "por cobrar", "cartera", "cobros", "collections"], kw: "facturas vencidas cobranza mora" },
  "/administracion/pagos-recibidos": { also: ["pagos de clientes"], kw: "recaudo conciliar" },
  "/administracion/banco": { also: ["extracto", "extractos"], kw: "movimientos" },
  "/administracion/pagar": { also: ["pagar", "por pagar", "facturas de proveedores"] },
  "/administracion/pagos-proveedores": { also: ["pago a proveedor", "pagos proveedores"], kw: "tesoreria aprobar pago" },
  "/administracion/pagos-exterior": { also: ["pagos exterior", "giros"], kw: "transferencia" },
  "/administracion/cupos": { also: ["cupos", "cupo", "credito"] },
  "/administracion/presupuesto": { also: ["presupuesto de gastos"], kw: "gasto" },
  "/administracion/compras-internas": { also: ["aprobar compras internas"], kw: "reporte gastos aprobar" },
  "/administracion/activos": { also: ["activo"], kw: "custodia equipos" },
  "/administracion/obligaciones": { also: ["contratos", "obligaciones"] },
  "/administracion/personas": { also: ["ausencias", "vacaciones"], kw: "datos administrativos" },
  "/administracion/autoridad": { also: ["autoridad", "delegar"] },
  "/administracion/cierre": { also: ["cierre de mes", "cierre mensual"], kw: "comisiones" },
  "/administracion/contabilidad": { also: ["contador"], kw: "archivos siigo" },
  "/administracion/causas-retraso": { also: ["causas"] },
  "/administracion/ia": { also: ["ia", "ai", "llave de ia", "claude"], kw: "llave uso costo" },
  "/administracion/historial": { also: ["historial", "auditoria", "audit"], kw: "quien cambio" },
  // PROYECTOS Y NOTAS
  "/proyectos": { also: ["proyecto", "nuevo proyecto"], kw: "foro mesa redonda" },
  "/proyectos/notas": { also: ["notas", "nota", "notes", "nueva nota"], kw: "recordatorios personales" },
  // EQUIPO
  "/equipo/mi-rol": { also: ["rol"] },
  "/equipo/perfil": { also: ["360"] },
  "/equipo/reuniones": { also: ["conversaciones de desarrollo", "uno a uno"], kw: "reuniones lider" },
  "/equipo/feedback": { also: ["feedback"] },
  "/equipo/metas": { also: ["metas del equipo"], kw: "recetario" },
  "/equipo/roles": { also: ["acuerdos"] },
  "/admin/users": { also: ["usuarios", "crear usuario", "users", "datos de ejemplo"], kw: "contrasena rol persona nueva" },
  "/admin/buzones": { also: ["buzones"], kw: "correo microsoft" },
  "/admin/trabajos": { also: ["trabajos"] },
  "/profile/pendientes": { also: ["por aprobar", "aprobar", "aprobaciones", "approvals"] },
  "/profile": { also: ["perfil", "mi cuenta", "preferencias", "profile"], kw: "contrasena idioma firma nombre outlook guia modo prueba" },
  // INFORMES
  "/informes": { also: ["desempeno"] },
  "/informes/pulso": { also: ["pulso"], kw: "informe del mes" },
  "/informes/constructor": { also: ["constructor de informes"], kw: "vistas guardadas" },
  "/informes/metricas": { also: ["diccionario"] },
  // GERENCIA
  "/gerencia/junta": { also: ["junta"] },
  "/gerencia/decisiones": { also: ["decision"], kw: "pedir gerencia" },
  "/gerencia/futuro": { also: ["futuro"] },
  "/gerencia/tiempo": { also: ["tiempo", "uso de tiempo"], kw: "automatizar horas" },
  "/gerencia/comisiones": { also: ["comision"] },
  "/gerencia/prioridades": { also: ["prioridades"] },
};

const MODULE_ALSO: Partial<Record<ModuleKey, string[]>> = { proyectos: ["proyectos", "projects"], informes: ["reportes"], midia: ["inicio de solu"] };

/** A place inside a screen. It is offered when its section (`in`) is open to the person. Names are the words on the screen. */
type Inside = { in: string; href: string; es: string; en: string; also?: string[]; kw?: string; only?: (u: U) => boolean };
const INSIDE: Inside[] = [
  // MI DÍA
  { in: "/mi-dia", href: "/mi-dia#asuntos", es: "Tus asuntos de hoy", en: "Your matters today", also: ["asuntos de hoy", "asuntos"] },
  { in: "/mi-dia", href: "/mi-dia#tu-dia", es: "Tu día", en: "Your day", also: ["agenda de hoy", "bloques de hoy"], kw: "voz cronometro tiempo real" },
  { in: "/mi-dia", href: "/mi-dia#cierre", es: "Mi cierre de hoy", en: "My closing today", also: ["cierre de hoy", "cierre del dia", "cierre diario"] },
  { in: "/mi-dia", href: "/mi-dia/correo-tarde", es: "Correo de la tarde", en: "Evening email", also: ["correo de cierre", "correo del cierre", "correo del dia", "correo diario", "closing email", "daily email"], kw: "cierre dia recibir dejar de recibir enviar prueba" },
  { in: "/mi-dia", href: "/mi-dia#tablero", es: "Mi tablero", en: "My board", also: ["tablero"] },
  { in: "/mi-plan", href: "/mi-plan/cierre", es: "Cierre de la semana", en: "Closing of the week", also: ["cierre semanal", "weekly closing"], kw: "planeado real mejora" },
  { in: "/mi-plan", href: "/mi-plan/correo-semanal", es: "Mi semana por correo", en: "My week by email", also: ["correo de la semana", "correo semanal", "correo de mi semana", "weekly email", "email of the week"], kw: "semana viernes recibir dejar de recibir enviar prueba objetivos resultados" },
  { in: "/mi-plan", href: "/mi-plan/informe-equipo", es: "Informe semanal de mi equipo", en: "My team's weekly report", also: ["informe del equipo", "informe semanal", "informe de mi equipo", "reporte semanal", "team report", "weekly report"], kw: "lunes líder gerencia sugerencia IA preparar conversación reconocer preguntas hechos lo que recibe mi líder" },
  { in: "/mi-plan", href: "/mi-plan/equipo", es: "Semana de mi equipo", en: "My team's week", also: ["semana del equipo", "team week"], kw: "capacidad carga lideres" },
  { in: "/mi-dia/reuniones", href: "/mi-dia/reuniones#nueva", es: "Pedir al asistente que entre a una reunión", en: "Ask the assistant to join a meeting", also: ["nueva reunion", "agendar reunion", "pedir asistente"] },
  { in: "/mi-dia/reuniones", href: "/mi-dia/reuniones#conexion", es: "Conexión del asistente", en: "Assistant connection", also: ["conectar asistente"], only: (u) => isGerencia(u) },
  { in: "/comunicacion", href: "/comunicacion/buzon", es: "Correos del buzón", en: "Mailbox emails", also: ["buzon", "mailbox", "correos recibidos", "bandeja de entrada"] },
  { in: "/email", href: "/correo/entrega", es: "Que nuestros correos lleguen", en: "Making sure our emails arrive", also: ["entrega del correo"], kw: "spf dkim dmarc spam" },
  // MERCADO
  { in: "/mercado/economia", href: "/mercado/economia/comparar", es: "Comparar empresas", en: "Compare companies" },
  { in: "/mercado/economia", href: "/mercado/economia/patrones", es: "Patrones por sector y región", en: "Patterns by sector and region", also: ["patrones"] },
  { in: "/suppliers", href: "/suppliers?nuevo=1#nuevo-proveedor", es: "Nuevo proveedor", en: "New supplier", also: ["crear proveedor", "registrar proveedor"] },
  { in: "/localizar", href: "/localizar/ofertas/nueva", es: "Registrar cotización o proforma de proveedor", en: "Record a supplier quote or proforma", also: ["oferta de proveedor", "proforma", "subir proforma"] },
  // COMERCIAL
  { in: "/deals", href: "/deals", es: "Camino de valor", en: "Value journey", also: ["value creation journey"] },
  { in: "/deals", href: "/deals?vista=etapas", es: "Etapas de venta", en: "Sales stages", also: ["etapas", "kanban", "tablero de necesidades"] },
  { in: "/comercial/foco", href: "/comercial/foco#top5", es: "Top 5 por Eságara", en: "Top 5 by Eságara", also: ["mis top 5"] },
  { in: "/comercial/metas", href: "/comercial/metas#marcador", es: "Mi marcador", en: "My scoreboard", also: ["marcador"] },
  { in: "/comercial/metas", href: "/comercial/metas#bateo", es: "Tabla de bateo", en: "Batting table", also: ["bateo"] },
  { in: "/comercial/metas", href: "/comercial/metas#recetario", es: "Recetario mensual", en: "Monthly recipe", also: ["recetario"] },
  { in: "/comercial/presupuesto", href: "/comercial/presupuesto/consolidacion", es: "Presupuesto comercial: Consolidación", en: "Commercial budget: Consolidation", also: ["consolidacion", "consolidacion del presupuesto"] },
  { in: "/comercial/presupuesto", href: "/comercial/presupuesto/aprobaciones", es: "Presupuesto comercial: Aprobaciones", en: "Commercial budget: Approvals", also: ["aprobaciones del presupuesto"] },
  { in: "/comercial/presupuesto", href: "/comercial/presupuesto/cumplimiento", es: "Presupuesto comercial: Cumplimiento y radar", en: "Commercial budget: Achievement and radar", also: ["cumplimiento", "radar", "cumplimiento y radar"] },
  { in: "/comercial/presupuesto", href: "/comercial/presupuesto/reforecast", es: "Presupuesto comercial: Reforecast", en: "Commercial budget: Reforecast", also: ["reforecast"] },
  { in: "/comercial/presupuesto", href: "/comercial/presupuesto/historial", es: "Presupuesto comercial: Historial", en: "Commercial budget: History", also: ["historial de ventas", "historial anterior a solu", "historial del presupuesto"], kw: "excel facturas siigo" },
  // OPERACIONES
  { in: "/compras/requerimientos", href: "/compras/requerimientos#nuevo", es: "Compra para stock", en: "Stock purchase", also: ["nuevo requerimiento", "requerimiento de compra", "comprar para stock"] },
  { in: "/compras/internas", href: "/compras/internas#nueva", es: "Registrar una compra interna", en: "Record an internal purchase", also: ["nueva compra interna", "registrar compra", "registrar gasto"] },
  { in: "/compras/internas", href: "/compras/internas#reporte", es: "Reporte de gastos internos", en: "Internal spending report", also: ["reporte de gastos", "gastos del mes"], only: (u) => ["GERENCIA", "DIRECTOR_COMERCIAL", "FINANZAS", "ADMINISTRACION"].includes(u.role) },
  // ADMINISTRACIÓN
  { in: "/administracion/banco", href: "/administracion/banco#cargar", es: "Subir extracto", en: "Upload statement", also: ["subir extracto del banco", "cargar extracto"] },
  // EQUIPO
  { in: "/profile", href: "/profile#nombre", es: "Mi nombre", en: "My name", also: ["cambiar nombre", "cambiar mi nombre"] },
  { in: "/profile", href: "/profile#outlook", es: "Calendario de Outlook", en: "Outlook calendar", also: ["outlook", "conectar outlook"] },
  { in: "/profile", href: "/profile#guia", es: "Guía en pantalla (entrenamiento)", en: "On-screen guide (training)", also: ["guia en pantalla", "guia de entrenamiento", "apagar la guia", "encender la guia", "entrenamiento"] },
  { in: "/profile", href: "/profile#modo-prueba", es: "Modo prueba", en: "Test mode", also: ["informacion de prueba"] },
  { in: "/profile", href: "/profile#firmas", es: "Firmas de correo", en: "Email signatures", also: ["firma", "firmas", "mi firma", "signature"] },
  { in: "/profile", href: "/profile/autorizaciones", es: "Rangos de autorización por nivel", en: "Authorisation ranges by level", also: ["rangos de autorizacion", "rangos", "niveles de autorizacion"] },
  // GERENCIA
  { in: "/gerencia/decisiones", href: "/gerencia/decisiones#pedir", es: "Pedir una decisión a Gerencia", en: "Ask Management for a decision", also: ["pedir decision", "nueva decision"], only: (u) => !isGerencia(u) },
  { in: "/gerencia/decisiones", href: "/gerencia/decisiones#pedir", es: "Abrir una decisión", en: "Open a decision", also: ["nueva decision"], only: (u) => isGerencia(u) },
];

/** Every place this person can ask for by name, in menu order. */
export function placesFor(user: U): Place[] {
  const es = user.lang === "ES";
  const out: Place[] = [];
  const byHref = new Map<string, Place>();
  MODULES.forEach((m, mi) => {
    const tabs = m.tabs.filter((tab) => tabOpen(tab, user));
    if (!tabs.length) return;
    const modName = es ? m.es : m.en;
    const first = tabs[0];
    out.push({
      href: first.href, name: modName, path: `${modName} → ${es ? first.es : first.en}`, mod: m.key,
      names: [plain(modName), plain(es ? m.en : m.es), ...(MODULE_ALSO[m.key] ?? []).map(plain)], ctx: "", kw: "", order: mi * 1000,
    });
    m.tabs.forEach((tab, ti) => {
      if (!tabOpen(tab, user)) return;
      const g = tab.group ? NAV_GROUPS[tab.group] : null;
      const name = es ? tab.es : tab.en;
      const w = WORDS[tab.href] ?? {};
      const place: Place = {
        href: tab.href, name, path: [modName, g ? (es ? g.es : g.en) : null, name].filter(Boolean).join(" → "), mod: m.key,
        names: [plain(name), plain(es ? tab.en : tab.es), ...(w.also ?? []).map(plain)],
        ctx: plain(`${m.es} ${m.en} ${g ? `${g.es} ${g.en}` : ""}`), kw: plain(w.kw ?? ""), order: mi * 1000 + (ti + 1) * 10,
      };
      out.push(place);
      byHref.set(tab.href, place);
    });
  });
  let n = 0;
  for (const x of INSIDE) {
    const parent = byHref.get(x.in);
    if (!parent || (x.only && !x.only(user))) continue;
    const name = es ? x.es : x.en;
    out.push({
      href: x.href, name, path: `${parent.path} → ${name}`, mod: parent.mod,
      names: [plain(name), plain(es ? x.en : x.es), ...(x.also ?? []).map(plain)],
      ctx: `${parent.ctx} ${parent.names[0]} ${parent.names[1]}`, kw: plain(x.kw ?? ""), order: parent.order + 1 + (n++ % 9) * 0.1,
    });
  }
  // On every screen, from the menu of the person's name.
  const gl = es ? "Glosario" : "Glossary";
  out.push({ href: "/glosario", name: gl, path: es ? "Menú de tu nombre → Glosario de términos" : "Your name's menu → Glossary of terms", mod: null, names: [plain(gl), plain(es ? "Glossary" : "Glosario"), "glosario de terminos", "glossary of terms"], ctx: "", kw: "terminos significado palabras", order: 99000 });
  return out.sort((a, b) => a.order - b.order);
}

/** The sections that fit what was typed, for the screens the server draws (/buscar, «Pregúntale a SOLU»). */
export function searchSections(q: string, user: U, max = 6) {
  return searchPlaces(q, placesFor(user), max);
}
