import { SIDE, type ClientDoc } from "./meeting-rules";

// MI DÍA → Reuniones · the document for the customer, as a short deck of 16:9 pages (browser "Print → Save as PDF").
// It says what we understood in the meeting, what it costs them today, how we can help and what happens next.
// Built only from ClientDoc: no prices, no costs, no supplier names, nothing from the internal report.

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export type DeckFrame = {
  lang: "es" | "en";
  /** USA | CO */
  seller: string;
  date: Date;
  ownerName: string;
  ownerEmail: string;
  /** true while a person has not yet looked it over: shows a notice on screen, never on paper */
  draft: boolean;
  logo?: string | null;
};

/** What each company does, in the words the house uses. Fixed text: the assistant never writes this page. */
const HOW = {
  USA: {
    brand: "IndSolUSA",
    line: { es: "Repuestos industriales para plantas en Latinoamérica y el Caribe", en: "Industrial spare parts for plants in Latin America and the Caribbean" },
    steps: {
      es: [["Localizar", "Encontramos la pieza exacta con el fabricante o con un distribuidor autorizado."], ["Comprar", "Compramos por ustedes, con un solo interlocutor de principio a fin."], ["Coordinar el envío", "Coordinamos el despacho hasta su planta y les contamos en qué va."]],
      en: [["Locate", "We find the exact part with the manufacturer or an authorised distributor."], ["Buy", "We buy on your behalf, with one point of contact from start to finish."], ["Coordinate shipping", "We coordinate the shipment to your plant and keep you posted."]],
    },
  },
  CO: {
    brand: "ImportSoluciones",
    line: { es: "Repuestos industriales para su planta", en: "Industrial spare parts for your plant" },
    steps: {
      es: [["Localizar", "Encontramos la pieza exacta con el fabricante o con un distribuidor autorizado."], ["Comprar e importar", "Compramos por ustedes y nos encargamos de traerla."], ["Entregar", "Coordinamos la entrega en su planta y les contamos en qué va."]],
      en: [["Locate", "We find the exact part with the manufacturer or an authorised distributor."], ["Buy and import", "We buy on your behalf and take care of bringing it in."], ["Deliver", "We coordinate delivery at your plant and keep you posted."]],
    },
  },
} as const;

export function renderDeck(d: ClientDoc, f: DeckFrame) {
  const en = f.lang === "en";
  const t = (es: string, e: string) => (en ? e : es);
  const co = HOW[f.seller === "CO" ? "CO" : "USA"];
  const day = new Intl.DateTimeFormat(en ? "en-US" : "es-CO", { day: "numeric", month: "long", year: "numeric", timeZone: "America/Bogota" }).format(f.date);
  const foot = `<footer><span>${esc(co.brand.toUpperCase())}</span><span>${esc((en ? co.line.en : co.line.es).toUpperCase())}</span></footer>`;
  const mark = f.logo && f.seller !== "CO" ? `<img class="logo" src="${esc(f.logo)}" alt="${esc(co.brand)}">` : `<div class="wordmark">${esc(co.brand)}</div>`;
  const head = (over: string, title: string) => `<div class="top"><div><div class="over">${esc(over)}</div><h2>${esc(title)}</h2></div>${mark}</div>`;
  const who = (k: keyof typeof SIDE) => `<span class="who ${k.toLowerCase()}">${esc(k === "NOSOTROS" ? co.brand : k === "USTEDES" ? d.cliente || t("Ustedes", "You") : t("Juntos", "Together"))}</span>`;
  const pages: string[] = [];

  // 1 · cover
  pages.push(`<section class="slide cover"><div class="left">${mark}
    <div class="over">${esc(d.antetitulo || t("Lo que conversamos y cómo podemos apoyarlos", "What we discussed and how we can support you"))}</div>
    <h1>${esc(d.titulo)}</h1>
    <div class="rule"></div>
    <div class="client">${esc(d.cliente)}</div>
    <div class="by">${esc(day)} · ${esc(t("Preparado por", "Prepared by"))} ${esc(f.ownerName)}</div></div>
    <div class="right" aria-hidden="true"><div class="orbit"><span class="hub">${esc(t("SU PLANTA", "YOUR PLANT"))}</span>${co.steps[en ? "en" : "es"].map((s, i) => `<span class="node n${i + 1}">${esc(s[0].toUpperCase())}</span>`).join("")}</div></div>${foot}</section>`);

  // 2 · what we understood
  if (d.entendimos.puntos.length)
    pages.push(`<section class="slide">${head(t("Lo que entendimos", "What we understood"), d.entendimos.titulo || t("Así vemos hoy su operación", "How we see your operation today"))}
    <div class="cards c${d.entendimos.puntos.length}">${d.entendimos.puntos.map((p) => `<div class="card"><div class="lab">${esc(p.etiqueta)}</div>${p.valor ? `<div class="val">${esc(p.valor)}</div>` : ""}<div class="txt">${esc(p.texto)}</div></div>`).join("")}</div>
    <p class="ask">${esc(t("Si algo no quedó como es, corríjannos: preferimos partir de lo correcto.", "If we got something wrong, please correct us: we would rather start from what is right."))}</p>${foot}</section>`);

  // 3 · what it costs them today
  if (d.retos.length)
    pages.push(`<section class="slide split"><div class="dark"><div class="over">${esc(t("En sus palabras", "In your words"))}</div><h2>${t("Lo que hoy<br><em>les cuesta</em>", "What it costs<br><em>you today</em>")}</h2><div class="bar"></div><p>${esc(t("Lo que nos contaron en la reunión, sin interpretarlo de más.", "What you told us in the meeting, without reading too much into it."))}</p></div>
    <div class="light">${mark}<ol class="num">${d.retos.map((p, i) => `<li><span class="n k${i % 3}">${i + 1}</span><div><b>${esc(p.titulo)}</b><p>${esc(p.texto)}</p></div></li>`).join("")}</ol></div>${foot}</section>`);

  // 4 · how we can help
  if (d.apoyo.length)
    pages.push(`<section class="slide split"><div class="dark"><div class="over">${esc(t("Nuestro apoyo", "Our support"))}</div><h2>${t("Cómo podemos<br><em>ayudar</em>", "How we can<br><em>help</em>")}</h2><div class="bar"></div>
    ${d.ganan.length ? `<div class="over o2">${esc(t("Con esto, ustedes", "With this, you"))}</div>${d.ganan.map((g) => `<div class="gain"><b>${esc(g.titulo)}</b><span>${esc(g.texto)}</span></div>`).join("")}` : ""}</div>
    <div class="light">${mark}<ol class="num">${d.apoyo.map((p, i) => `<li><span class="n k${i % 3}">${i + 1}</span><div><b>${esc(p.titulo)}</b><p>${esc(p.texto)}</p></div></li>`).join("")}</ol></div>${foot}</section>`);

  // 5 · how we work (fixed)
  pages.push(`<section class="slide">${head(t("Cómo trabajamos", "How we work"), t("Tres pasos, un solo interlocutor", "Three steps, one point of contact"))}
    <div class="steps">${co.steps[en ? "en" : "es"].map((s, i) => `<div class="step"><span class="n k${i}">${i + 1}</span><b>${esc(s[0])}</b><p>${esc(s[1])}</p></div>`).join("")}</div>${foot}</section>`);

  // 6 · next steps
  if (d.plan.length)
    pages.push(`<section class="slide">${head(t("Próximos pasos", "Next steps"), t("Lo que sigue y quién lo hace", "What comes next and who does it"))}
    <table class="plan"><thead><tr><th>${esc(t("Paso", "Step"))}</th><th>${esc(t("Quién", "Who"))}</th><th>${esc(t("Cuándo", "When"))}</th></tr></thead><tbody>${d.plan.map((p) => `<tr><td><b>${esc(p.paso)}</b>${p.texto ? `<p>${esc(p.texto)}</p>` : ""}</td><td>${who(p.quien)}</td><td class="when">${esc(p.cuando || t("Por definir", "To be defined"))}</td></tr>`).join("")}</tbody></table>${foot}</section>`);

  // 7 · close
  pages.push(`<section class="slide close"><div class="left">${mark}<div class="over">${esc(t("Para continuar", "To continue"))}</div><h2>${esc(d.cierre || t("¿Les parece que sigamos por aquí?", "Shall we go on from here?"))}</h2>
    ${d.notas.length ? `<ul class="notes">${d.notas.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}</div>
    <div class="right"><div class="over">${esc(t("Su contacto", "Your contact"))}</div><b>${esc(f.ownerName)}</b><span>${esc(f.ownerEmail)}</span><span class="co">${esc(co.brand)}</span></div>${foot}</section>`);

  return `<!doctype html><html lang="${en ? "en" : "es"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(d.titulo)} · ${esc(d.cliente)}</title>
<style>
:root{--ink:#16202e;--dark:#0d1b2a;--muted:#5d6b7e;--line:#d8dee7;--soft:#f1f3f6;--orange:#e8701a;--blue:#1463d6}
*{box-sizing:border-box}html,body{margin:0}body{background:#7d8591;color:var(--ink);font:13px/1.45 "Segoe UI",system-ui,-apple-system,Arial,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.tools{max-width:960px;margin:14px auto 0;display:flex;gap:10px;align-items:center;justify-content:space-between;color:#fff;font-size:13px}
.tools button{font:inherit;padding:7px 14px;border:0;background:#fff;border-radius:6px;cursor:pointer}
.tools .draft{background:#fff3e0;color:#8a4b00;padding:6px 10px;border-radius:6px}
.deck{width:960px;margin:14px auto 30px}
.slide{position:relative;width:960px;height:540px;background:#fff;margin:0 0 16px;overflow:hidden;page-break-after:always;break-after:page;padding:44px 50px 54px}
.slide:last-child{page-break-after:auto;break-after:auto}
footer{position:absolute;left:0;right:0;bottom:0;height:30px;background:var(--dark);color:#fff;display:flex;justify-content:space-between;align-items:center;padding:0 50px;font-size:8.5px;font-weight:700;letter-spacing:.22em}
.over{font-size:9.5px;font-weight:700;letter-spacing:.26em;text-transform:uppercase;color:var(--muted)}
h1{font-size:44px;line-height:1.04;letter-spacing:-.02em;margin:14px 0 0;font-weight:800}
h2{font-size:29px;line-height:1.1;letter-spacing:-.015em;margin:8px 0 0;font-weight:800}
h2 em{font-style:normal;color:var(--orange)}
.logo{height:38px;width:auto;display:block}.wordmark{font-weight:800;font-size:17px;letter-spacing:-.01em;color:var(--ink)}
.top{display:flex;justify-content:space-between;align-items:flex-start;gap:24px}
.cover{padding:0;display:flex}.cover .left{width:58%;padding:60px 50px 0}.cover .left .over{margin-top:56px;color:var(--blue)}
.cover .rule{width:52px;height:3px;background:var(--muted);margin:26px 0 22px}.cover .client{font-size:19px;font-weight:700}.cover .by{margin-top:8px;color:var(--muted);font-size:12px}
.cover .right{width:42%;background:#262a30;position:relative}
.orbit{position:absolute;left:50%;top:46%;width:270px;height:270px;margin:-135px 0 0 -135px;border:7px solid var(--orange);border-radius:50%}
.orbit .hub{position:absolute;left:50%;top:50%;width:92px;height:92px;margin:-46px 0 0 -46px;border-radius:50%;background:#fff;color:var(--dark);font-size:9px;font-weight:800;letter-spacing:.08em;display:flex;align-items:center;justify-content:center;text-align:center;border:3px solid var(--orange)}
.orbit .node{position:absolute;color:#fff;font-size:9px;font-weight:700;letter-spacing:.12em;white-space:nowrap}
.orbit .node::before{content:"";display:inline-block;width:13px;height:13px;border-radius:50%;margin-right:7px;vertical-align:-2px;background:var(--blue)}
.orbit .n1{left:34px;top:44px}.orbit .n2{right:10px;top:118px}.orbit .n2::before{background:#fff}.orbit .n3{left:40px;bottom:46px}.orbit .n3::before{background:var(--orange)}
.cards{display:grid;gap:16px;margin-top:38px}.cards.c1{grid-template-columns:1fr}.cards.c2{grid-template-columns:1fr 1fr}.cards.c3{grid-template-columns:repeat(3,1fr)}.cards.c4{grid-template-columns:repeat(4,1fr)}
.card{background:var(--soft);padding:22px 18px 20px;min-height:200px}.card .lab{font-size:9px;font-weight:700;letter-spacing:.2em;text-transform:uppercase;color:var(--muted)}
.card .val{font-size:34px;font-weight:800;color:var(--blue);line-height:1.1;margin-top:18px;letter-spacing:-.02em}.card .txt{margin-top:12px;font-size:12.5px}
.ask{position:absolute;left:50px;right:50px;bottom:50px;color:var(--muted);font-size:11.5px;margin:0}
.split{padding:0;display:flex}.split .dark{width:39%;background:#262a30;color:#fff;padding:54px 34px 0 50px}.split .dark .over{color:#c9d0da}.split .dark h2{color:#fff;font-size:33px;margin-top:12px}
.split .dark .bar{width:64px;height:4px;background:var(--orange);margin:30px 0 16px}.split .dark p{color:#d5dbe3;font-size:12px;margin:0}
.split .dark .o2{color:var(--orange);margin-bottom:10px}.gain{border-left:3px solid var(--orange);padding:1px 0 1px 11px;margin:0 0 11px}.gain b{display:block;font-size:12.5px}.gain span{font-size:11px;color:#d5dbe3}
.split .light{width:61%;padding:40px 50px 0 42px;position:relative}.split .light .logo,.split .light .wordmark{position:absolute;right:50px;top:36px}
ol.num{list-style:none;margin:62px 0 0;padding:0}ol.num li{display:flex;gap:18px;align-items:flex-start;padding:13px 0;border-bottom:1px solid var(--line)}ol.num li:last-child{border-bottom:0}
ol.num b{font-size:15.5px;letter-spacing:-.01em}ol.num p{margin:4px 0 0;color:var(--muted);font-size:12px}
.n{flex:none;width:38px;height:38px;border-radius:50%;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;font-size:16px;background:var(--dark)}.n.k1{background:var(--blue)}.n.k2{background:var(--orange)}
.steps{display:grid;grid-template-columns:repeat(3,1fr);gap:18px;margin-top:44px}.step{border-top:4px solid var(--dark);background:var(--soft);padding:24px 20px;min-height:230px}
.step:nth-child(2){border-top-color:var(--blue)}.step:nth-child(3){border-top-color:var(--orange)}.step b{display:block;font-size:20px;margin-top:20px;letter-spacing:-.01em}.step p{color:var(--muted);margin:8px 0 0;font-size:12.5px}
table.plan{width:100%;border-collapse:collapse;margin-top:30px}table.plan th{text-align:left;font-size:9px;letter-spacing:.2em;text-transform:uppercase;color:var(--muted);padding:0 10px 8px 0;border-bottom:1.5px solid var(--ink)}
table.plan td{padding:11px 10px 11px 0;border-bottom:1px solid var(--line);vertical-align:top}table.plan td b{font-size:14px}table.plan td p{margin:3px 0 0;color:var(--muted);font-size:11.5px}
.who{display:inline-block;font-size:8.5px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;padding:6px 9px;background:var(--blue);color:#fff;white-space:nowrap;max-width:170px;overflow:hidden;text-overflow:ellipsis}
.who.ustedes{background:#d9dee6;color:var(--ink)}.who.juntos{background:var(--orange)}.when{white-space:nowrap;font-weight:600;font-size:12px}
.close{padding:0;display:flex}.close .left{width:62%;padding:54px 44px 0 50px}.close .left .over{margin-top:44px}.close .left h2{font-size:27px;margin-top:12px}
.notes{margin:24px 0 0;padding:0 0 0 16px;color:var(--muted);font-size:11.5px}.notes li{margin:0 0 5px}
.close .right{width:38%;background:var(--soft);padding:150px 40px 0;display:flex;flex-direction:column;gap:4px}.close .right b{font-size:19px;margin-top:10px}.close .right span{color:var(--muted)}.close .right .co{margin-top:16px;font-weight:800;color:var(--ink)}
@media (max-width:1000px){.deck,.tools{zoom:.62}}@media (max-width:640px){.deck,.tools{zoom:.36}}
@page{size:960px 540px;margin:0}
@media print{body{background:#fff}.tools{display:none}.deck{margin:0;zoom:1}.slide{margin:0}}
</style></head><body>
<div class="tools"><span${f.draft ? ' class="draft"' : ""}>${esc(f.draft ? t("Borrador escrito por el asistente: léelo completo antes de compartirlo.", "Draft written by the assistant: read all of it before sharing.") : t("Documento para el cliente", "Document for the customer"))}</span><button onclick="window.print()">${esc(t("Imprimir / guardar PDF", "Print / save PDF"))}</button></div>
<main class="deck">${pages.join("\n")}</main></body></html>`;
}
