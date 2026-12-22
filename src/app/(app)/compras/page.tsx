import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { makeI18n } from "@/lib/i18n";
import { STATUS, STATUSES, countByStatus, isOpen, matchesSearch, nextText, type OrderStatus } from "@/lib/order-status";
import { loadOrderRows, placeHref, type OrderRow } from "@/lib/order-statuses";

// Every supplier order and its status in one list (owner, 2026-12-21): where each one is and what it needs next,
// without opening them one by one. The status is worked out from the records (src/lib/order-status.ts), never
// chosen by hand. Filters by status, person, customer and supplier, with a count per status and a search box.

type SP = { estado?: string; persona?: string; cliente?: string; proveedor?: string; q?: string };

export default async function ComprasPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireUser();
  const i = makeI18n(user.lang);
  const { t } = i;
  const sp = await searchParams;
  const rows = await loadOrderRows();

  const q = (sp.q ?? "").trim().slice(0, 100);
  const persona = sp.persona === "yo" ? user.id : sp.persona ?? "";
  const estado: OrderStatus | "abiertas" | "todas" = sp.estado === "todas" ? "todas" : (STATUSES as readonly string[]).includes(sp.estado ?? "") ? (sp.estado as OrderStatus) : "abiertas";
  // Every filter but the status: the chips count what is left in each status.
  const scope = rows.filter((r) => (!persona || r.owner.id === persona) && (!sp.cliente || r.account.id === sp.cliente) && (!sp.proveedor || r.supplier.id === sp.proveedor) && matchesSearch(q, r.hay));
  const shown = scope.filter((r) => (estado === "todas" ? true : estado === "abiertas" ? isOpen(r.st) : r.st.status === estado));
  const n = countByStatus(scope.map((r) => r.st));
  const open = scope.filter((r) => isOpen(r.st)).length;
  const filtered = !!(persona || sp.cliente || sp.proveedor || q);

  const href = (patch: Partial<SP>) => {
    const p = new URLSearchParams();
    const all: SP = { estado: estado === "abiertas" ? undefined : estado, persona: sp.persona, cliente: sp.cliente, proveedor: sp.proveedor, q: q || undefined, ...patch };
    for (const [k, v] of Object.entries(all)) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `/compras?${s}` : "/compras";
  };
  const uniq = <T extends { id: string; name: string }>(xs: T[]) => [...new Map(xs.map((x) => [x.id, x])).values()].sort((a, b) => a.name.localeCompare(b.name));
  const people = uniq(rows.map((r) => r.owner)), customers = uniq(rows.map((r) => r.account)), suppliers = uniq(rows.map((r) => r.supplier));
  const label = (s: OrderStatus) => t(STATUS[s].es, STATUS[s].en);

  const Row = ({ r }: { r: OrderRow }) => {
    const { st } = r;
    return (
      <tr>
        <td><b>{r.supplier.name}</b><span className="src">{r.code} v{r.version} · {i.day(r.date)}</span></td>
        <td>{r.deal.code ? <Link href={`/deals/${r.deal.id}`}>{r.deal.code}</Link> : <Link href={`/deals/${r.deal.id}`}>{r.deal.title}</Link>} · {r.account.name}
          <span className="src">{r.owner.name}{r.deal.customerPo ? ` · ${t("OC", "PO")} ${r.deal.customerPo}` : ""}{r.deal.stock ? ` · ${t("compra para stock", "stock purchase")}` : ""}</span></td>
        <td className="n val">{r.currency} {i.n2(r.total)}{r.paid > 0 && <span className="src">{t("pagado", "paid")} {i.n2(r.paid)}</span>}</td>
        <td><span className={`sig ${STATUS[st.status].sig} ost`} data-s={st.status}>{label(st.status)}</span>
          <span className="src">{st.partial ? `${t("en parte", "partly")} · ` : ""}{t("desde", "since")} {i.dateShort(st.since)}</span></td>
        <td className="small ost-next">
          {st.next ? <Link href={placeHref(st.next.place, r, st.next.ref)}>{nextText(st.next, i.es)}</Link>
            : <span className="muted">{st.status === "IN_WAREHOUSE" ? t("Compra para stock: termina en bodega", "Stock purchase: it ends in the warehouse") : st.status === "CANCELLED" ? t("Nada por resolver", "Nothing to settle") : "—"}</span>}
          {st.alert && <Link className="risk-t block" href={`/compras/${r.id}#plan-pago`}>{st.alert.kind === "STOPPED" ? t(`Pago detenido: «${st.alert.label}»`, `Payment stopped: “${st.alert.label}”`) : t(`Pago vencido: «${st.alert.label}»`, `Payment overdue: “${st.alert.label}”`)}</Link>}
        </td>
        <td className="n"><Link className="btn secondary sm" href={`/compras/${r.id}`}>{t("Abrir", "Open")}</Link></td>
      </tr>
    );
  };

  // Grouped by status, in the order an order moves; within one, the longest in that status first.
  const groups = STATUSES.map((s) => ({ s, rows: shown.filter((r) => r.st.status === s).sort((a, b) => a.st.since.getTime() - b.st.since.getTime()) })).filter((g) => g.rows.length);

  return (
    <>
      <div className="ph">
        <div>
          <div className="crumb">{t("Operaciones", "Operations")}</div>
          <h1>{t("Compras a proveedores", "Supplier purchasing")}</h1>
          <p>{t("Todas las órdenes a proveedores, con su estado y lo que sigue. SOLU calcula el estado de los registros: nadie lo elige a mano. Aprobado o enviado al banco no es pagado: solo cuenta lo confirmado.", "Every supplier order, with its status and what comes next. SOLU works the status out from the records: nobody picks it by hand. Approved or sent to the bank isn't paid: only confirmed counts.")}</p>
        </div>
      </div>

      <section className="ost-bar" aria-label={t("Filtros", "Filters")}>
        <nav className="fu-chips" aria-label={t("Estado", "Status")}>
          <Link href={href({ estado: undefined })} className={estado === "abiertas" ? "on" : undefined}>{t("Abiertas", "Open")} <span className="fu-n">{open}</span></Link>
          {STATUSES.map((s) => <Link key={s} href={href({ estado: s })} className={`${estado === s ? "on" : ""}${n[s] ? "" : " zero"}`.trim() || undefined}><i className="odot" data-s={s} aria-hidden />{label(s)} <span className="fu-n">{n[s]}</span></Link>)}
          <Link href={href({ estado: "todas" })} className={estado === "todas" ? "on" : undefined}>{t("Todas", "All")} <span className="fu-n">{scope.length}</span></Link>
        </nav>
        <form method="get" className="ost-filt">
          {estado !== "abiertas" && <input type="hidden" name="estado" value={estado} />}
          <label className="small">{t("Persona", "Person")}<select name="persona" defaultValue={sp.persona ?? ""}><option value="">{t("Todas las personas", "Everyone")}</option><option value="yo">{t("Mis órdenes", "My orders")}</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label className="small">{t("Cliente", "Customer")}<select name="cliente" defaultValue={sp.cliente ?? ""}><option value="">{t("Todos los clientes", "All customers")}</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label className="small">{t("Proveedor", "Supplier")}<select name="proveedor" defaultValue={sp.proveedor ?? ""}><option value="">{t("Todos los proveedores", "All suppliers")}</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label className="small grow">{t("Buscar", "Search")}<input name="q" defaultValue={q} maxLength={100} placeholder={t("Orden, Necesidad, cliente, proveedor, OC o producto", "Order, Need, customer, supplier, PO or product")} /></label>
          <button type="submit" className="secondary">{t("Filtrar", "Filter")}</button>
          {filtered && <Link href={href({ persona: undefined, cliente: undefined, proveedor: undefined, q: undefined })} className="small">{t("Limpiar", "Clear")}</Link>}
        </form>
      </section>

      <div className="card flush">
        <table className="ost-t">
          <thead><tr><th>{t("Proveedor y orden", "Supplier and order")}</th><th>{t("Necesidad y cliente", "Need and customer")}</th><th className="n">{t("Valor", "Value")}</th><th>{t("Estado", "Status")}</th><th>{t("Lo que sigue", "What comes next")}</th><th /></tr></thead>
          <tbody>
            {groups.map((g) => [
              <tr className="grpr" key={g.s}><td colSpan={6}><i className="odot" data-s={g.s} aria-hidden />{label(g.s)} <span>· {g.rows.length}</span></td></tr>,
              ...g.rows.map((r) => <Row key={r.id} r={r} />),
            ])}
            {rows.length === 0 && <tr><td colSpan={6} className="empty"><b>{t("No hay compras a proveedores", "No supplier purchases")}</b>{t("Se preparan con un clic desde la pestaña Ejecutar de una Necesidad con OC aceptada.", "They're prepared in one click from the Execute tab of a Need with an accepted PO.")}</td></tr>}
            {rows.length > 0 && shown.length === 0 && <tr><td colSpan={6} className="empty"><b>{t("Ninguna orden con estos filtros", "No order matches these filters")}</b><Link href="/compras">{t("Ver las órdenes abiertas", "See the open orders")}</Link></td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
