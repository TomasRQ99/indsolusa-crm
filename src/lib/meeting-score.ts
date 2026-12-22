// MI DÍA → Reuniones: how a meeting is scored (owner's request 2026-12-21: "score the meeting based on Sandler and
// Carnegie sales methodologies, to see how efficient the meeting was, and with that give feedback and
// recommendations"). Pure rules, no database.
//
// The assistant (an AI) only proposes a level from 0 to 3 for each point below, with the words that prove it. The
// numbers are computed here, by fixed rules, so the same levels always give the same score (Constitution: the AI
// proposes, rules decide). It scores the conversation, never the person: no personality, no comparison between
// colleagues. The keys are also written in the assistant's rules (instrucciones-informe.md, section 12): change both.

type Txt = { es: string; en: string };
export type Block = "SANDLER" | "CARNEGIE" | "EFICIENCIA";
export type Criterion = { key: string; block: Block; label: Txt; good: Txt; tip: Txt; drill: Txt };

export const BLOCKS: Record<Block, Txt & { about: Txt }> = {
  SANDLER: { es: "Sandler", en: "Sandler", about: { es: "Las etapas de una venta consultiva: confianza, acuerdo previo, dolor, presupuesto, decisión, presentación y siguiente paso. Solo en reuniones con un cliente o prospecto.", en: "The stages of a consultative sale: trust, up-front contract, pain, budget, decision, presentation and next step. Only in meetings with a customer or prospect." } },
  CARNEGIE: { es: "Carnegie", en: "Carnegie", about: { es: "Cómo tratamos a las personas: interés sincero, escuchar, hablar de lo que les importa, usar su nombre, reconocer, no discutir y preguntar en vez de ordenar.", en: "How we treat people: sincere interest, listening, talking about what matters to them, using their name, recognising, not arguing and asking instead of telling." } },
  EFICIENCIA: { es: "Eficiencia", en: "Efficiency", about: { es: "Si la reunión sirvió: propósito cumplido, buen uso del tiempo, quién habló, preguntas abiertas y compromisos claros.", en: "Whether the meeting was worth it: purpose achieved, good use of time, who spoke, open questions and clear commitments." } },
};

const c = (key: string, block: Block, label: Txt, good: Txt, tip: Txt, drill: Txt): Criterion => ({ key, block, label, good, tip, drill });

/** The 19 points, in the order they are shown. `good` is what a 3 looks like; `tip` and `drill` are the house's
 *  recommendation when the point keeps coming out low. */
export const CRITERIA: Criterion[] = [
  c("vinculo", "SANDLER", { es: "Vínculo y confianza", en: "Bonding and rapport" },
    { es: "Se creó confianza y se habló de igual a igual, sin vender de entrada.", en: "Trust was built and both sides spoke as equals, without selling from the start." },
    { es: "Antes de hablar de nosotros, conversa un par de minutos sobre su operación y escucha cómo la cuentan.", en: "Before talking about us, spend a couple of minutes on their operation and listen to how they describe it." },
    { es: "Haz dos preguntas sobre su planta antes de decir qué hacemos.", en: "Ask two questions about their plant before saying what we do." }),
  c("acuerdo_previo", "SANDLER", { es: "Acuerdo previo", en: "Up-front contract" },
    { es: "Al empezar se acordó el tiempo, el propósito, lo que cada lado quería y que un «no» estaba bien.", en: "At the start, time, purpose, what each side wanted and that a “no” was fine were agreed." },
    { es: "Abre con: «Tenemos 30 minutos; quiero entender cómo compran hoy sus repuestos y, al final, decidimos juntos si tiene sentido un siguiente paso. ¿Les parece?».", en: "Open with: “We have 30 minutes; I'd like to understand how you buy spare parts today and, at the end, we decide together whether a next step makes sense. Does that work?”." },
    { es: "Escribe tu acuerdo previo en una frase antes de la reunión y dilo en el primer minuto.", en: "Write your up-front contract in one sentence before the meeting and say it in the first minute." }),
  c("dolor", "SANDLER", { es: "Dolor", en: "Pain" },
    { es: "Se llegó a un ejemplo real, su causa, lo que les cuesta y a quién afecta.", en: "The conversation reached a real example, its cause, what it costs them and who it affects." },
    { es: "Cuando nombren un problema, pide un ejemplo y pregunta qué les costó: «¿Qué pasó la última vez? ¿Cuánto les costó?».", en: "When they name a problem, ask for an example and what it cost: “What happened last time? What did it cost you?”." },
    { es: "Por cada problema que oigas, haz tres preguntas más antes de ofrecer algo.", en: "For every problem you hear, ask three more questions before offering anything." }),
  c("presupuesto", "SANDLER", { es: "Presupuesto", en: "Budget" },
    { es: "Se habló de cuánto les cuesta hoy el problema y de dónde sale el dinero para resolverlo.", en: "They talked about what the problem costs today and where the money to solve it comes from." },
    { es: "Pregunta con naturalidad: «Cuando necesitan un repuesto urgente, ¿de qué presupuesto sale y quién lo aprueba?».", en: "Ask naturally: “When you need an urgent part, which budget does it come from and who approves it?”." },
    { es: "Lleva escrita una pregunta de presupuesto y hazla después de que digan lo que les cuesta el problema.", en: "Bring one budget question written down and ask it after they say what the problem costs." }),
  c("decision", "SANDLER", { es: "Decisión", en: "Decision" },
    { es: "Quedó claro quién decide, cómo compran y cómo se registra un proveedor.", en: "It became clear who decides, how they buy and how a supplier gets registered." },
    { es: "Pregunta: «Si esto les sirve, ¿cómo sigue? ¿Quién más participa en la decisión?».", en: "Ask: “If this works for you, what happens next? Who else takes part in the decision?”." },
    { es: "Antes de cerrar, confirma en voz alta quién decide y cuál es el siguiente paso de su compra.", en: "Before closing, confirm out loud who decides and what the next step of their purchase is." }),
  c("presentacion", "SANDLER", { es: "Presentar solo lo que resuelve", en: "Presenting only what solves it" },
    { es: "Lo que contamos de nosotros respondió a los dolores que ellos dijeron, sin catálogo ni promesas nuevas.", en: "What we told about us answered the pains they voiced, with no catalogue and no new promises." },
    { es: "Presenta solo lo que responde a lo que te dijeron: «Dijeron que esto les cuesta tanto; así lo resolvemos…».", en: "Present only what answers what they told you: “You said this costs you so much; this is how we solve it…”." },
    { es: "Limita la presentación a tres puntos, cada uno unido a un dolor que dijeron.", en: "Limit the presentation to three points, each tied to a pain they voiced." }),
  c("cierre", "SANDLER", { es: "Siguiente paso", en: "Next step" },
    { es: "Se acordó qué hace cada lado y para cuándo, con fecha.", en: "What each side does next, and by when, was agreed with a date." },
    { es: "Cierra con: «Entonces ustedes nos envían esto el jueves y nosotros respondemos el lunes. ¿Lo dejamos así?».", en: "Close with: “So you send us this on Thursday and we answer on Monday. Shall we leave it like that?”." },
    { es: "No termines la reunión sin decir en voz alta quién, qué y cuándo.", en: "Do not end the meeting without saying out loud who, what and when." }),

  c("interes", "CARNEGIE", { es: "Interés sincero", en: "Sincere interest" },
    { es: "Se preguntó por la persona y su trabajo con interés real, no solo por la venta.", en: "We asked about the person and their work with real interest, not only about the sale." },
    { es: "Pregunta por su trabajo: «¿Cómo es un día normal para su equipo de mantenimiento?».", en: "Ask about their work: “What is a normal day like for your maintenance team?”." },
    { es: "Anota antes de la reunión una cosa que quieras aprender de esa persona.", en: "Before the meeting, write down one thing you want to learn from that person." }),
  c("escuchar", "CARNEGIE", { es: "Escuchar y dejar hablar", en: "Listening and letting them talk" },
    { es: "Se escuchó sin interrumpir y se repitió en nuestras palabras lo que dijeron.", en: "We listened without interrupting and repeated in our words what they said." },
    { es: "Después de una respuesta importante, resume antes de seguir: «Si entendí bien, …».", en: "After an important answer, summarise before moving on: “If I understood well, …”." },
    { es: "Después de cada respuesta importante, resume en una frase antes de seguir.", en: "After each important answer, summarise in one sentence before moving on." }),
  c("sus_intereses", "CARNEGIE", { es: "Hablar de lo que le importa", en: "Talking about what matters to them" },
    { es: "Se habló en términos de sus intereses (su planta, sus paradas, su jefe), no de los nuestros.", en: "We spoke in terms of their interests (their plant, their stoppages, their boss), not ours." },
    { es: "Cambia «nosotros tenemos» por «ustedes podrían»: une cada cosa que digas a algo que les importa.", en: "Swap “we have” for “you could”: tie everything you say to something that matters to them." },
    { es: "Que la mitad de tus frases empiecen con «ustedes» y no con «nosotros».", en: "Make half of your sentences start with “you” rather than “we”." }),
  c("nombre", "CARNEGIE", { es: "Usar su nombre", en: "Using their name" },
    { es: "Se usó el nombre de las personas, bien dicho.", en: "People's names were used, and said correctly." },
    { es: "Usa el nombre de la persona al saludar, al preguntar y al cerrar.", en: "Use the person's name when greeting, when asking and when closing." },
    { es: "Escribe los nombres de los asistentes al empezar y úsalos al menos dos veces.", en: "Write down the attendees' names at the start and use them at least twice." }),
  c("reconocimiento", "CARNEGIE", { es: "Reconocimiento sincero", en: "Honest appreciation" },
    { es: "Se reconoció algo concreto y verdadero de su trabajo o de su empresa.", en: "Something concrete and true about their work or their company was recognised." },
    { es: "Reconoce algo concreto y cierto: «Lo que cuentan de su plan de mantenimiento está muy bien pensado».", en: "Recognise something concrete and true: “What you describe of your maintenance plan is very well thought out”." },
    { es: "Busca una cosa que valga la pena reconocer y dila con un ejemplo.", en: "Find one thing worth recognising and say it with an example." }),
  c("sin_discutir", "CARNEGIE", { es: "Sin discutir", en: "Not arguing" },
    { es: "Las dudas y objeciones se recibieron con preguntas, sin discutir ni decir que estaban equivocados.", en: "Doubts and objections were met with questions, without arguing or saying they were wrong." },
    { es: "Ante una objeción, pregunta antes de responder: «Entiendo. ¿Qué les pasó para pensar eso?».", en: "Faced with an objection, ask before answering: “I understand. What happened that makes you think so?”." },
    { es: "Ante la próxima objeción, haz una pregunta antes de dar cualquier respuesta.", en: "At the next objection, ask a question before giving any answer." }),
  c("preguntar", "CARNEGIE", { es: "Preguntar en vez de decir", en: "Asking instead of telling" },
    { es: "Se guió con preguntas, para que las ideas y las conclusiones fueran de ellos.", en: "We led with questions, so the ideas and conclusions were theirs." },
    { es: "En vez de «deberían tener repuestos en bodega», pregunta «¿qué pasaría si tuvieran ese repuesto a mano?».", en: "Instead of “you should keep spares in stock”, ask “what would happen if you had that part at hand?”." },
    { es: "Convierte en pregunta la próxima recomendación que quieras dar.", en: "Turn the next recommendation you want to give into a question." }),

  c("proposito", "EFICIENCIA", { es: "Propósito cumplido", en: "Purpose achieved" },
    { es: "La reunión logró lo que se buscaba con ella.", en: "The meeting achieved what it was for." },
    { es: "Escribe antes qué quieres llevarte de la reunión y revísalo cinco minutos antes de terminar.", en: "Write down beforehand what you want from the meeting and check it five minutes before the end." },
    { es: "Escribe el propósito en una frase y léelo antes de entrar.", en: "Write the purpose in one sentence and read it before joining." }),
  c("tiempo", "EFICIENCIA", { es: "Uso del tiempo", en: "Use of time" },
    { es: "El tiempo se fue en lo importante, sin desvíos largos ni temas repetidos.", en: "Time went to what mattered, with no long detours or repeated topics." },
    { es: "Cuando la conversación se desvíe, vuelve con: «Esto es importante; ¿lo anotamos y volvemos a lo de antes?».", en: "When the conversation drifts, come back with: “This matters; shall we note it and go back to what we were on?”." },
    { es: "Mira el reloj a la mitad de la reunión y decide qué falta.", en: "Check the clock halfway through and decide what is still missing." }),
  c("palabras", "EFICIENCIA", { es: "Quién habló", en: "Who spoke" },
    { es: "Con un cliente, el cliente dijo cerca del 70 % de las palabras; en las demás, nadie acaparó.", en: "With a customer, the customer said about 70 % of the words; in other meetings, nobody took over." },
    { es: "Pregunta y calla: deja que el silencio después de una pregunta lo llene el otro.", en: "Ask and stay quiet: let the other side fill the silence after a question." },
    { es: "Después de cada pregunta, cuenta hasta tres en silencio.", en: "After each question, count to three in silence." }),
  c("preguntas_abiertas", "EFICIENCIA", { es: "Preguntas abiertas", en: "Open questions" },
    { es: "Se usaron preguntas abiertas (cómo, qué, cuéntenme), de una en una.", en: "Open questions (how, what, tell me) were used, one at a time." },
    { es: "Haz una sola pregunta a la vez y que empiece por «cómo» o «qué».", en: "Ask one question at a time, starting with “how” or “what”." },
    { es: "Prepara cinco preguntas abiertas antes de la reunión.", en: "Prepare five open questions before the meeting." }),
  c("compromisos", "EFICIENCIA", { es: "Compromisos claros", en: "Clear commitments" },
    { es: "Cada compromiso quedó con quién, qué y para cuándo.", en: "Every commitment was left with who, what and by when." },
    { es: "Repite al final cada compromiso con su responsable y su fecha.", en: "At the end, repeat every commitment with its owner and its date." },
    { es: "Cierra leyendo la lista de compromisos y pide que la confirmen.", en: "Close by reading the list of commitments and asking them to confirm it." }),
];
export const CRITERION = new Map(CRITERIA.map((x) => [x.key, x]));
export const CRITERIA_KEYS = CRITERIA.map((x) => x.key);

export const LEVELS: Record<number, Txt & { tone: string }> = {
  0: { es: "Faltó", en: "Missing", tone: "risk" },
  1: { es: "Débil", en: "Weak", tone: "risk" },
  2: { es: "A medias", en: "Partly", tone: "attn" },
  3: { es: "Logrado", en: "Achieved", tone: "ok" },
};
export const KINDS = { CLIENTE: { es: "Con cliente o prospecto", en: "With a customer or prospect" }, PROVEEDOR: { es: "Con proveedor", en: "With a supplier" }, INTERNA: { es: "Interna", en: "Internal" } } as const;
export type Kind = keyof typeof KINDS;

export type Level = 0 | 1 | 2 | 3;
/** One point as the assistant judged it. `nivel` null = does not apply, or no evidence was given. */
export type Scored = { clave: string; nivel: Level | null; evidencia: string; minuto: string; mejor: string };
export type Advice = { titulo: string; accion: string; frase: string };
export type MeetingScore = { tipo: Kind; criterios: Scored[]; fortalezas: string[]; recomendaciones: Advice[] };

const str = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

/** The assistant's answer cut down to the known shape. A level without its evidence is not counted. */
export function cleanScore(v: unknown): MeetingScore | null {
  if (!v || typeof v !== "object") return null;
  const d = v as Record<string, unknown>;
  const tipo: Kind = String(d.tipo) in KINDS ? (String(d.tipo) as Kind) : "INTERNA";
  const seen = new Set<string>();
  const criterios: Scored[] = [];
  for (const x of Array.isArray(d.criterios) ? d.criterios : []) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    const clave = String(o.clave ?? "");
    if (!CRITERION.has(clave) || seen.has(clave)) continue;
    seen.add(clave);
    const evidencia = str(o.evidencia, 400);
    const n = String(o.nivel ?? "").trim();
    let nivel: Level | null = /^[0-3]$/.test(n) ? (Number(n) as Level) : null;
    if (!evidencia) nivel = null; // every judgement carries its evidence
    if (tipo !== "CLIENTE" && CRITERION.get(clave)!.block === "SANDLER") nivel = null; // Sandler is for sales meetings
    criterios.push({ clave, nivel, evidencia, minuto: str(o.minuto, 12), mejor: str(o.mejor, 300) });
  }
  criterios.sort((a, b) => CRITERIA_KEYS.indexOf(a.clave) - CRITERIA_KEYS.indexOf(b.clave));
  const fortalezas = (Array.isArray(d.fortalezas) ? d.fortalezas : []).map((x) => str(x, 300)).filter(Boolean).slice(0, 3);
  const recomendaciones = (Array.isArray(d.recomendaciones) ? d.recomendaciones : []).map((x) => {
    const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const titulo = str(o.titulo, 90), accion = str(o.accion, 400);
    return titulo || accion ? { titulo, accion, frase: str(o.frase, 300) } : null;
  }).filter((x): x is Advice => x !== null).slice(0, 3);
  if (!criterios.some((x) => x.nivel !== null)) return null;
  return { tipo, criterios, fortalezas, recomendaciones };
}

/** With fewer points than this judged, there is no score: too little to say anything fair. */
export const MIN_SCORED = 5;
/** How much each block weighs in the total. Sandler only counts in a meeting with a customer or prospect. */
export const WEIGHTS: Record<Kind, Record<Block, number>> = {
  CLIENTE: { SANDLER: 40, CARNEGIE: 30, EFICIENCIA: 30 },
  PROVEEDOR: { SANDLER: 0, CARNEGIE: 40, EFICIENCIA: 60 },
  INTERNA: { SANDLER: 0, CARNEGIE: 40, EFICIENCIA: 60 },
};
export const BANDS = [
  { min: 85, es: "Excelente", en: "Excellent", tone: "ok" },
  { min: 70, es: "Buena", en: "Good", tone: "ok" },
  { min: 50, es: "A medias", en: "Partly there", tone: "attn" },
  { min: 0, es: "Por mejorar", en: "To improve", tone: "risk" },
] as const;
export const bandOf = (score: number) => BANDS.find((b) => score >= b.min) ?? BANDS[BANDS.length - 1];

export type ScoreNumbers = { total: number | null; blocks: Record<Block, number | null>; judged: number };

/** The numbers, always by these rules: each block = points earned / points possible (3 per judged point), and
 *  the total = the blocks weighted for the kind of meeting. */
export function scoreOf(s: MeetingScore | null): ScoreNumbers {
  const blocks: Record<Block, number | null> = { SANDLER: null, CARNEGIE: null, EFICIENCIA: null };
  if (!s) return { total: null, blocks, judged: 0 };
  const judged = s.criterios.filter((x) => x.nivel !== null);
  for (const b of Object.keys(blocks) as Block[]) {
    if (!WEIGHTS[s.tipo][b]) continue;
    const mine = judged.filter((x) => CRITERION.get(x.clave)!.block === b);
    if (mine.length) blocks[b] = Math.round((100 * mine.reduce((a, x) => a + (x.nivel as number), 0)) / (3 * mine.length));
  }
  let sum = 0, w = 0;
  for (const b of Object.keys(blocks) as Block[]) if (blocks[b] !== null) { sum += WEIGHTS[s.tipo][b] * (blocks[b] as number); w += WEIGHTS[s.tipo][b]; }
  const total = judged.length >= MIN_SCORED && w ? Math.round(sum / w) : null;
  return { total, blocks, judged: judged.length };
}

/** The weakest points of one meeting (level 0 or 1), the most important first, for the house's recommendations
 *  when the assistant gave none. */
export function weakest(s: MeetingScore | null, n = 3): Scored[] {
  if (!s) return [];
  return s.criterios.filter((x) => x.nivel !== null && x.nivel <= 1).sort((a, b) => (a.nivel as number) - (b.nivel as number) || CRITERIA_KEYS.indexOf(a.clave) - CRITERIA_KEYS.indexOf(b.clave)).slice(0, n);
}

export type TrendPoint = { key: string; avg: number; times: number };
export type Trend = {
  count: number;
  total: number | null;
  blocks: Record<Block, number | null>;
  /** last meeting's total minus the average of the ones before it (needs two meetings) */
  change: number | null;
  /** points that keep coming out low (average 1.5 or less, in two meetings or more), the lowest first */
  gaps: TrendPoint[];
  /** points that keep coming out well (average 2.5 or more, in two meetings or more) */
  strengths: TrendPoint[];
};
export const TREND_SIZE = 10;

/** How a person's last meetings went, from their scores alone. `items` in any order. */
export function scoreTrend(items: { at: Date; score: MeetingScore | null }[]): Trend {
  const scored = items.map((x) => ({ at: x.at, s: x.score, n: scoreOf(x.score) })).filter((x) => x.n.total !== null).sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, TREND_SIZE);
  const avg = (v: number[]) => (v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null);
  const blocks = { SANDLER: null, CARNEGIE: null, EFICIENCIA: null } as Record<Block, number | null>;
  for (const b of Object.keys(blocks) as Block[]) blocks[b] = avg(scored.map((x) => x.n.blocks[b]).filter((v): v is number => v !== null));
  const per = new Map<string, number[]>();
  for (const x of scored) for (const k of x.s!.criterios) if (k.nivel !== null) per.set(k.clave, [...(per.get(k.clave) ?? []), k.nivel]);
  const points = [...per].map(([key, v]) => ({ key, avg: Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10, times: v.length })).filter((p) => p.times >= 2);
  const order = (a: TrendPoint, b: TrendPoint) => CRITERIA_KEYS.indexOf(a.key) - CRITERIA_KEYS.indexOf(b.key);
  const before = scored.slice(1).map((x) => x.n.total as number);
  return {
    count: scored.length,
    total: avg(scored.map((x) => x.n.total as number)),
    blocks,
    change: scored.length >= 2 ? (scored[0].n.total as number) - (avg(before) as number) : null,
    gaps: points.filter((p) => p.avg <= 1.5).sort((a, b) => a.avg - b.avg || order(a, b)).slice(0, 3),
    strengths: points.filter((p) => p.avg >= 2.5).sort((a, b) => b.avg - a.avg || order(a, b)).slice(0, 2),
  };
}

