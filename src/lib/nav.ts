// SOLU global navigation. Nine modules, in this order (the ninth, Informes, by user decision I-01 of 2026-11-11).
// Sections inside a module are tabs at the top of the content, so the
// hierarchy is unequivocal: sidebar = module, tabs = section.

export type ModuleKey = "midia" | "mercado" | "comercial" | "operaciones" | "administracion" | "proyectos" | "equipo" | "informes" | "gerencia";

/** `group`: when a module has many sections, tabs are shown one group at a time (group row on top, its tabs below). */
export type NavTab = { href: string; es: string; en: string; managerOnly?: boolean; adminOnly?: boolean; roles?: string[]; group?: keyof typeof NAV_GROUPS };
export const NAV_GROUPS = {
  negocios: { es: "Negocios", en: "Business" },
  dinero: { es: "Dinero", en: "Money" },
  trabajo: { es: "Mi trabajo", en: "My work" },
  ajustes: { es: "Configuración", en: "Setup" },
  // Administración (Módulo 14)
  hoy: { es: "Hoy", en: "Today" },
  recursos: { es: "Recursos", en: "Resources" },
  cierre: { es: "Cierre", en: "Close" },
  // Gerencia (Módulo 15)
  direccion: { es: "Dirección", en: "Direction" },
  revision: { es: "Revisión", en: "Review" },
  gobierno: { es: "Gobierno", en: "Governance" },
  // Equipo & Desarrollo (Módulo 16)
  yo: { es: "Mi desarrollo", en: "My development" },
  miequipo: { es: "Mi equipo", en: "My team" },
  organizacion: { es: "Organización", en: "Organisation" },
  // Mercado: who we could serve, who we already know, what we sell
  explorarm: { es: "Explorar el mercado", en: "Explore the market" },
  relaciones: { es: "Clientes y proveedores", en: "Customers and suppliers" },
  catalogo: { es: "Repuestos y productos", en: "Parts and products" },
  // Operaciones: the order things happen in
  comprar: { es: "Comprar", en: "Buy" },
  mover: { es: "Mover y entregar", en: "Move and deliver" },
  despues: { es: "Después de entregar", en: "After delivery" },
} as const;
export type NavModule = { key: ModuleKey; es: string; en: string; match: string[]; tabs: NavTab[] };

const FIN = ["GERENCIA", "DIRECTOR_COMERCIAL", "FINANZAS", "ADMINISTRACION"];

export const MODULES: NavModule[] = [
  {
    key: "midia", es: "MI DÍA", en: "MY DAY", match: ["/mi-dia", "/mi-plan", "/tasks", "/comunicacion", "/email", "/correo"],
    tabs: [
      { href: "/mi-dia", es: "Hoy", en: "Today" },
      { href: "/mi-dia/panorama", es: "Mi panorama", en: "My outlook" },
      { href: "/mi-plan", es: "Mi semana", en: "My week" },
      { href: "/mi-dia/calendario", es: "Calendario de casos", en: "Case calendar" },
      { href: "/mi-dia/reuniones", es: "Reuniones", en: "Meetings" },
      { href: "/mi-dia/equipo", es: "Comparar equipo", en: "Compare the team" },
      { href: "/tasks", es: "Pendientes", en: "To-dos" },
      { href: "/comunicacion", es: "Comunicación", en: "Communication" },
      { href: "/email", es: "Correo", en: "Email" },
      { href: "/correo/respuestas", es: "Respuestas", en: "Replies" },
    ],
  },
  {
    key: "mercado", es: "MERCADO", en: "MARKET", match: ["/mercado", "/accounts", "/contacts", "/suppliers", "/localizar", "/productos"],
    tabs: [
      { href: "/mercado", es: "Mercados y empresas", en: "Markets and companies", group: "explorarm" },
      { href: "/mercado/prospectos", es: "Explorar prospectos", en: "Explore prospects", roles: ["GERENCIA", "DIRECTOR_COMERCIAL", "NEGOCIADOR_COMERCIAL", "MARKETING"], group: "explorarm" },
      { href: "/mercado/economia", es: "Economía", en: "Economy", group: "explorarm" },
      { href: "/mercado/fuentes", es: "Cargar datos del mercado", en: "Load market data", roles: ["GERENCIA", "DIRECTOR_COMERCIAL", "MARKETING"], group: "explorarm" },
      { href: "/accounts", es: "Clientes", en: "Customers", group: "relaciones" },
      { href: "/contacts", es: "Contactos", en: "Contacts", group: "relaciones" },
      { href: "/suppliers", es: "Proveedores", en: "Suppliers", group: "relaciones" },
      { href: "/localizar", es: "Localizar repuestos", en: "Find parts", group: "catalogo" },
      { href: "/productos", es: "Productos", en: "Products", group: "catalogo" },
    ],
  },
  {
    key: "comercial", es: "COMERCIAL", en: "COMMERCIAL", match: ["/deals", "/cotizaciones", "/comercial", "/visitas"],
    tabs: [
      { href: "/deals", es: "Necesidades", en: "Needs", group: "negocios" },
      { href: "/cotizaciones", es: "Cotizaciones presentadas", en: "Quotes presented", group: "negocios" },
      { href: "/cotizaciones/seguimientos", es: "Seguimientos", en: "Follow-ups", group: "negocios" },
      { href: "/comercial/foco", es: "Negocios de alto valor", en: "High-value deals", group: "negocios" },
      { href: "/visitas", es: "Visitas", en: "Visits", group: "negocios" },
      { href: "/comercial/comunicaciones", es: "Último contacto por cliente", en: "Last contact per customer", group: "negocios" },
      { href: "/comercial/perfiles", es: "Diario de clientes", en: "Customer diary", group: "negocios" },
      { href: "/comercial/dinero", es: "Por entregar, facturar y cobrar", en: "To deliver, invoice and collect", group: "dinero" },
      { href: "/comercial/fugas", es: "Demoras del dinero", en: "Money delays", group: "dinero" },
      { href: "/comercial/esagara", es: "Excepciones de Eságara", en: "Eságara exceptions", group: "dinero" },
      { href: "/comercial/metas", es: "Mis metas", en: "My goals", group: "trabajo" },
      { href: "/comercial/presupuesto", es: "Presupuesto comercial", en: "Commercial budget", group: "trabajo" },
      { href: "/comercial/mejora", es: "Mi mejora", en: "My improvement", group: "trabajo" },
      { href: "/comercial/cierres", es: "Resumen del día, semana y mes", en: "Day, week and month summary", group: "trabajo" },
      { href: "/comercial/cobertura", es: "Cobertura", en: "Coverage", group: "trabajo" },
      { href: "/comercial/valor", es: "Atributos de valor", en: "Value attributes", group: "ajustes" },
      { href: "/comercial/empresas", es: "Empresas que venden", en: "Selling companies", group: "ajustes" },
    ],
  },
  {
    key: "operaciones", es: "OPERACIONES", en: "OPERATIONS", match: ["/operaciones", "/compras", "/logistica"],
    tabs: [
      { href: "/operaciones", es: "Inicio", en: "Home", group: "hoy" },
      { href: "/operaciones/compromisos", es: "Alto valor", en: "High value", group: "hoy" },
      { href: "/compras/requerimientos", es: "Requerimientos", en: "Requirements", group: "comprar" },
      { href: "/compras", es: "Compras", en: "Purchasing", group: "comprar" },
      { href: "/compras/internas", es: "Compras internas", en: "Internal purchases", group: "comprar" },
      { href: "/logistica", es: "Llegadas del proveedor", en: "Supplier arrivals", group: "mover" },
      { href: "/operaciones/inventario", es: "Inventario", en: "Stock", group: "mover" },
      { href: "/operaciones/despachos", es: "Entregas al cliente", en: "Customer deliveries", group: "mover" },
      { href: "/operaciones/sin-despachar", es: "Pedidos sin despachar", en: "Orders not dispatched", group: "mover" },
      { href: "/operaciones/remisiones", es: "Remisiones", en: "Delivery notes", group: "mover" },
      { href: "/operaciones/por-facturar", es: "Entregado sin facturar", en: "Delivered, not invoiced", group: "mover" },
      { href: "/operaciones/garantias", es: "Garantías", en: "Warranties", group: "despues" },
      { href: "/operaciones/experiencias", es: "Experiencias", en: "Experiences", group: "despues" },
      { href: "/operaciones/metricas", es: "Métricas", en: "Metrics", group: "despues" },
      { href: "/operaciones/transportadores", es: "Transportadores", en: "Carriers", group: "ajustes" },
      { href: "/operaciones/configuracion", es: "Configuración", en: "Settings", group: "ajustes" },
    ],
  },
  {
    key: "administracion", es: "ADMINISTRACIÓN", en: "ADMINISTRATION", match: ["/administracion"],
    // Módulo 14: many sections, shown one group at a time. FIN = the roles that run the money side.
    tabs: [
      { href: "/administracion", es: "Inicio", en: "Home", group: "hoy" },
      { href: "/administracion/documentos", es: "Documentos por elaborar", en: "Documents to prepare", group: "hoy", roles: ["GERENCIA", "FINANZAS", "ADMINISTRACION"] },
      { href: "/administracion/exposicion", es: "Riesgo de los recursos", en: "Resources at risk", group: "hoy", roles: FIN },
      { href: "/administracion/tesoreria", es: "Tesorería", en: "Treasury", group: "dinero", roles: FIN },
      { href: "/administracion/cobrar", es: "Cuentas por cobrar", en: "Receivables", group: "dinero" },
      { href: "/administracion/pagos-recibidos", es: "Pagos recibidos", en: "Payments received", group: "dinero" },
      { href: "/administracion/banco", es: "Banco", en: "Bank", group: "dinero" },
      { href: "/administracion/pagar", es: "Cuentas por pagar", en: "Payables", group: "dinero", roles: [...FIN, "NEGOCIADOR_OPERATIVO"] },
      { href: "/administracion/pagos-proveedores", es: "Pagos a proveedores", en: "Supplier payments", group: "dinero" },
      { href: "/administracion/pagos-exterior", es: "Pagos al exterior", en: "Foreign payments", group: "dinero" },
      { href: "/administracion/cupos", es: "Cupos de crédito", en: "Credit limits", group: "dinero" },
      { href: "/administracion/presupuesto", es: "Presupuesto", en: "Budget", group: "recursos" },
      { href: "/administracion/compras-internas", es: "Compras internas", en: "Internal purchases", group: "recursos" },
      { href: "/administracion/activos", es: "Activos", en: "Assets", group: "recursos" },
      { href: "/administracion/obligaciones", es: "Contratos y obligaciones", en: "Contracts and obligations", group: "recursos" },
      { href: "/administracion/personas", es: "Personas", en: "People", group: "recursos" },
      { href: "/administracion/autoridad", es: "Autoridad prestada", en: "Delegated authority", group: "recursos" },
      { href: "/administracion/cierre", es: "Cierre y comisiones", en: "Close and commissions", group: "cierre" },
      { href: "/administracion/economia", es: "Eságara real", en: "Real Eságara", group: "cierre" },
      { href: "/administracion/contabilidad", es: "Contabilidad", en: "Accounting", group: "cierre", roles: FIN },
      { href: "/administracion/politicas", es: "Políticas", en: "Policies", group: "ajustes" },
      { href: "/administracion/causas-retraso", es: "Causas de retraso", en: "Delay causes", group: "ajustes" },
      { href: "/administracion/ia", es: "Inteligencia artificial", en: "Artificial intelligence", group: "ajustes" },
      { href: "/administracion/eventos", es: "Eventos", en: "Events", group: "ajustes", roles: FIN },
      { href: "/administracion/historial", es: "Historial de cambios", en: "Change history", group: "ajustes", managerOnly: true },
    ],
  },
  {
    key: "proyectos", es: "PROYECTOS Y NOTAS", en: "PROJECTS & NOTES", match: ["/proyectos"],
    // Owner, 2026-11-23: projects are open to everyone (round table, forum, timeline); notes are personal.
    tabs: [
      { href: "/proyectos", es: "Proyectos", en: "Projects" },
      { href: "/proyectos/equipos", es: "Equipos guardados", en: "Saved teams" },
      { href: "/proyectos/notas", es: "Mis notas", en: "My notes" },
    ],
  },
  {
    key: "equipo", es: "EQUIPO", en: "TEAM", match: ["/equipo", "/admin", "/profile"],
    // Módulo 16: the person first (my role, my development), then the people they accompany, then the organisation.
    tabs: [
      { href: "/equipo/mi-rol", es: "Mi rol", en: "My role", group: "yo" },
      { href: "/equipo/desarrollo", es: "Mi desarrollo", en: "My development", group: "yo" },
      { href: "/equipo/perfil", es: "Mi 360", en: "My 360", group: "yo" },
      { href: "/equipo/reuniones", es: "Conversaciones", en: "Conversations", group: "yo" },
      { href: "/equipo/feedback", es: "Feedback 360", en: "Feedback 360", group: "yo" },
      { href: "/equipo/metas", es: "Organizar metas del equipo", en: "Organise team goals", group: "miequipo", roles: ["GERENCIA", "ADMINISTRACION", "DIRECTOR_COMERCIAL"] },
      { href: "/equipo/mi-equipo", es: "Desarrollo de mi equipo", en: "My team's development", group: "miequipo" },
      { href: "/equipo/claridad", es: "Claridad de roles", en: "Role clarity", group: "miequipo" },
      { href: "/equipo/continuidad", es: "Continuidad y sucesión", en: "Continuity and succession", group: "miequipo" },
      { href: "/equipo/talentos", es: "Mapa de talentos", en: "Talent map", group: "miequipo" },
      { href: "/equipo/roles", es: "Acuerdos de rol", en: "Role agreements", group: "organizacion" },
      { href: "/equipo/organizacion", es: "Desarrollo organizacional", en: "Organizational development", group: "organizacion", adminOnly: true },
      { href: "/admin/users", es: "Personas y datos", en: "People & data", group: "ajustes", adminOnly: true },
      { href: "/admin/buzones", es: "Buzones compartidos", en: "Shared mailboxes", group: "ajustes", adminOnly: true },
      { href: "/admin/trabajos", es: "Trabajos en segundo plano", en: "Background work", group: "ajustes", adminOnly: true },
      { href: "/profile/pendientes", es: "Pendientes por aprobar", en: "Pending approvals", group: "ajustes" },
      { href: "/profile", es: "Mi perfil", en: "My profile", group: "ajustes" },
    ],
  },
  {
    key: "informes", es: "INFORMES", en: "REPORTS", match: ["/informes"],
    tabs: [
      { href: "/informes", es: "Mi desempeño", en: "My performance" },
      { href: "/informes/equipo", es: "Equipo", en: "Team" },
      { href: "/informes/pulso", es: "Pulso del negocio", en: "Business pulse", roles: ["GERENCIA", "DIRECTOR_COMERCIAL", "FINANZAS", "ADMINISTRACION"] },
      { href: "/informes/futuro", es: "Pulso del futuro", en: "Future pulse", roles: ["GERENCIA", "DIRECTOR_COMERCIAL", "FINANZAS", "ADMINISTRACION"] },
      { href: "/informes/funcion", es: "Función Comercial", en: "Commercial function", roles: ["GERENCIA", "DIRECTOR_COMERCIAL", "FINANZAS", "ADMINISTRACION"] },
      { href: "/informes/administracion", es: "Administración", en: "Administration", roles: ["GERENCIA", "DIRECTOR_COMERCIAL", "FINANZAS", "ADMINISTRACION"] },
      { href: "/informes/constructor", es: "Constructor", en: "Builder" },
      { href: "/informes/metricas", es: "Diccionario de métricas", en: "Metric dictionary" },
    ],
  },
  {
    key: "gerencia", es: "GERENCIA", en: "MANAGEMENT", match: ["/gerencia"],
    // Módulo 15: Home first; what is not for everyone is hidden by role (§13). Asking Gerencia for a decision,
    // the company identity and the function charters are open to every person.
    tabs: [
      { href: "/gerencia", es: "Inicio", en: "Home", group: "hoy", managerOnly: true },
      { href: "/gerencia/junta", es: "Vista de Junta", en: "Board view", group: "hoy", roles: ["JUNTA", "GERENCIA"] },
      { href: "/gerencia/decisiones", es: "Decisiones", en: "Decisions", group: "hoy" },
      { href: "/gerencia/cierre", es: "Cierre ejecutivo", en: "Executive close", group: "hoy", managerOnly: true },
      { href: "/gerencia/futuro", es: "Lo que viene", en: "What is coming", group: "direccion", managerOnly: true },
      { href: "/gerencia/prioridades", es: "Prioridades estratégicas", en: "Strategic priorities", group: "direccion", managerOnly: true },
      { href: "/gerencia/cuentas", es: "Cuentas estratégicas", en: "Strategic accounts", group: "direccion", managerOnly: true },
      { href: "/gerencia/escenarios", es: "Escenarios", en: "Scenarios", group: "direccion", managerOnly: true },
      { href: "/gerencia/revisiones", es: "Revisión por función", en: "Functional review", group: "revision", managerOnly: true },
      { href: "/gerencia/insights", es: "Insights", en: "Insights", group: "revision", managerOnly: true },
      { href: "/gerencia/tiempo", es: "Uso del tiempo", en: "Use of time", group: "revision", managerOnly: true },
      { href: "/gerencia/sistema", es: "Desempeño del sistema", en: "System performance", group: "revision", managerOnly: true },
      { href: "/gerencia/personas", es: "Personas y capacidad", en: "People and capacity", group: "revision", adminOnly: true },
      { href: "/gerencia/identidad", es: "Identidad", en: "Identity", group: "gobierno" },
      { href: "/gerencia/funciones", es: "Funciones y roles", en: "Functions and roles", group: "gobierno" },
      { href: "/gerencia/politicas", es: "Políticas y autoridad", en: "Policies and authority", group: "gobierno", managerOnly: true },
      { href: "/gerencia/comisiones", es: "Comisiones", en: "Commissions", group: "dinero" },
      { href: "/gerencia/liquidacion", es: "Liquidación", en: "Settlement", group: "dinero" },
      { href: "/gerencia/rentabilidad", es: "Rentabilidad", en: "Profitability", group: "dinero" },
    ],
  },
];

export function moduleFor(path: string) {
  return MODULES.find((m) => m.match.some((p) => path === p || path.startsWith(p + "/")));
}
