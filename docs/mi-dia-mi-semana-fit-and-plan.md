# Mi Día & Mi Semana — fit, decisions and plan

Source: the owner's document «SOLU 2.0 — Diseño de "Mi Día & Mi Semana"» (32 sections), given on 2026-12-21. Its purpose, in the owner's words: "La finalidad NO es controlar minuto a minuto a la persona."

## What the owner decided (2026-12-21)

| # | Decision |
|---|---|
| 1 | Build it in **our CRM** (SOLU USA), not in the current SOLU nor in SOLU 2.0 (Waplicaciones). |
| 2 | Six parts, one at a time. Each part is shown to the owner and waits for their OK before the next. Nothing is published without "publicar". |
| 3 | Improve the screens that exist: «Hoy» stays and grows into Mi día; **«Mi Plan» becomes «Mi semana»**. No third screen. |
| 4 | Reserve for urgencies: **20 %** by default, each person changes it in Mi perfil. |

## The six parts

| Part | Sections of the document | State |
|---|---|---|
| 1. Mi semana | 3–14 | Built 2026-12-21; approved by the owner the same day; not published |
| 2. Mi día: timeline of the day, quick actions on a block, real time by timer or by hand, result + next move, planned vs actual | 15–18, 20–22 | Built 2026-12-21; approved by the owner the same day; not published |
| 3. Voice: say what happened and SOLU fills the result | 17 (audio), 18-C, 19, 20 | Built 2026-12-21; waits for the owner's OK; not published |
| 4. Closings: day (5 p.m.) and week, the optional last question, improvement questions in coach tone | 23–27 | Not started |
| 5. Leader, Director Comercial and Gerencia views; what could be automated | 28–31 | Not started |
| 6. Value Creation Journey | 32 | Not started |

## Part 1 — Mi semana (2026-12-21)

MI DÍA → **Mi semana** (`/mi-plan`, same address as the old Mi Plan so nothing that links to it breaks).

| Section | What is on screen |
|---|---|
| 3 Navigation | The tab «Mi Plan» is now «Mi semana», next to «Hoy». A block created here is the same record «Hoy» and «Pendientes» read, so nothing is typed twice. |
| 4–5 The week and its questions | `.wk-nav` (previous / next / back to this week), the week by hours, and «SOLU sugiere» grouped under the five questions of section 5, «¿Qué futuro necesito construir esta semana?» first. |
| 6 Work block | A block is a to-do **with time**: day, hour, planned minutes, family, activity, purpose, what it is tied to (Need, customer, project, exploration or a short text), owner, done. Real time, result, next move, note and audio belong to Part 2 and 3. |
| 7 Five families | Construir futuro · Convertir futuro · Cumplir · Convertir en caja · Recursos y administración, with the activities of the document as an optional list. Four hues plus a neutral grey, an icon and the family name on every block. |
| 8 Recurring blocks | «Bloques que se repiten»: weekly on chosen weekdays; change one day (move or open that block), «Cambiar todas», «Pausar» / «Reanudar», «Terminar». |
| 9 Drag & drop | Drag a block to another day or hour, pull its bottom edge to change the duration, drag a suggestion onto an hour to turn it into a block, click an empty space to create one. Everything is also possible without dragging (the block window and the buttons of each suggestion). |
| 10 Capacity | «Capacidad disponible» = working days × the person's working day − meetings and fixed commitments. Holidays (Colombia) and approved absences leave the day without capacity. |
| 11 Reserve | «Reserva para urgencias» = 20 % of the capacity (0–50 %, Mi perfil → Mi jornada). The strip reads Capacidad disponible · Programado · Reserva para urgencias · Libre, as in the document's example. |
| 12 Overload | "Has comprometido X sobre Y disponibles." with «Llevar a la próxima semana», «Acortar a la mitad», «Reprogramar o delegar» on each block, ordered by what can wait. Nothing is blocked and nothing moves by itself. A softer note when blocks only use part of the reserve. |
| 13 Suggestions | Each one says where it comes from and offers the five exits: «Agendar», «Resolver ahora», «Posponer» (until a day), «Delegar» (to a person), «No requiere acción». What is postponed, delegated or dismissed stays in sight under «Pospuestas, delegadas y sin acción» with «Traer de vuelta». |
| 14 Top 5 | «Mis Top 5»: customer, what we are solving, potential sale, potential Eságara, state, next move and its date, risk, and «Reservar 30 min» / «Reservar 60 min». A band above the week keeps the five in sight (who, and how much time each has this week, or «sin tiempo»); the full cards sit under the week so the week itself is on screen when the page opens. |

Code: `src/lib/week-rules.ts` (pure rules: families, activities, capacity, layout, series, suggestion order, marks), `src/lib/week.ts` (reads; `buildWeek`, `ensureSeries`, `placeInWeek`), `src/app/(app)/mi-plan/page.tsx`, `WeekBoard.tsx` (client: grid, drag, windows) and `actions.ts`, styles `wk-` in `globals.css`. Migration `20270216120000_work_blocks` (additive: nine columns on `Task`, `User.bufferPct`, tables `WorkSeries` and `WorkSuggestionMark`). `src/lib/plan.ts` (the old proposal of blocks) is gone. Checks: `npm run test:week`. Guides `miplan` (rewritten), `semana-bloques`, `semana-sugerencias`, `semana-capacidad`, `semana-top5`, `semana-repetir` (ES + EN).

### Where the suggestions come from

| Source in the document (section 4 and 13) | In Part 1 |
|---|---|
| Needs activas, cotizaciones vigentes, decisiones próximas, Deals, órdenes de compra, entregas, facturación, cartera, cupos, compromisos, riesgos | The lines of «Mi panorama» (its seven areas), each sent to its family |
| Top negocios por Eságara | The attention list of the focus, and «Mis Top 5» |
| Clientes por activar, clientes inactivos | Customers of the person with no call, meeting or email recorded in 45 days, strategic ones first (at most six) |
| Proyectos futuros, exploración de cuentas | Future opportunities and explorations of the person; project dates and tasks |
| Viajes / visitas | A planned visit shows on its day and is offered as a block; a trip labels its days |
| Reuniones ya programadas | Outlook meetings and project meetings with an hour sit on the week as fixed commitments |
| To-dos with no time | Open to-dos of the person; those with no family go under «Otros pendientes sin tiempo reservado» |
| **Oportunidades de Mercadeo, MIGO, confirmación de factura** | **Not included:** SOLU USA has no record of them today (see "Open") |

### Defaults taken in Part 1 (NOT confirmed)

| # | Default |
|---|---|
| MS-01 | A work block is a to-do with time, not a new kind of record: what is scheduled in Mi semana is what «Hoy» and «Pendientes» show, and a to-do with no time is offered as a suggestion. |
| MS-02 | When the person does not choose a family, SOLU reads it from what the block is tied to: a Need with an accepted purchase order (or won) = Cumplir; any other Need = Convertir futuro; a project = Recursos y administración; an exploration or a customer alone = Construir futuro; nothing tied = «Sin familia», counted apart until the person gives it one. |
| MS-03 | Capacity counts Monday to Friday. The working day is the person's own (Mi perfil), from 08:00. Only meetings **with an hour inside that window** are taken off; a visit has a day but no hour, so it is shown and offered as a block instead of being discounted. |
| MS-04 | A commercial trip labels its days («Viaje: destino») but does **not** reduce the capacity: on a trip the person still works, and the visits are the blocks. |
| MS-05 | The reserve is a share of the available capacity, rounded to the minute. The overload notice appears only when what is scheduled is more than the **available capacity**; using part of the reserve gives a softer note. |
| MS-06 | In the overload list, what can wait comes first: blocks with no date tied, then the farthest date, at most six. Done blocks are not listed; a block of a series does not offer «Llevar a la próxima semana». «Acortar a la mitad» is offered from 30 minutes and never goes under 15. |
| MS-07 | A customer is "quiet" at 45 days without a recorded call, meeting or email (the document's example). At most six are suggested, strategic customers first. |
| MS-08 | «Mis Top 5» are the first five of the person's focus, ordered by Eságara (the order the focus already uses). Strategic importance, next decision, commitment and risk show on the card but do not reorder it. |
| MS-09 | «Agendar» puts a 30-minute block in the first free space of a working day that has not passed, before the matter's date when it has one. «Agendar lo que tiene fecha esta semana» stops when the next block would use the reserve. |
| MS-10 | «Posponer» hides the suggestion until the chosen day. «No requiere acción» hides it until it becomes more serious than it was that day. «Delegar» creates a to-do for the other person, with no time (they decide when), saying who handed it over; the suggestion stays out while that to-do is open. |
| MS-11 | A repeating block is created for a week the first time that week is opened (or «Hoy», for the current week); not on holidays nor on days of approved absence. Changing or removing one day does not touch the others. «Terminar» keeps what was done. |
| MS-12 | Saturday and Sunday appear only when something falls on them. The grid shows 07:00–18:00 and grows when a block or meeting is outside; blocks snap to 15 minutes, from 15 minutes to 8 hours. |
| MS-13 | With Outlook connected, the event follows the block (create, move, delete). If Outlook fails, the block is saved anyway and the screen says so. |
| MS-14 | Each group of suggestions shows its first three; the rest opens with «Ver las N más». |
| MS-15 | Everyone plans their own week. Nobody sees another person's week in Part 1; the leader views are Part 5. |

### Checked (2026-12-21)

- `npm run test:week`: 13 rule checks (capacity, reserve, overload, first free gap, side-by-side layout, weekly series, suggestion order, marks).
- Browser, on a production build against a private local copy of the database, as a negotiator and as a leader: 55 checks. What is on screen and its figures (23); drag, stretch, open, create (9); the five exits, «Traer de vuelta», «Reservar 60 min», pause / resume / new series, next week (10); overload and its three ways out (5); the reserve in Mi perfil, «Hoy» and «Pendientes» still open (4); English (2); phone width (2).
- The migration applied on a fresh copy of the local database leaves nothing of these tables pending. The other suites still pass (panorama, quotes, countries, DHL).
- **Not checked:** Outlook (no Microsoft connection locally: the event that follows a block, «Enviar a mi Outlook», meetings read from the calendar); a touch screen (dragging was tested with a mouse; on a phone every action also has a button); the live site.
- Found on the way, not part of this work: the migration history does not apply to an empty database (an early migration expects `RfqRecipient` to exist). It does not affect the live site, whose database already exists.

### Open

- Oportunidades de Mercadeo, MIGO (customer's goods-receipt number) and invoice confirmation are in the document's list but have no record in SOLU USA today. They need their own data before they can be suggested.
- MS-04: should a trip reduce the capacity (travel hours), and by how much?
- The videos MI DÍA 01 «Hoy» and 02 «Pendientes» (and EMPEZAR 01) show the old tab name; the owner agreed to remake them once, after the last part.

## Part 2 — Mi día (2026-12-21)

MI DÍA → **Hoy** (`/mi-dia`). The page keeps its name and address; its first two sections are new: «Tus asuntos de hoy» replaces «Necesita de ti» and «Tu día» replaces «Tu agenda». Everything else on Hoy stays where it was, under them.

| Section | What is on screen |
|---|---|
| 15 Hoy, extremely simple | «TUS ASUNTOS DE HOY»: at most seven matters, told family by family (future first), the heading counting each family. A matter is either a situation of the attention list (why now, what changed, impact, next move and its quick actions) or a suggestion of Mi semana that is for today (its fact and the four exits: «Agendar …», «Posponer», «Delegar», «No requiere acción»; «Resolver ahora» goes to the record). The rest waits behind «N asuntos más, de menor consecuencia». The greeting counts the same matters. |
| 16 Timeline of the day | «TU DÍA»: today's blocks and fixed commitments (Outlook meetings, project dates, planned visits) by hour, an «Ahora HH:MM» line, what has no hour at the end, «De días anteriores, sin cerrar» (this week) with «Pasar a hoy», «Mañana, …: N bloques y M compromisos fijos», and the day's line «Planeado: … · Real: … · disponible …». |
| 17 Quick actions on a block | On each row «▶ Iniciar» / «■ Detener», «Finalizar» and «Más». «Más» opens the block window, now shared by Mi semana and Mi día: Iniciar · Finalizar · Registrar avance · Añadir nota · Reprogramar · Delegar · Abrir (the Need) · Abrir cliente, «Lo que ha pasado en este bloque» and, folded, «Cambiar el bloque» (the Part 1 form with «Llevar a la próxima semana», «Quitar de la semana», «Borrar»). |
| 18 Real time | By timer (one at a time, a strip «Cronómetro en marcha» on Hoy and on Mi semana) or by hand («Registrar avance» → «Trabajé», or «Tiempo real (opcional)» when finishing, with «Fue lo planeado: …» in one click). Voice (18-C) is Part 3. |
| 20 Result in one click | «¿Qué cambió?»: Terminado · Avanzó · Esperando tercero · Necesita decisión · Bloqueado · Reprogramado · No fue necesario. "Un clic en lo que cambió. No hace falta escribir nada más." |
| 21 Next move | Offered already written («Continuar: …») with the next working day; the question changes with the result («¿Qué esperas, y de quién?», «¿Qué hay que decidir, y quién decide?», «¿Qué lo destraba?»). Optional for «Terminado» and «No fue necesario». The toast says where it went. |
| 22 Planned vs actual | «Planeado: 1 h · Real: 1 h 25» on every block (Hoy and Mi semana), and «Real: sin registrar» when nothing was said. Same neutral ink either way: going over is never red. |

Code: `src/lib/day-rules.ts` (pure rules: results, time parsing, timer, planned vs actual, picking the matters), `src/lib/day.ts` (`dayView`, `mattersOf`), `src/app/(app)/mi-dia/DayBoard.tsx` (client: Tu día), `src/app/(app)/mi-plan/BlockDialog.tsx` (the block window, shared), `mi-plan/actions.ts` (section "Mi día": `startTimer`, `stopTimer`, `logProgress`, `removeEntry`, `closeBlock`, `reopenBlock`), `mi-dia/actions.ts` (`matterSchedule`, `matterSnooze`, `matterDismiss`, `matterDelegate`), `mi-dia/page.tsx`; `src/lib/midia.ts` now gives each situation its family and no longer reads the calendar; `src/lib/week.ts` adds real time, result, the log and the running timer to each block. Migration `20270217120000_work_time` (additive: `Task.timerAt`, `Task.result`, `Task.resultAt`; table `WorkEntry`, one line per thing that happened on a block: time, note, result, move). Styles `mat-` and `dy-` in `globals.css`. Checks: `npm run test:day`. Guides `midia-today` and `midia-agenda` (rewritten), `dia-tiempo-real` and `dia-finalizar` (new), `semana-bloques` step 5, and «Tu agenda» → «Tu día» in `proy-linea-fechas`, `proy-notas`, `colores` (ES + EN).

### Defaults taken in Part 2 (NOT confirmed)

| # | Default |
|---|---|
| MD-01 | One timer at a time per person. Starting another block stops the first one and counts its time; the toast says so. |
| MD-02 | A timer open for more than 8 hours, or started on another day, is not counted: SOLU marks it «quedó abierto» and asks for the time by hand. Less than one minute counts nothing. |
| MD-03 | Time typed by hand counts on the day it is typed, at most 16 hours a line. SOLU reads 45, 45 min, 1:15, 1 h 15, 1,5 h, 2 horas, hora y media, media hora; a bare number is minutes; anything else is refused with an example. |
| MD-04 | All results close the block except «Reprogramado», which moves it to the chosen day and hour. A block that leaves today (or an earlier day) for a later day is kept as a fact of that day, to learn from it in Part 4. |
| MD-05 | The next move goes to the Need the block is tied to (its next move with the date, or, for «Esperando tercero», a controlled wait until that date) and the result goes to the Need's history. A block tied to no Need gets a follow-up block with no hour on that day in the person's week. The proposed date is the next working day (Monday to Friday; the person changes it on holidays). |
| MD-06 | A block with real time on record cannot be deleted, nor can its series day be removed: it is closed (for example «No fue necesario») and the time stays. |
| MD-07 | The seven matters: each family first takes its places (Futuro 2, Convertir 2, Cumplir 1, Caja 1), the places left go to the most serious of everything; one line per Need; on a tie a situation goes before a suggestion. A suggestion is for today when it puts a result at risk or needs care, when its date is today or earlier, or when it is future to build. |
| MD-08 | The greeting counts the matters of the list. The number beside MI DÍA in the menu still counts situations, as before, so the two can differ. |
| MD-09 | «De días anteriores, sin cerrar» looks at the current week only (Monday to yesterday). |
| MD-10 | A note added on a block tied to a Need also goes to the Need's history; removing it from the block does not remove it from the Need. |
| MD-11 | Order of Hoy: greeting · Tus asuntos de hoy · Tu día · Mi tablero · Dinero · Mis proyectos · Futuro / Esperando / Señales. |

Known limit: the Convertir and Caja situations of Hoy come from the attention list that Hoy already had, while the suggestions of Mi semana come from Mi panorama. Both feed «Tus asuntos de hoy», one line per Need, so the same Need is never told twice.

### Checked (2026-12-21)

- `npm run test:day`: 14 rule checks (results, reading typed time, timer, planned vs actual, quotas, one per Need, ties, what is for today, the day's view, the seven matters). `test:week` (13), `test:panorama`, `test:quotes`, `test:countries`, `test:dhl` still pass.
- Browser, on a production build against the private local copy: 75 checks, as a negotiator and as a leader. What is on screen and its figures (23); the timer: start, one at a time, stop, a timer left open, the same in Mi semana (12); finishing with each kind of result, where the next move goes, progress by hand, notes, rescheduling, reopening, the refused delete and the block's log (25); the exits of a matter (6); English (6); phone width (3). The Part 1 browser checks (55) still pass on the same build.
- The migration applied on a fresh copy of the local database (both Part 1 and Part 2 migrations) leaves nothing of these tables pending.
- **Not checked:** Outlook (meetings in Tu día, the event that follows a rescheduled block); «De días anteriores, sin cerrar» on screen (the tests ran on a Monday; the rule is checked in `test:day`); a touch screen; the live site.

### Open

- Voice (section 18-C and 19) is Part 3 (built; see below).
- The videos MI DÍA 01 «Hoy» and EMPEZAR 01 show «Necesita de ti» and «Tu agenda», which no longer exist; MI DÍA 02 shows the old tab name. The owner agreed to remake them once, after the last part.

## Part 3 — Voz (2026-12-21)

MI DÍA → Hoy → **Tu día**, and the window of every block (on Hoy and on Mi semana): «🎙 Registrar por voz».

| Section | What is on screen |
|---|---|
| 17 «Grabar audio» and 19 Registro por voz | «🎙 Registrar por voz» is the main button of «Tu día» («+ Bloque» beside it is now secondary); it is also in the strip «Cronómetro en marcha» and in each block window. The person taps «🎙 Hablar», says what happened and taps again to finish; SOLU proposes by itself. The proposal: «Bloque» (from «Tu día», SOLU finds which of the open blocks it was, or «Trabajo no planeado»), «Tiempo real», «Lo que se logró», «Pendiente (opcional)», «¿Qué cambió?» and the next move with its date. The person corrects and confirms with «Confirmar y cerrar el bloque» (or «Confirmar y reprogramar»), or uses «Guardar solo el avance», «Volver a dictar» or «Cancelar». Nothing is saved before confirming ("El usuario confirma"). |
| 18-C Voice for real time | "Estuve una hora y veinte trabajando en esta cotización" → «Tiempo real: 1 h 20». Time said aloud shows as «por voz» in «Lo que ha pasado en este bloque». |
| 20 Writing, the second way | The same box takes typed text («Lo que dijiste (puedes corregirlo o escribirlo)» → «Ver lo que SOLU propone»). A small 🎙 next to the notes of «Finalizar», «Registrar avance» and «Añadir nota» dictates into them. Where the browser cannot dictate, no microphone shows and the box says «Escribe lo que pasó». |
| 20 AI help | The browser transcribes. The AI extracts, classifies, summarises and proposes the next move (feature `DAY_VOICE`). When the AI is off, paused for the month or does not answer, SOLU's own rules read the time, the day, what is missing and the next move, and the window says so in amber. |

Code: `src/lib/voice-rules.ts` (pure rules, Spanish and English: the time said, the day said, what is missing, the next move, what changed, which block; cleaning the AI's answer), `src/lib/day-voice.ts` (`readSaid`: the AI, with the rules as fallback), `src/app/(app)/mi-plan/VoicePanel.tsx` (client: browser dictation, `MicButton`, `VoicePanel`), `mi-plan/actions.ts` (section "Mi día · «Registrar por voz»": `readVoice`, `confirmVoice`; `logProgress` and `closeBlock` record the source `VOICE`), `BlockDialog.tsx`, `mi-dia/DayBoard.tsx`, `WeekBoard.tsx`. `/administracion/ia` lists «Registrar por voz (bloques de trabajo)». Migration `20270218120000_unplanned_work` (additive: `Task.unplanned`). Styles `dy-voice`, `dy-talk`, `dy-mic`, `dy-ai-note`, `dy-said` in `globals.css`. Checks: `npm run test:voice`. Guides: new `dia-voz`; `midia-agenda` step 4, `dia-tiempo-real` (title and a step), `dia-finalizar` step 4 and `semana-bloques` step 5 (ES + EN).

### Defaults taken in Part 3 (NOT confirmed)

| # | Default |
|---|---|
| MV-01 | Section 17 «Grabar audio» is read as «Registrar por voz»: the audio is never kept. SOLU keeps only the text the person confirms (time, result, note, next move). |
| MV-02 | The dictation is the browser's own: Chrome, Edge and Safari can do it; Firefox cannot, and there the person writes (or uses the phone keyboard's microphone). Chrome sends the voice to Google and Edge to Microsoft to turn it into text; SOLU's server never receives it. |
| MV-03 | The AI reads only when the person finishes speaking or taps «Ver lo que SOLU propone»: one call each time, counted under `DAY_VOICE` in the month's cap. |
| MV-04 | From «Tu día», the candidates are the person's open blocks of today and of the earlier days of this week (at most 30). When none is clearly meant, the proposal is «Trabajo no planeado». Without the AI, a Need code said wins; otherwise the block sharing the most long words, never counting words of time or days; a tie proposes none. Work that was not planned always comes with a name: when the AI gives none, SOLU names it from the first thing said. |
| MV-05 | Work that was not planned becomes a block of today, with no hour, marked «No planeado»: its real time counts, but it never adds to «Planeado», to «Programado» of the week nor to the family totals. Its length is the time said (30 min when none was said). |
| MV-06 | With a result chosen, confirming closes the block exactly as «Finalizar» does (the next move goes to the Need, or a follow-up block). Without a result, it is progress: time and note, and the block stays open. What was achieved and what is missing are kept together as the note: "Fabricante directo encontrado · Pendiente: Freight". |
| MV-07 | Time goes on record as «por voz» only when it was said aloud; typed in the same window it is «a mano». |
| MV-08 | For work that was not planned, the AI may tie it only to one of the person's open Needs (at most 40) or customers (at most 80); anything else it proposes is dropped. |
| MV-09 | The windows with work in them (the block window, the voice window, the new block form) no longer close with Esc, only with × or «Cancelar» (the owner's rule for pop-ups). |
| MV-10 | With the AI off, no time is ever estimated: when none was said, «Tiempo real» stays empty. |

### Checked (2026-12-21)

- `npm run test:voice`: 10 rule checks (the time said in words or figures, the day said, the next move, what is missing, what changed, which block, the document's example without the AI, a name for work that was not planned, clamping the AI's answer, the note left). `test:day` (14) still passes.
- Browser, on a production build against the private local copy, with a stand-in for the Claude API and a stand-in microphone: 53 checks. From «Tu día» (21): the button, the window, dictation as it comes, the automatic proposal with the document's example, confirming and closing, the Need's next move, the time «por voz», the AI call counted, writing instead of speaking, progress only. In a block window and the timer strip (9), work that was not planned (8), the microphone next to the notes and a browser that cannot dictate (6), the AI failing (1), the AI off, with the block found by its words (2), English (3), phone width and a name for work that was not planned (3). The Part 1 (55) and Part 2 (75) browser checks still pass on the same build.
- The migration applied on a fresh copy of the local database (Parts 1–3) leaves nothing of these tables pending.
- Found by the browser check and fixed: without the AI, «una hora y media» tied the block «Llamada sin hora» with the block that was meant, so none was proposed. Words of time and days no longer count when matching a block. Also found: «Trabajé» with its accent was not taken off the name SOLU gives to work that was not planned («Trabajé con la propuesta…»); fixed.
- **Not checked:** the real AI on `DAY_VOICE` (there is no key locally; the stand-in answers like the API); a real microphone (dictation was simulated in the browser); Safari and phones; the live site.

### Open

- MV-02 is a privacy point for the owner: the browser's dictation goes through Google (Chrome) or Microsoft (Edge).
- The video MI DÍA 01 «Hoy» will also show «🎙 Registrar por voz» when it is remade at the end.
