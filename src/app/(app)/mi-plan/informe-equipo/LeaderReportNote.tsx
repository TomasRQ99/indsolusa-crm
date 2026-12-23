import Link from "next/link";
import { leaderReportFor } from "@/lib/week-report";

// One true line wherever a person reads who sees what of their week. While «Informe semanal de mi equipo» is turned
// on and someone receives this person's report, the screens that say «nothing else leaves your screen» also say what
// that report carries, and link the page where the person reads the same thing. With the report off, or when nobody
// receives it, nothing is drawn: those screens read as before.

const TEXT = {
  monday: {
    es: "que incluye tu semana: tus objetivos y cómo quedaron, el tiempo comprometido y real de tu sesión del lunes, tus resultados, lo que está en riesgo y cómo planeaste tu tiempo por familia. Tampoco incluye tu agenda, tus bloques ni tus notas.",
    en: "which includes your week: your objectives and how they ended, the committed and real time of your Monday session, your results, what is at risk and how you planned your time by family. It does not include your agenda, your blocks or your notes either.",
  },
  close: {
    es: "que incluye lo que SOLU te señala aquí, como punto de partida para conversar contigo. No incluye lo que escribes al cerrar tu semana.",
    en: "which includes what SOLU points out to you here, as a starting point for a conversation with you. It does not include what you write when closing your week.",
  },
} as const;

export async function LeaderReportNote({ userId, week, es, about, className = "small" }: { userId: string; week: string; es: boolean; about: keyof typeof TEXT; className?: string }) {
  const lr = await leaderReportFor(userId, week).catch(() => null);
  if (!lr) return null;
  const who = new Intl.ListFormat(es ? "es" : "en", { style: "long", type: "conjunction" }).format([...lr.names, ...(lr.gerencia ? [es ? "Gerencia" : "Management"] : [])]);
  const many = lr.names.length + (lr.gerencia ? 1 : 0) > 1;
  const lead = about === "monday"
    ? (es ? `Además, ${who} ${many ? "reciben" : "recibe"} cada semana el «Informe semanal de mi equipo»,` : `Besides, ${who} ${many ? "receive" : "receives"} “My team's weekly report” each week,`)
    : (es ? `${who} ${many ? "reciben" : "recibe"} cada semana el «Informe semanal de mi equipo»,` : `${who} ${many ? "receive" : "receives"} “My team's weekly report” each week,`);
  return (
    <p className={className} data-leader-report>
      {lead} {es ? TEXT[about].es : TEXT[about].en}{" "}
      <Link href={lr.path}>{es ? "Ver lo que reciben de mí" : "See what they receive about me"}</Link>
    </p>
  );
}
