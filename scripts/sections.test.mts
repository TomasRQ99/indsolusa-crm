// Going to a section by typing its name in the search bar (src/lib/sections.ts, src/lib/section-search.ts).
// Run: npm run test:sections
import assert from "node:assert/strict";
import { MODULES } from "../src/lib/nav";
import { placesFor, searchSections } from "../src/lib/sections";
import { plain, searchPlaces } from "../src/lib/section-search";

let passed = 0;
const test = (name: string, f: () => void) => { try { f(); passed++; } catch (e) { console.error(`FAIL ${name}\n  ${(e as Error).message}`); process.exitCode = 1; } };

const person = (role: string, lang: "ES" | "EN" = "ES") => ({ id: "u1", role, lang }) as Parameters<typeof placesFor>[0];
const ger = person("GERENCIA");
const neg = person("NEGOCIADOR_COMERCIAL");
const find = (q: string, u = ger) => searchSections(q, u);
const top = (q: string, u = ger) => find(q, u)[0];

test("the owner's two examples", () => {
  const r = top("reuniones");
  assert.equal(r.place.href, "/mi-dia/reuniones"); assert.equal(r.exact, true); assert.equal(r.place.path, "MI DÍA → Reuniones");
  const c = find("compras internas");
  assert.equal(c[0].place.path, "OPERACIONES → Comprar → Compras internas"); assert.equal(c[0].exact, true);
  assert.equal(c[1].place.href, "/administracion/compras-internas");
  // For a negotiator too, and whatever the capitals, accents or plural.
  for (const q of ["Reuniones", "REUNIONES", "reunión", "reunion", " reuniones ", "ir a reuniones", "abrir la pestaña reuniones", "mi dia reuniones", "MI DÍA → Reuniones"]) { assert.equal(top(q, neg)?.place.href, "/mi-dia/reuniones", q); assert.equal(top(q, neg).exact, true, q); }
  for (const q of ["Compras internas", "compra interna", "compras internas operaciones", "operaciones compras internas"]) { assert.equal(top(q, neg)?.place.href, "/compras/internas", q); assert.equal(top(q, neg).exact, true, q); }
  assert.equal(top("registrar compra interna").place.href, "/compras/internas#nueva");
  assert.equal(top("registrar una compra interna").place.href, "/compras/internas#nueva");
});

test("every section of the menu opens by its own name, in Spanish and in English, on either screen", () => {
  for (const u of [ger, person("GERENCIA", "EN")]) for (const m of MODULES) for (const tab of m.tabs) {
    if (tab.roles && !tab.roles.includes("GERENCIA")) continue;
    for (const name of [tab.es, tab.en]) {
      const exact = searchSections(name, u, 20).filter((x) => x.exact);
      assert.ok(exact.some((x) => x.place.href === tab.href), `${m.es} → ${name}: ${exact.map((x) => x.place.href).join(", ") || "nothing"}`);
      // With its module in front there is no doubt left.
      const one = searchSections(`${m.es} ${name}`, u, 20);
      assert.equal(one[0]?.place.href, tab.href, `${m.es} ${name}`);
      assert.equal(one[0].exact, true, `${m.es} ${name}`);
    }
  }
});

test("every module opens by its name", () => {
  for (const m of MODULES) for (const name of [m.es, m.en]) {
    const r = top(name);
    assert.equal(r?.exact, true, name);
    assert.equal(r.place.name, m.es, name);
  }
  assert.equal(top("comercial").place.href, "/deals");
  assert.equal(top("operaciones").place.href, "/operaciones");
});

test("other names people use", () => {
  for (const [q, href] of [
    ["meetings", "/mi-dia/reuniones"], ["teams", "/mi-dia/reuniones"], ["asistente de notas", "/mi-dia/reuniones"], ["tareas", "/tasks"], ["mi plan", "/mi-plan"], ["semana", "/mi-plan"],
    ["cartera", "/administracion/cobrar"], ["cobros", "/administracion/cobrar"], ["ordenes de compra", "/compras"], ["órdenes de compra", "/compras"], ["cotizaciones", "/cotizaciones"],
    ["envíos", "/logistica"], ["remisión", "/operaciones/remisiones"], ["usuarios", "/admin/users"], ["ia", "/administracion/ia"], ["perfil", "/profile"], ["internal purchases", "/compras/internas"],
    ["nueva necesidad", "/deals"], ["proveedor", "/suppliers"], ["por facturar", "/operaciones/por-facturar"], ["esagara", "/comercial/esagara"], ["metas", "/comercial/metas"],
  ] as const) { const r = top(q); assert.equal(r?.place.href, href, q); assert.equal(r.exact, true, q); }
});

test("places inside a screen", () => {
  for (const [q, href] of [
    ["cierre de la semana", "/mi-plan/cierre"], ["semana de mi equipo", "/mi-plan/equipo"], ["mi cierre de hoy", "/mi-dia#cierre"], ["tu día", "/mi-dia#tu-dia"], ["correo de la tarde", "/mi-dia/correo-tarde"], ["evening email", "/mi-dia/correo-tarde"],
    ["tabla de bateo", "/comercial/metas#bateo"], ["recetario", "/comercial/metas#recetario"], ["camino de valor", "/deals"], ["etapas de venta", "/deals?vista=etapas"],
    ["correos del buzón", "/comunicacion/buzon"], ["buzon", "/comunicacion/buzon"], ["glosario", "/glosario"], ["firmas de correo", "/profile#firmas"], ["modo prueba", "/profile#modo-prueba"],
    ["buscar en internet", "/localizar"], ["conexión del asistente", "/mi-dia/reuniones#conexion"], ["reporte de gastos internos", "/compras/internas#reporte"],
  ] as const) { const r = top(q); assert.equal(r?.place.href, href, q); assert.equal(r.exact, true, q); }
  // «Abrir una decisión» is Gerencia's name for it; everybody else asks for one.
  assert.equal(top("pedir una decisión a gerencia", neg).place.href, "/gerencia/decisiones#pedir");
  assert.equal(find("pedir una decisión a gerencia").some((x) => x.exact), false);
});

test("still typing: the section is offered first, but Enter does not open it yet", () => {
  for (const [q, href] of [["reun", "/mi-dia/reuniones"], ["compras int", "/compras/internas"], ["cuentas por cob", "/administracion/cobrar"], ["tesor", "/administracion/tesoreria"]] as const) {
    const r = top(q); assert.equal(r?.place.href, href, q); assert.equal(r.exact, false, q);
  }
});

test("the module or the group in front picks one of two sections with the same name", () => {
  assert.equal(top("administracion compras internas").place.href, "/administracion/compras-internas");
  assert.equal(top("compras internas administración").place.href, "/administracion/compras-internas");
  assert.equal(top("inicio gerencia").place.href, "/gerencia");
  assert.equal(top("administración inicio").place.href, "/administracion");
  assert.equal(top("informes equipo").place.href, "/informes/equipo");
  assert.equal(top("equipo").place.name, "EQUIPO");
});

test("each person only gets the sections their role opens", () => {
  for (const q of ["historial de cambios", "personas y datos", "buzones compartidos", "tesorería", "uso del tiempo", "conexión del asistente", "reporte de gastos internos"]) assert.equal(find(q, neg).some((x) => x.exact), false, q);
  assert.equal(top("tesorería", person("FINANZAS")).place.href, "/administracion/tesoreria");
  // Junta: only its own pages.
  const junta = placesFor(person("JUNTA")).map((p) => p.href);
  assert.ok(junta.includes("/gerencia/junta"));
  assert.ok(!junta.includes("/deals") && !junta.includes("/mi-dia/reuniones"));
});

test("a record is never read as a section, and a sentence about work is left to the guides", () => {
  for (const q of ["FV-1023", "900123456", "AWB 1234567890", "J-2612-0017", "4500221", "x", ""]) assert.deepEqual(find(q), [], q);
  for (const q of ["hacer factura", "cómo hago una cotización", "bomba dosificadora", "ABC Foods", "siemens g120c"]) assert.equal(find(q).some((x) => x.exact), false, q);
});

test("the list sent to the browser: plain names, menu order, nothing twice", () => {
  const list = placesFor(ger);
  assert.ok(list.length > 150, String(list.length));
  for (const p of list) { assert.ok(p.href.startsWith("/"), p.name); assert.ok(p.names.length >= 2 && p.names.every((n) => n === plain(n)), p.name); assert.ok(p.path.includes(p.name) || p.order % 1000 === 0, p.name); }
  assert.equal(new Set(list.map((p) => `${p.href}|${p.name}`)).size, list.length);
  assert.deepEqual(list.map((p) => p.order), [...list.map((p) => p.order)].sort((a, b) => a - b));
  // The browser runs the same search on that list.
  assert.equal(searchPlaces("reuniones", JSON.parse(JSON.stringify(list)))[0].place.href, "/mi-dia/reuniones");
  // English screen: English names, the Spanish ones still work.
  const en = person("NEGOCIADOR_COMERCIAL", "EN");
  assert.equal(top("meetings", en).place.path, "MY DAY → Meetings");
  assert.equal(top("reuniones", en).place.href, "/mi-dia/reuniones");
});

test("no other name hides a section behind another one", () => {
  // Typing the real name of a section must never open a different one.
  const list = placesFor(ger);
  for (const p of list) {
    const r = searchPlaces(p.name, list, 30).filter((x) => x.exact);
    assert.ok(r.length > 0 && r[0].score >= 100, p.name);
    assert.ok(r.filter((x) => x.score >= 100).some((x) => x.place.href === p.href), `${p.name} → ${r[0].place.path}`);
  }
});

console.log(process.exitCode ? "Sections: there are failures" : `Sections: ${passed} tests passed`);
