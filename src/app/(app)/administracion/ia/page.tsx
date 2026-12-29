import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { makeI18n } from "@/lib/i18n";
import { canManageAll } from "@/lib/permissions";
import { aiConfigured, aiKeyHints, aiSpentThisMonth, aiUsageByFeature } from "@/lib/ai";
import { testAiConnection } from "./actions";

// Inteligencia artificial: is the company's AI key connected, does it work, how much it has spent this month, and
// which options it turns on. The key itself is never shown or typed here: it lives in Render → Environment.

const FEATURES: { keys: string[]; es: string; en: string; whereEs: string; whereEn: string; href: string }[] = [
  { keys: ["NEED_DRAFT"], es: "Crear Necesidad con IA", en: "Create Need with AI", whereEs: "COMERCIAL → Necesidades · Nueva Necesidad", whereEn: "COMMERCIAL → Needs · New Need", href: "/deals" },
  { keys: ["PART_WEB"], es: "Buscar en internet", en: "Search the internet", whereEs: "MERCADO → Localizar repuestos", whereEn: "MARKET → Find parts", href: "/localizar" },
  { keys: ["PROFORMA_READ"], es: "Llenar con IA (leer la proforma del proveedor)", en: "Fill in with AI (read the supplier's proforma)", whereEs: "En la Liquidación de costos, arriba de las piezas", whereEn: "On the Cost settlement, above the pieces", href: "/deals" },
  { keys: ["DUTY_WEB"], es: "Calcular impuestos con IA", en: "Calculate taxes with AI", whereEs: "En la Liquidación de costos, panel «Herramientas»", whereEn: "On the Cost settlement, “Tools” panel", href: "/deals" },
  { keys: ["PRICE_WEB"], es: "Investigar el precio de mercado", en: "Research the market price", whereEs: "En la Liquidación de costos, panel «Herramientas»", whereEn: "On the Cost settlement, “Tools” panel", href: "/deals" },
  { keys: ["TARIFF_WEB"], es: "Posición arancelaria y restricciones (Revisar con IA)", en: "Tariff heading and restrictions (Check with AI)", whereEs: "En la Necesidad, pestaña Localizar", whereEn: "On the Need, Locate tab", href: "/deals" },
  { keys: ["PART_PHOTO"], es: "Buscar por foto", en: "Search by photo", whereEs: "MERCADO → Localizar repuestos", whereEn: "MARKET → Find parts", href: "/localizar" },
  { keys: ["mail-progress", "mail-offer", "mail-rewrite", "mail-translate"], es: "Redactar y reescribir con IA (correos de una Necesidad)", en: "Draft and rewrite with AI (emails of a Need)", whereEs: "En el correo, bloque «Reescribir con IA»", whereEn: "On the email, “Rewrite with AI” block", href: "/cotizaciones" },
  { keys: ["mail-delay"], es: "Proponer con IA (aviso de retraso)", en: "Propose with AI (delay notice)", whereEs: "En una Necesidad atrasada · Aviso de retraso", whereEn: "On a late Need · Delay notice", href: "/mi-dia" },
  { keys: ["BUDGET_INSIGHT"], es: "Prioridades del día del presupuesto comercial", en: "Commercial budget's priorities of the day", whereEs: "COMERCIAL → Presupuesto comercial → Cumplimiento y radar", whereEn: "COMMERCIAL → Commercial budget → Achievement and radar", href: "/comercial/presupuesto/cumplimiento" },
  { keys: ["DAY_VOICE"], es: "Registrar por voz (bloques de trabajo)", en: "Log by voice (work blocks)", whereEs: "MI DÍA → Hoy → Tu día, y la ventana de cada bloque", whereEn: "MY DAY → Today → Your day, and each block's window", href: "/mi-dia" },
  { keys: ["VISIT_DRAFT"], es: "Borrador con IA (resultado de una visita)", en: "AI draft (visit outcome)", whereEs: "COMERCIAL → Visitas → una visita", whereEn: "COMMERCIAL → Visits → a visit", href: "/visitas" },
  { keys: ["WEEK_REPORT"], es: "Sugerencias del informe semanal del equipo", en: "Suggestions of the team's weekly report", whereEs: "MI DÍA → Mi semana → Informe semanal de mi equipo (una consulta por persona, cada semana)", whereEn: "MY DAY → My week → My team's weekly report (one request per person, each week)", href: "/mi-plan/informe-equipo" },
];

export default async function AiPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; msg?: string }> }) {
  const [sp, user] = await Promise.all([searchParams, requireUser()]);
  const i = makeI18n(user.lang);
  const { t } = i;
  const can = canManageAll(user) || user.role === "ADMINISTRACION";
  const on = aiConfigured();
  const [spent, usage] = await Promise.all([aiSpentThisMonth(), aiUsageByFeature()]);
  const hints = on ? [] : aiKeyHints();
  const usd = (v: number) => `USD ${v.toFixed(2)}`;
  const of = (keys: string[]) => usage.filter((u) => keys.includes(u.feature)).reduce((a, u) => ({ calls: a.calls + u.calls, usd: a.usd + u.usd }), { calls: 0, usd: 0 });
  const test = of(["PING"]);
  const errs: Record<string, string> = {
    permiso: t("La prueba la hacen Gerencia, Dirección Comercial o Administración.", "The test is run by Management, the Commercial Director or Administration."),
    OFF: t("No hay llave conectada en este servidor. Sigue los pasos de «Cómo conectar la llave», abajo.", "No key is connected on this server. Follow the steps under “How to connect the key”, below."),
    AUTH: t("Anthropic no aceptó la llave. Suele ser una llave mal copiada, borrada o de otra cuenta: crea una nueva en la consola de Anthropic y pégala completa en Render.", "Anthropic did not accept the key. It is usually a key that was copied badly, deleted or from another account: create a new one in the Anthropic console and paste all of it in Render."),
    RATE: t("Anthropic dice que hay demasiadas solicitudes en este momento. Espera un minuto y prueba de nuevo.", "Anthropic says there are too many requests right now. Wait a minute and test again."),
    REFUSED: t("La IA respondió, pero rechazó la prueba. La llave funciona; prueba de nuevo.", "AI answered, but declined the test. The key works; test again."),
    BAD_OUTPUT: t("La IA respondió, pero la respuesta llegó incompleta. La llave funciona; prueba de nuevo.", "AI answered, but the answer arrived incomplete. The key works; test again."),
    API: t("La llave está puesta, pero Anthropic no completó la prueba. Lo más común es que la cuenta no tenga saldo: revisa «Billing» en la consola de Anthropic.", "The key is set, but Anthropic did not complete the test. Most often the account has no credit: check “Billing” in the Anthropic console."),
  };

  return (
    <>
      <div className="ph"><div><h1>{t("Inteligencia artificial", "Artificial intelligence")}</h1><p>{t("Si la llave de IA de la empresa está conectada, si funciona, cuánto ha gastado este mes y qué opciones enciende. La IA solo prepara borradores: una persona siempre revisa antes de guardar o enviar.", "Whether the company's AI key is connected, whether it works, how much it has spent this month and which options it turns on. AI only prepares drafts: a person always reviews before saving or sending.")}</p></div></div>
      {sp.ok === "prueba" && <div className="note okn" role="status">{t("La prueba salió bien: la llave funciona y las opciones de IA están encendidas.", "The test went well: the key works and the AI options are on.")}</div>}
      {sp.err && errs[sp.err] && <div className="note risk" role="alert">{errs[sp.err]}{sp.msg && (sp.err === "API" || sp.err === "AUTH") ? <span className="src block">{t("Anthropic respondió: ", "Anthropic answered: ")}{sp.msg}</span> : null}</div>}

      <section className="sum">
        <div data-tone={on ? "ok" : "attn"}><span className="k">{t("Llave de IA", "AI key")}</span><span className="v">{on ? t("Conectada", "Connected") : t("Sin conectar", "Not connected")}</span><span className="s">{on ? t("las opciones de IA están encendidas", "the AI options are on") : t("las opciones de IA están apagadas", "the AI options are off")}</span></div>
        <div><span className="k">{t("Gastado este mes", "Spent this month")}</span><span className="v">{usd(spent.usd)}</span><span className="s">{t(`${spent.calls} uso(s)`, `${spent.calls} use(s)`)}</span></div>
        <div><span className="k">{t("Tope del mes", "Month's cap")}</span><span className="v">{t("Sin tope", "No cap")}</span><span className="s">{t("SOLU no pausa la IA por gasto: el límite es el saldo de la cuenta de Anthropic", "SOLU does not pause AI for spending: the limit is the Anthropic account's credit")}</span></div>
      </section>

      {!on && can && (
        <div className="note attn" role="status">
          <b>{t("Este servidor no ve ninguna llave.", "This server sees no key.")}</b>{" "}
          {hints.length === 0
            ? t("No hay ninguna variable con nombre de llave de IA en el servicio que está corriendo. Revisa en Render que la variable se llame exactamente ANTHROPIC_API_KEY, que esté en este servicio (no en otro ni en un grupo sin enlazar) y que se haya guardado con «Save, rebuild, and deploy».", "There is no variable named like an AI key on the running service. Check in Render that the variable is called exactly ANTHROPIC_API_KEY, that it is on this service (not another one or an unlinked group) and that it was saved with “Save, rebuild, and deploy”.")
            : hints.map((h) => h.empty ? t(`La variable ${h.name} existe, pero está vacía: pega la llave en su valor y guarda.`, `The variable ${h.name} exists, but it is empty: paste the key into its value and save.`) : t(`Hay una variable ${h.name} con valor, pero SOLU espera ANTHROPIC_API_KEY: cámbiale el nombre en Render.`, `There is a variable ${h.name} with a value, but SOLU expects ANTHROPIC_API_KEY: rename it in Render.`)).join(" ")}
          <span className="src block">{t("Después de guardar en Render, espera a que el despliegue termine (dice «Live») y recarga esta página.", "After saving in Render, wait for the deploy to finish (it says “Live”) and reload this page.")}</span>
        </div>
      )}
      <section className="jblock loc-sec">
        <div className="jbh"><b>{t("PRUEBA DE LA LLAVE", "KEY TEST")}</b></div>
        {can ? (
          <form action={testAiConnection} className="qa-row" style={{ alignItems: "center", flexWrap: "wrap" }}>
            <button type="submit" disabled={!on} style={{ flex: "0 0 auto" }}>{t("Probar la conexión", "Test the connection")}</button>
            <span className="src" style={{ flex: "1 1 320px" }}>{on ? t("Hace una pregunta mínima a la IA con la llave de la empresa. Cuesta menos de un centavo de dólar y queda en la tabla de abajo.", "It asks AI one minimal question with the company's key. It costs less than one US cent and shows in the table below.") : t("Primero conecta la llave: los pasos están abajo.", "Connect the key first: the steps are below.")}</span>
          </form>
        ) : <p className="src">{errs.permiso}</p>}
      </section>

      <section className="jblock loc-sec">
        <div className="jbh"><b>{t("QUÉ ENCIENDE LA LLAVE", "WHAT THE KEY TURNS ON")}</b><span className="grow" /><span className="src">{t("uso de este mes", "this month's use")}</span></div>
        <div className="tscroll"><table>
          <thead><tr><th>{t("Opción", "Option")}</th><th>{t("Dónde está", "Where it is")}</th><th className="n">{t("Usos", "Uses")}</th><th className="n">{t("Costo", "Cost")}</th></tr></thead>
          <tbody>
            {FEATURES.map((f) => { const u = of(f.keys); return (
              <tr key={f.keys[0]}><td><Link href={f.href}>{t(f.es, f.en)}</Link></td><td>{t(f.whereEs, f.whereEn)}</td><td className="n">{u.calls || "—"}</td><td className="n">{u.calls ? usd(u.usd) : "—"}</td></tr>
            ); })}
            {test.calls > 0 && <tr><td>{t("Pruebas de conexión", "Connection tests")}</td><td>{t("Esta página", "This page")}</td><td className="n">{test.calls}</td><td className="n">{usd(test.usd)}</td></tr>}
          </tbody>
        </table></div>
        <p className="src">{t("El costo es una cuenta de SOLU con los precios públicos de Anthropic; la factura real está en la consola de Anthropic.", "The cost is SOLU's own count at Anthropic's public prices; the real bill is in the Anthropic console.")}</p>
      </section>

      <section className="jblock loc-sec">
        <div className="jbh"><b>{t("CÓMO CONECTAR LA LLAVE", "HOW TO CONNECT THE KEY")}</b></div>
        <ol className="ia-steps">
          <li>{t("En platform.claude.com, crea la cuenta de la empresa, agrega saldo en «Billing» y crea una llave en «API keys». Cópiala completa: empieza por sk-ant-.", "At platform.claude.com, create the company's account, add credit under “Billing” and create a key under “API keys”. Copy all of it: it starts with sk-ant-.")}</li>
          <li>{t("En Render, abre el servicio de SOLU y «Environment». En la variable ANTHROPIC_API_KEY pega la llave y guarda. Render reinicia SOLU en unos minutos.", "In Render, open the SOLU service and “Environment”. Paste the key into the ANTHROPIC_API_KEY variable and save. Render restarts SOLU in a few minutes.")}</li>
          <li>{t("Vuelve a esta página y haz clic en «Probar la conexión».", "Come back to this page and click “Test the connection”.")}</li>
        </ol>
        <p className="src">{t("La llave es como una contraseña con saldo: nunca la pegues en un correo, un chat o una pantalla de SOLU. SOLU no tiene tope mensual: para limitar el gasto, pon un límite o apaga la recarga automática en «Billing» de la consola de Anthropic.", "The key is like a password with credit: never paste it into an email, a chat or a SOLU screen. SOLU has no monthly cap: to limit spending, set a limit or turn off automatic top-up under “Billing” in the Anthropic console.")}</p>
      </section>
    </>
  );
}
