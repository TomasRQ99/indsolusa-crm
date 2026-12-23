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
| 1. Mi semana | 3–14 | Built 2026-12-21; approved by the owner the same day; published 2026-12-22 |
| 2. Mi día: timeline of the day, quick actions on a block, real time by timer or by hand, result + next move, planned vs actual | 15–18, 20–22 | Built 2026-12-21; approved by the owner the same day; published 2026-12-22 |
| 3. Voice: say what happened and SOLU fills the result | 17 (audio), 18-C, 19, 20 | Built 2026-12-21; approved by the owner the same day; published 2026-12-22 |
| 4. Closings: day (5 p.m.) and week, the optional last question, improvement questions in coach tone | 23–27 | Built 2026-12-22; approved by the owner the same day; published 2026-12-22 |
| 5. Leader, Director Comercial and Gerencia views; what could be automated | 28–31 | Built 2026-12-22; approved by the owner the same day; published 2026-12-22 |
| 6. Value Creation Journey | 32 | Built 2026-12-22; approved by the owner the same day; published 2026-12-22 |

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

Code: `src/lib/week-rules.ts` (pure rules: families, activities, capacity, layout, series, suggestion order, marks), `src/lib/week.ts` (reads; `buildWeek`, `ensureSeries`, `placeInWeek`), `src/app/(app)/mi-plan/page.tsx`, `WeekBoard.tsx` (client: grid, drag, windows) and `actions.ts`, styles `wk-` in `globals.css`. Migration `20270224120000_work_blocks` (additive: nine columns on `Task`, `User.bufferPct`, tables `WorkSeries` and `WorkSuggestionMark`). `src/lib/plan.ts` (the old proposal of blocks) is gone. Checks: `npm run test:week`. Guides `miplan` (rewritten), `semana-bloques`, `semana-sugerencias`, `semana-capacidad`, `semana-top5`, `semana-repetir` (ES + EN).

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

Code: `src/lib/day-rules.ts` (pure rules: results, time parsing, timer, planned vs actual, picking the matters), `src/lib/day.ts` (`dayView`, `mattersOf`), `src/app/(app)/mi-dia/DayBoard.tsx` (client: Tu día), `src/app/(app)/mi-plan/BlockDialog.tsx` (the block window, shared), `mi-plan/actions.ts` (section "Mi día": `startTimer`, `stopTimer`, `logProgress`, `removeEntry`, `closeBlock`, `reopenBlock`), `mi-dia/actions.ts` (`matterSchedule`, `matterSnooze`, `matterDismiss`, `matterDelegate`), `mi-dia/page.tsx`; `src/lib/midia.ts` now gives each situation its family and no longer reads the calendar; `src/lib/week.ts` adds real time, result, the log and the running timer to each block. Migration `20270224121000_work_time` (additive: `Task.timerAt`, `Task.result`, `Task.resultAt`; table `WorkEntry`, one line per thing that happened on a block: time, note, result, move). Styles `mat-` and `dy-` in `globals.css`. Checks: `npm run test:day`. Guides `midia-today` and `midia-agenda` (rewritten), `dia-tiempo-real` and `dia-finalizar` (new), `semana-bloques` step 5, and «Tu agenda» → «Tu día» in `proy-linea-fechas`, `proy-notas`, `colores` (ES + EN).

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
| 20 AI help | The browser transcribes. The AI extracts, classifies, summarises and proposes the next move (feature `DAY_VOICE`). When the AI is off or does not answer, SOLU's own rules read the time, the day, what is missing and the next move, and the window says so in amber. |

Code: `src/lib/voice-rules.ts` (pure rules, Spanish and English: the time said, the day said, what is missing, the next move, what changed, which block; cleaning the AI's answer), `src/lib/day-voice.ts` (`readSaid`: the AI, with the rules as fallback), `src/app/(app)/mi-plan/VoicePanel.tsx` (client: browser dictation, `MicButton`, `VoicePanel`), `mi-plan/actions.ts` (section "Mi día · «Registrar por voz»": `readVoice`, `confirmVoice`; `logProgress` and `closeBlock` record the source `VOICE`), `BlockDialog.tsx`, `mi-dia/DayBoard.tsx`, `WeekBoard.tsx`. `/administracion/ia` lists «Registrar por voz (bloques de trabajo)». Migration `20270224122000_unplanned_work` (additive: `Task.unplanned`). Styles `dy-voice`, `dy-talk`, `dy-mic`, `dy-ai-note`, `dy-said` in `globals.css`. Checks: `npm run test:voice`. Guides: new `dia-voz`; `midia-agenda` step 4, `dia-tiempo-real` (title and a step), `dia-finalizar` step 4 and `semana-bloques` step 5 (ES + EN).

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

## Part 4 — Cierres (2026-12-22)

MI DÍA → Hoy → **Mi cierre de hoy**, and MI DÍA → Mi semana → **Cierre de la semana** (`/mi-plan/cierre`).

| Section | What is on screen |
|---|---|
| 23 Cierre del día | «MI CIERRE DE HOY» puts itself together; nobody types it. From the company's daily closing hour (Comercial → Foco, «Hora del cierre diario de gestión», 17:00 today), on a working day, it opens right under the greeting and the bell says «Tu cierre de hoy está listo: míralo y cierra el día». Before that hour it waits folded under «Tu día» («Se arma a las 17:00 · puedes verlo ahora»). Four figures: «Planeado» (blocks), «Ejecutado» (and how many «no fue necesario»), «Reprogramado», «Tiempo utilizado» (real, against the minutes planned). Four summaries, one per family: «Futuro construido» (new Needs with their code, useful contacts, visits made, future projects), «Negocios movidos» (proposals sent, presentations, deals won with sale and Eságara, decisions that were «no», customer purchase orders), «Compromisos cumplidos» (orders sent to and confirmed by suppliers, dispatches, deliveries), «Dinero movido» (invoices, collected, payment dates agreed); each says the blocks closed in that family and their real time, or «Nada registrado hoy». «Pendientes importantes»: today's open blocks with «Pasar a mañana» and «Finalizar» (the same window as «Tu día»), and what puts a result at risk today with no block. «Mañana · <día>»: 3 to 5 moves, with «Ya está en tu agenda» or «Agendar mañana». |
| 24 Pregunta final opcional | «¿Hay algo importante que SOLU todavía no sepa?» with «🎙 Hablar», «Escribir» and «No, cerrar día». What is said or written can also become a to-do of the next working day. Once closed: «Día cerrado a las HH:MM», the note, «Cambiar lo que anotaste» and «Reabrir el día». |
| 25 Cierre semanal | «Cierre de la semana» (link in Mi semana next to the week buttons, and from the day's closing on the last working day): «Tu tiempo: planeado y real, por familia» (a light bar for planned and a solid bar for real, in each family's colour, the figures beside them, a table view), «Lo que produjo la semana» (Necesidades generadas, Propuestas enviadas, Presentaciones, Decisiones del cliente, Negocios ganados, Eságara ganada, Entregas, Facturación, Recaudo), each against the person's own average, «Lo que anotaste al cerrar cada día» and «Cerrar la semana» with the same question. |
| 26 Improvement Engine | «Oportunidades de mejora»: at most three, recognition first. The three examples of the document are rules: little time building the future with fewer new Needs than usual; one channel bringing more Needs than the others; an activity taking longer per block than its average. Also: a family taking clearly more time than planned, unplanned work above the reserve, many reschedules, and a result clearly above the average. Each one links to «Ver tu camino de los últimos 90 días» (Mejora). |
| 27 Preguntas en lugar de órdenes | Every opportunity is a fact of the person's own record followed by a question («¿Valdría la pena proteger dos bloques…?»). Where an answer can be acted on, one button: «Proteger 2 bloques de 1 hora», «Revisar mi reserva en Mi perfil», «Planear la próxima semana». A unit check makes sure no order or blame word is used. |

Code: `src/lib/close-rules.ts` (pure rules: the day's tally, tomorrow's moves, the week's opportunities, averages), `src/lib/my-close.ts` (`happenings` for a period, `dayClose`, `weekClose`, `closeReadyFor` for the bell), `src/app/(app)/mi-dia/DayClose.tsx` and `CloseAsk.tsx`, `src/app/(app)/mi-plan/cierre/page.tsx` and `WeekCloseActions.tsx`, `mi-plan/actions.ts` (section "Mi cierre": `closeDay`, `reopenDay`, `closeWeek`, `protectBlocks`; `scheduleSuggestion` takes a preferred day), `mi-dia/page.tsx` (starts the closing's reads together with its own: `startDayClose`), `DayBoard.tsx` (opens «Finalizar» when the closing asks), `mi-plan/page.tsx` (link), `src/lib/attention.ts` (the bell). Migration `20270224123000_work_close` (additive: table `WorkClose`). Styles `cz-*` and `cw-*` in `globals.css`. Checks: `npm run test:close`. Guides: new `dia-cierre` and `semana-cierre`; `miplan` step 4 (ES + EN).

### Defaults taken in Part 4 (NOT confirmed)

| # | Default |
|---|---|
| MC-01 | The closing hour is the company's existing «Hora del cierre diario de gestión» (Comercial → Foco, 17:00), not a new setting, and it is the same for everyone. |
| MC-02 | «Automatically» means the closing is ready by itself at that hour on Hoy and one line in the bell. No email, no pop-up and nothing sent to anyone. On a weekend, holiday or approved absence with no blocks, there is no closing. |
| MC-03 | «Planeado» = blocks on the day that were not unplanned work, plus the blocks moved away from the day. «Ejecutado» = closed with any result except «No fue necesario» (shown apart). «Reprogramado» = blocks moved to another day. Unplanned work counts in «Tiempo utilizado», never in «Planeado». |
| MC-04 | Each summary is one family: Futuro construido = Construir futuro, Negocios movidos = Convertir futuro, Compromisos cumplidos = Cumplir, Dinero movido = Convertir en caja. Recursos y administración shows as one line when it has time. |
| MC-05 | The facts are dated as typed: a date typed as a day (a delivery, an invoice, a payment received) belongs to that day; an instant (a proposal sent, a Need created) to the Bogotá day it happened. Money is shown in USD, like the rest of the commercial closings. |
| MC-06 | Tomorrow = the next working day (Friday → Monday, holidays skipped). The moves: first what puts a result at risk and is due by then, then the blocks already planned for that day, then the rest due by then, then what has no date but needs a move; five at most. If none builds the future and one is waiting, it takes the last place that is not a risk. «Agendar mañana» puts it in tomorrow's first free gap (another day of that week if tomorrow is full). |
| MC-07 | «Pasar a mañana» moves the block to the next working day with no hour, and keeps the fact that it was rescheduled. |
| MC-08 | The last question is optional. The note is kept with the closing; it becomes a to-do of the next working day only when the person ticks the box. Closing again changes the note; «Reabrir el día» removes the closing (a to-do already made stays). The figures of the moment of closing are kept with it. |
| MC-09 | The week's averages are the person's own: the weeks before, at most 8, and never more than the weeks the person has in SOLU. With no earlier week there is no average and the screen says so. Nobody is compared with anyone else; the leaders' views are Part 5. |
| MC-10 | Thresholds of the opportunities: future time under 15 % of the real time (with at least 4 h told); Needs at or under 75 % of the average; a channel with at least 5 contacts and 1.5 times the rate of the next one, counting a Need of the same customer within 14 days after the contact, over the last 90 days; an activity 30 % slower per block with at least 2 blocks this week and 4 before; a family 30 % and 1 h over its plan; unplanned work above the reserve; 4 or more reschedules; a result 30 % above the average. Three at most, recognition first. |
| MC-11 | «Proteger 2 bloques de 1 hora» puts two one-hour blocks of the family (and the channel's activity, when the opportunity is about a channel) on two different days of the next week, in their first free gaps, never using the reserve for urgencies; with Outlook connected the events follow. Once they exist (and are still open), the same opportunity says «Ya protegido para la próxima semana» with «Ver en Mi semana» and never makes a second pair. |
| MC-12 | No AI in Part 4: the closings are figures and rules, so they work with the AI off and cost nothing. |

### Checked (2026-12-22)

- `npm run test:close`: 12 rule checks (the day's tally, unplanned work and «No fue necesario» apart, tomorrow's 3 to 5 moves with risk first and one move that builds the future, the weeks back for the average, the seven opportunities and their order, three at most, recognition first, every opportunity a fact and a question with no order or blame word). `test:day` (14), `test:voice` (10), `test:week` (13) and `test:panorama` (14) still pass.
- Browser, on a production build against the private local copy, with the AI off, on Tuesday 22 Dec 2026 (07:30–08:45 Bogotá): 72 checks. Folded before the closing hour, with all its figures, the four summaries, the pending blocks and tomorrow (20); ready at the closing hour, on top, with the bell (4); «Pasar a mañana», «Finalizar» and «Agendar mañana» (7); the last question written, kept as a to-do, «Reabrir el día», «No, cerrar día» (10); said aloud with a stand-in microphone (4); the week closing with its chart, results, opportunities and average (13); «Proteger 2 bloques», closing the week, and after a reload «Ya protegido» with no second pair (9); English (2); phone width (3). The company's closing hour was moved to 06:00 in the test copy to see the closing «ready» in the morning.
- The earlier parts on the same build: «Mi día» 75 checks, «Voz» 53 (51 with a stand-in for the Claude API, 2 with the AI off), «Mi semana» 55 (on the build just before the last change, which touched only Hoy and `my-close.ts`). These three tests had Monday 21 Dec written in; they now work out the day themselves (today, the next working day, how many blocks of the repeating series exist, the day of the project meeting). On a Tuesday the AI-off sentence «la propuesta del motor» gives one word each to «ZZ propuesta bomba» and «ZZ motor hoy»: by the rule of Part 3 a tie picks no block, and the test expects that on days when both blocks are today.
- The migrations applied on a fresh copy of the local database (Parts 1–4) leave nothing of these tables pending.
- Found by the checks and fixed: after a reload «Proteger 2 bloques» offered itself again and could make a second pair (the blocks are now marked, MC-11); money read «US$» on the week and «USD» on the day (now USD everywhere); two opportunities had awkward wording; Hoy waited for the closing's reads after its own: they now start together (`startDayClose`), and Hoy went from 0.4–1.3 s to about 0.3 s on the server in the test copy.
- **Not checked:** the real 17:00 hour on a working day; Outlook following the protected blocks; a real microphone for the last question; Safari and real phones (only phone width in Edge); several people at once; the live site.

### Open

- The video MI DÍA 01 «Hoy» will also show «Mi cierre de hoy» (folded under «Tu día» before 17:00) when it is remade at the end; MI DÍA 02 will show the «Cierre de la semana» link.
- Seen while checking Part 3 again (not changed, the rule was approved): with the AI off, one shared word is enough to tie a sentence to a block. With «ZZ motor hoy» already closed, «la propuesta del motor» went to «ZZ propuesta bomba». The person sees the block in the form and can change it; worth a look if it happens with real blocks (for example, also counting the words of the block's Need).
- `/comercial/cierres` (the older «Resumen del día, semana y mes») still counts days from midnight to midnight UTC (7 p.m. to 7 p.m. in Bogotá). Part 4 does not use it; worth aligning when Part 5 brings the leaders' views.

## Part 5 — Líder, Dirección y Gerencia (2026-12-22)

MI DÍA → Mi semana → **Semana de mi equipo** (`/mi-plan/equipo`), and GERENCIA → Revisión → **Uso del tiempo** (`/gerencia/tiempo`).

| Section | What is on screen |
|---|---|
| 28 Líder de equipo | «Semana de mi equipo» (a link in Mi semana's week bar, shown only to whoever has someone to see): the team's strip (Personas · Capacidad disponible · Programado · Reserva para urgencias · Libre, with how many people are over capacity), «¿A qué va la semana del equipo?» (the team's planned hours by family), the table «Cada persona: capacidad, carga y a qué va su semana» with the owner's columns **Persona · Futuro · Conversión · Cumplimiento · Caja · Administración · Capacidad y carga** (hours, share of the planned week, a thin bar; capacity as «programado de disponible» with «libre», «usa … de la reserva» or «… por encima de la capacidad» in amber) and a team row. «Lo que conviene mirar»: a fact and a question for each thing the document asks to detect — a saturated person («¿Hay algo de la semana de … que se pueda mover, delegar o acortar?»), little time building the future («¿Le ayudaría proteger tiempo para construir futuro?»), too much operational load («¿Hay algo que otra persona, o SOLU, podría hacer por …?»), big deals with no protected time (with a link to each Need, «¿Cuáles merecen tiempo protegido?») — plus a week with no blocks yet («¿Conviene planearla juntos?») and one recognition for whoever gives the most of the week to the future. No block, meeting, real time or timer of anyone. |
| 29 Director Comercial | «Uso del tiempo» → «Función comercial · semana», with no names: Capacidad comercial · Programado · Tiempo en futuro · Carga operativa · Tiempo real registrado; planned and real by family (chart and table); «Lo que produjo la semana» (needs, proposals, presentations, decisions, deals won, Eságara, deliveries, invoicing, collected) against the function's average of the previous 8 weeks; «Top 5 por Eságara» and «Month Movers» with the time each has planned in the week («sin tiempo planeado en la semana» in amber); «Cartera y bloqueos» (open and overdue receivables, money held up with the three biggest delays, the blocks closed as «Bloqueado» or «Necesita decisión» with their Needs and a question); and the three activities SOLU could automate most this month. |
| 30 Gerencia | «Uso del tiempo» → «Organización · mes» (the view Gerencia opens): five figures answer where the time went — «Tiempo en futuro», «… en convertir», «… en cumplimiento», «… en caja», «… en administración»; «¿Dónde está usando su tiempo la organización?» (planned and real by family); «Por función» (each role's real time split by family); «Dónde se pierde tiempo» (unplanned work, blocks «No fue necesario», reschedules, blocks held up by others, each with a question). A note says how many people recorded real time, so the picture is read for what it is. |
| 31 Inteligencia de automatización | «Lo que SOLU podría automatizar»: the document's sentence for each paperwork, confirmation, reconciliation or follow-up activity that took 1 hour or more in the month — «"Remisión" tomó 20 h este mes, entre 1 persona (2 bloques).» — and «¿Qué parte de esto podría hacer SOLU?». «Ver todas las actividades del mes» lists every activity with its hours, people, blocks and whether it is paperwork; the time in blocks with no activity is told apart, since it cannot be attributed. |

Code: `src/lib/team-week-rules.ts` (pure rules: team totals, the leader's notes, automation candidates and sentences, the organisation's shares, where time is lost), `src/lib/team-week.ts` (reads: `teamScope`, each person's week read like Mi semana reads it, `teamWeek`, `functionWeek`, `orgMonth`), `src/lib/my-close.ts` (`happenings` takes several people), `src/app/(app)/mi-plan/equipo/page.tsx`, `src/app/(app)/gerencia/tiempo/page.tsx`, `mi-plan/page.tsx` (link), `src/lib/nav.ts` (tab «Uso del tiempo» in GERENCIA → Revisión). No migration. Styles `tw-*` in `globals.css`. Checks: `npm run test:team`. Guides: new `semana-equipo` and `ger-tiempo`; `miplan` step 4 (ES + EN).

### Defaults taken in Part 5 (NOT confirmed)

| # | Default |
|---|---|
| MT-01 | Who sees «Semana de mi equipo»: a leader sees the people they accompany (formal leader in the role agreements, or leader of a team); the Director Comercial also every active person with a commercial role (Director Comercial, Negociador Comercial, Negociador Operativo); Gerencia every person who works in SOLU (every role but Junta). Nobody sees themselves. |
| MT-02 | What a leader sees of each person is how the week is **planned**: hours by family and their share, capacity, scheduled, reserve, free or over, and how many days of approved absence. Never a block, a title, a meeting, real time, a timer, a note or a result. Outlook meetings and project meetings take capacity without being shown. |
| MT-03 | The columns use the owner's words (Futuro, Conversión, Cumplimiento, Caja) and add Administración, the fifth family. People in alphabetical order, never a ranking. |
| MT-04 | Thresholds: a person's shares are read from 4 h planned; little future = under 15 % of the planned week; recognised = 30 % or more (only the highest one, once); operational load = Cumplir + Recursos y administración at 50 % or more; over capacity = scheduled above available (using part of the reserve is not flagged). |
| MT-05 | «Negocios grandes» = the person's Top 5 by Eságara (only Needs with Eságara above 0), as in «Mis Top 5». «Sin tiempo protegido» = no block tied to that Need in the week. A week with no blocks yet is one note, with its big deals in it. |
| MT-06 | Order of the notes: one recognition, then over capacity (most over first), big deals with no time (most Eságara first), little future, operational load, weeks with no blocks. |
| MT-07 | «Uso del tiempo» sits in GERENCIA → Revisión for Gerencia and the Director Comercial. The Director sees only «Función comercial · semana»; Gerencia opens «Organización · mes» and can switch. «Por función» shows a role with one person as that person's time: acceptable for Gerencia (which already sees «Personas y capacidad»), and the reason the Director does not get that view. |
| MT-08 | «Función comercial» = the active people with the roles Director Comercial, Negociador Comercial and Negociador Operativo. Its average = what the function produced in the 8 weeks before, divided by 8. |
| MT-09 | Top 5 and Month Movers are today's (as in «Negocios de alto valor») with the time planned on them in the week shown. «Cartera» = open balances of invoices of customer Needs (internal ones out), overdue by due date, today; «Dinero detenido» = open money delays («Demoras del dinero»); the blocks held up are those closed in the week as «Bloqueado» or «Necesita decisión». |
| MT-10 | The organisation's month uses real time where there is some, and what was planned when there is none (the screen says which). In the first 7 days of a month the previous month opens, as in Insights. |
| MT-11 | «Dónde se pierde tiempo» counts unplanned work, blocks closed «No fue necesario» (their planned minutes), reschedules, and blocks closed waiting for a third party, needing a decision or blocked. None of it names anyone. |
| MT-12 | Automation candidates are a fixed list of 30 activities of paperwork, confirmations, reconciliations and follow-up: liquidación, envío de propuesta, revisión de OC; pedido, confirmación y seguimiento al proveedor, coordinación de compra, importación, logística, transportadora, TCC, DHL, despacho, remisión, factura de la entrega, MIGO, número de entrada, remisiones pendientes; facturación, radicación, confirmación de factura, seguimiento de pago, recaudo, notas crédito, conciliaciones; anticipos, saldos, diferencias, documentación, revisión administrativa. Relationship, decision, negotiation, visit, planning and learning work is never a candidate. Named from 1 h in the month: three in the function's view, up to ten in the organisation's. No AI. |
| MT-13 | Nothing is sent: no email, no bell line and no pop-up for leaders in Part 5. |

### Checked (2026-12-22)

- `npm run test:team`: 15 rule checks (over capacity, little future, operational load, big deals with no time in its three wordings, an empty week as one note with its deals, recognition first and only once, the order of the notes, every note a fact and a question with no order or blame word, the team totals, activities by real time with people and blocks, the automation sentences with the document's 96 h / 41 h, the candidates being real activities and never relationship or decision work, real vs planned shares, where time is lost). `test:close` (12), `test:day` (14), `test:voice` (10), `test:week` (13) and `test:panorama` (14) still pass.
- Browser, on a production build against the private local copy, with the AI off, on Tuesday 22 Dec 2026 (afternoon, Bogotá), with a test person «ZZ Operativa» (Negociador Operativo) in a team led by «ZZ Negociadora»: 53 checks. The leader (Spanish) sees only her, with the link from Mi semana, the strip, the row, the three notes in order, no block title on the page, no red, the next week's «¿Conviene planearla juntos?», and «Uso del tiempo» closed to her (14); the Director (English) sees the commercial function in alphabetical order and never themselves, a neutral team row, recognition first, deal links, no block titles, the function's week with no view tabs and no names, automation «Delivery note» 20 h first, the two held-up blocks with their Needs, results with the average and no arrow in the week in course (20); Gerencia (Spanish) opens the organisation's month with coverage, the five shares (9 / 0 / 77 / 13 / 0 %), the roles table, the four places where time is lost, five automation sentences, the activities table, November with no real time, the switch to the function and back, and everyone in «Semana de mi equipo» (15); phone width for both pages (4).
- The earlier parts on the same build: «Mi semana» 55, «Mi día» 75, «Cierres» 72 (with the folded part before 17:00), «Voz» with the AI off 2. The stand-in AI part of «Voz» was not run again (Part 5 does not touch voice).
- No migration in Part 5 (no change to the database schema).
- Found by the checks and fixed: the person's name in the table came out in capitals (the global table-header style); deals with no Eságara counted as «big»; an empty week gave two notes for the same person; the team row said «27 h 45 por encima» when the team as a whole was at half its capacity; a 2-pixel sliver showed in an empty load bar; on a Tuesday every result of the function read «↓ por debajo del promedio» (now the week in course shows the average with no arrow); «Programado» turned amber for the whole function when one person was over.
- **Not checked:** Outlook meetings taking capacity for several people (no one has Outlook connected in the local copy; a failure is told by name to the leader); real teams with real blocks; a person on a whole week of absence; the live site.

### Open

- Leaders have no way yet to open a conversation from a note; «Conversaciones» (EQUIPO) is where it is done today.
- «Personas y capacidad» (Gerencia) and «Equipo» (Informes) still show their own load signals; worth deciding whether they link to «Semana de mi equipo».
- The automation list (MT-12) is my reading of which activities are paperwork; the owner may add or remove.
- `/comercial/cierres` still counts days from midnight to midnight UTC (noted in Part 4); Part 5 does not use it.
- Videos: MI DÍA 02 (Mi semana) shows the week bar, which now has «Semana de mi equipo» for leaders; the GERENCIA → Revisión tab row has one more tab, «Uso del tiempo».

## Part 6 — Camino de valor (2026-12-22)

COMERCIAL → **Necesidades** (`/deals`) now has two views: **«Camino de valor»** (the first one) and **«Etapas de venta»** (the board as it was, with the list to move a card to another stage). The document asks: "No presentar un funnel de ventas tradicional como única vista. Diseñar: VALUE CREATION JOURNEY".

| The owner's journey | What is on screen |
|---|---|
| Four stages | «CAMINO DE CREACIÓN DE VALOR»: four cards in a row, numbered, in the colour of their family in Mi semana — 1 Crear futuro · 2 Convertir · 3 Cumplir · 4 Convertir en caja. |
| Sixteen steps | Each card is a table of its steps (Paso · Cuántas · Valor), with a thin bar comparing each step's value with the largest one and a hover text saying what the step means. «Explorar» counts open explorations and future projects (link: Mercados y empresas); «Contactar» counts customers with a useful contact in 30 days and no open Need (link: Último contacto por cliente); the other 14 count the open Needs standing at that step, and how many wait for a step of ours. |
| Each stage on its own | The foot of each card: «Necesidades en esta etapa», their value, and the Eságara of those that have a cost. No total of the whole journey (as in Gerencia → «Lo que viene»). |
| Time and value | «Tu semana: …» under each stage: the hours the viewer planned this week in that family (link: Mi semana). Mi semana links back with «Mi camino de valor». |
| The end | «Caja: el resultado del camino»: confirmed and waiting for payment (USD, how many Needs, overdue invoices in amber) and collected in the last 30 days; link to «Por entregar, facturar y cobrar». |
| Notes | «LO QUE CONVIENE MIRAR»: at most three, each a fact and a question (coach tone, §27). |
| The Needs | Four columns, one per stage; each card says its step, value, Eságara %, next movement or wait, «Último paso registrado hace N días», the owner, and opens the Need on that step's tab. Crear futuro also lists the customers contacted with no Need (five, then «y N más»). A step's name opens only its Needs (`?paso=`), with what the step means and its question; «Ver todo el camino» goes back. |

Code: `src/lib/value-journey-rules.ts` (pure: stages, steps, `needStep`, `askOf`, `journeySums`, `journeyNotes`), `src/lib/value-journey.ts` (reads: `loadValueJourney`), `src/app/(app)/deals/ValueJourney.tsx` (the view), `src/app/(app)/deals/page.tsx` (the two views), the link in `src/app/(app)/mi-plan/page.tsx`, `vj-*` styles in `globals.css`, `scripts/journey-value.test.mts` (`npm run test:journey`). Guides: new `camino-valor`; `journeys-board` (why and step 6) and `miplan` (step 4) updated, Spanish and English; button names added to `guide-labels-en.json`; «Camino de valor» and «Semana de mi equipo» added to the English path words of `guide.ts`.

### Defaults taken in Part 6 (NOT confirmed)

| # | Default |
|---|---|
| MJ-01 | The journey is a second view of «Necesidades», and the one it opens on. «Etapas de venta» stays exactly as it was. «Todos» / «Los míos» work on both views. No new tab, no new screen. |
| MJ-02 | Where a Need stands = the first of its 14 steps not done, read from what SOLU already keeps; a step that a later fact proves happened is skipped, as the Need page's own path shows it «Sin registrar». Done means: Necesidad = the result the customer wants is written · Localizar = piece located, or a source, cost or purchase on record · Liquidar = a supplier cost on the Need or on one of its quotes · Cotizar = a quote with a price · Presentar = a quote presented (or the quote sent) · Decidir = a quote accepted or a customer PO on record · OC = the customer's PO accepted · Comprar = every supplier purchase confirmed, or goods committed from stock · Transportar = every purchase received (or from stock) · Despachar = all arrived and a dispatch out, or delivered · Entregar = the customer has every quantity (one delivery when the Need has no items) · MIGO = delivered and every delivery has the goods-receipt number, or the customer does not ask for one (the customer's billing setting) · Facturar = invoiced in full · Confirmar = every invoice accepted or approved for payment by the customer, or paid. |
| MJ-03 | **«Confirmar» = the customer confirms the invoice** (received and accepted: «confirmación de factura», family D). After it the Need waits for the payment: that is shown at the end, «Caja: el resultado del camino», not as a 17th step; a Need with nothing left to collect leaves the journey. |
| MJ-04 | «Explorar» = explorations not closed + open future projects. «Contactar» = customers with a useful contact (one that produced something; an attempt with no answer does not count) in the last **30 days** and no open Need with anyone. With «Los míos», only the viewer's. |
| MJ-05 | Value = the Need's sale value in USD, as on the board. Eságara only for Needs that have a supplier cost. Each stage adds up on its own; never one total of the journey. |
| MJ-06 | The colour of a card is the board's. After the PO, a Need with nothing noted takes the colour of whose step it is: blue when it is ours (OC, Comprar, Despachar, Facturar), grey when it waits for someone else (Transportar, Entregar, MIGO, Confirmar). A wait or a next move written on the Need always wins. |
| MJ-07 | «Último paso registrado hace N días» counts from the latest dated fact of the Need (created, located, quote created / presented / decided, customer PO, purchases, dispatch, delivery, goods receipt, invoice and its steps). |
| MJ-08 | Notes, at most three, in this order: the step with the most value that waits for a step of ours (with the step's own question); a stage (not Crear futuro) with Needs waiting for us and no hours of its family in the viewer's week — or one note when the week has no blocks at all; customers contacted with no Need; no exploration, future project or useful contact in 30 days. The 16 step questions are mine. |
| MJ-09 | «Tu semana» is always the viewer's own week (also on «Todos»), never another person's: the blocks of the current week by family, the repeating blocks made as Mi semana makes them. |
| MJ-10 | Lost, closed and internal Needs are not on the journey. Nothing is sent and nothing new is stored: no email, no bell line, no schema change. |

### Checked (2026-12-22)

- `npm run test:journey`: 12 rule checks (the owner's four stages and sixteen steps in order and words, where a Need stands step by step, skipped steps, the end of the journey, sums by step and by stage with no total, whose step it is, the notes in their order and wording, never more than three, coach tone, the week line and the day count). All other suites pass: team 15, close 12, day 14, voice 10, week 13, panorama 14. `guide-en-check`: 211 guides.
- Browser, on a production build against the private local copy, with the AI off, on Tuesday 22 Dec 2026 (afternoon, Bogotá), with a seed mode `journey` that puts test Needs at the steps the panorama seed leaves empty: 58 checks. «Los míos» (negotiator, Spanish) 33: the two views, the four stages and sixteen steps, every test Need at its step, values, bars, hover texts, stage sums and Eságara, no total, every stage table inside its card, «Tu semana» by family, the cash line (amber, never red), the two notes with their links, the four columns, step chips and tabs, the colours after the PO, the day count, the paid and the waiting Need out, Mi semana's link. A step (8), «Etapas de venta» as it was (4), «Todos» for Gerencia (4), English for the Director (6), phone (3).
- The earlier parts on the same build: «Mi semana» 55, «Mi día» 75, «Cierres» 72 (with the folded part before 17:00), «Voz» with the AI off 2, «Semana de mi equipo» and «Uso del tiempo» 53.
- No migration in Part 6 (no change to the database schema).
- Found by the checks and fixed: «Último paso registrado» counted from midnight, so yesterday's dispatch read «hoy» (it now counts 24 hours from this moment); the stage tables ran past their cards because table headers never wrap (the step names now wrap); «Eságara de las 1 con costo» (now «de la Necesidad»).
- **Not checked:** the live site; real Needs with several deliveries, invoices and partial payments; a customer that asks for the goods-receipt number on real data; the journey with hundreds of Needs (the page reads every open Need once).

### Open

- MJ-03: is «Confirmar» the customer confirming the invoice (my reading) or the payment arriving?
- The Need page keeps its own path of 12 steps (Necesidad, Localizar, Fuente, Cotización, OC del cliente, Compra, Pago al proveedor, Envío, Entrega, Factura, Cobro, Resultado). Making it the owner's 16 would change a screen shown in several videos: left for the owner to decide.
- Gerencia → «Lo que viene» keeps its 8 stages by certainty; they could be grouped under the four stages later.
- «Hoy» and «Mi panorama» do not show the journey; only Mi semana links to it.
- Videos: COMERCIAL 01 «Nueva Necesidad» ends on the Needs board (scene «tablero»), which now opens on «Camino de valor»; the Mi semana video (MI DÍA) shows the week bar, which now has «Mi camino de valor». The other COMERCIAL videos only pass through the list to open a Need.

## Publishing (2026-12-22)

The owner said "publicar" for the six parts. `origin/main` had 15 newer commits (order closing and its five parts, meetings, SAGRILAFT, documents from accounting, mailboxes, no AI cap, photo fill). They were merged into this branch, keeping both sides.

| What | How |
|---|---|
| Six files in conflict | package.json, globals.css, attention.ts, guide.ts, guide-data-en.json, guide-labels-en.json: both sides kept (the two guide JSON files merged key by key; main's corrected labels such as «Equipo» → "Team" kept). |
| Migrations | Ours were dated before main's, which already ran on the live database. Renamed to run after them: `20270224120000_work_blocks`, `20270224121000_work_time`, `20270224122000_unplanned_work`, `20270224123000_work_close`. Content unchanged; none touches a table main changed. |
| Cancelled supplier orders | Main lets a released supplier order be cancelled and kept for the record. «Camino de valor» now reads only the supplier orders that are not cancelled, so a cancelled one never counts as bought or arrived. «Mi cierre» keeps telling what was sent or confirmed that day. |
| No AI cap | Main removed the monthly AI limit. «Registrar por voz» no longer has a «la IA está en pausa por el límite del mes» message; when the AI is off or does not answer, SOLU's own rules read what was said, as before. |
| «Mi cierre de hoy» message | Found by the browser checks after the merge: the card moves (on top while it waits, under «Tu día» once closed) and React builds it again, so «Día cerrado… Buen trabajo hoy.», «Reabrir el día» and «No, cerrar día» could lose their message. The message now lives outside the card (`DayClose.tsx`) and the card in its new place shows it. Nothing the owner approved changes. |
| Not ours | `npm run test:mailbox` (main's) fails one check on a computer whose `.env` has mail settings: the database client loads `.env` again when it starts, so «without Microsoft set up» sees the company mailbox. It does not touch these parts. |

## Lunes de prospección — Entrega 1 (2026-12-22)

The owner's document `Prompt-CRM-Lunes-de-Prospeccion.md` (2026-12-22): every Monday each person gives some time — as much as they decide — to prospect and plan the week. Four deliveries, one at a time, each shown and approved before the next: **1** the commitment, the guided session and the objectives of the week (this one) · **2** the review inside «Cierre de la semana» · **3** the leader's and Gerencia's view, with a weekly email that stays off · **4** a half-page proposal about reading each person's Outlook. Tone: support, never control — facts and questions; no orders, no blame, no rankings. Nothing is a second agenda, a second list of to-dos or a second weekly close: the commitment is a repeating block of Mi semana, the session is that week's block with the timer Mi día already has, the lines use Mi semana's own exits (schedule, postpone, dismiss).

The plan for this delivery, with six proposals (D1–D6), was shown to the owner, who answered «OK, empieza la entrega 1».

| The owner's ask | What is on screen |
|---|---|
| The door | MI DÍA → **Mi semana** → «Lunes de prospección» in the week bar (`/mi-plan/prospeccion`). Also from «Hoy» (a card) and from the block itself (its window in Mi semana and its row in «Tu día»: «Abrir la sesión»). |
| The commitment is the person's | «Tu compromiso»: «Aún no has definido tu compromiso. SOLU te sugiere 1 h cada lunes desde las 08:00 … nada queda activo hasta que lo guardes». Two boxes (how long, from what hour) and «Guardar mi compromiso». Then it reads «Cada lunes, 1 h desde las 08:00.» with «Cambiar» and «Pausar»; paused, «Reanudar» and «Reanudar con otro tiempo». SOLU never turns it on by itself and sets no minimum of its own. |
| Weekly block | Mi semana shows the block «Lunes de prospección» (family «Construir futuro») every Monday at the chosen hour, and «Bloques que se repiten» lists it with «Cambiar o pausar», which opens its own page. |
| Holiday or absence | When Monday is a holiday or the person has an approved absence, the block goes to their next working day of that same week, and the page says why. A week with no working day has no session. |
| A change keeps history | A change is valid from this week; the weeks before keep the commitment they had. The line under the buttons says so. |
| Guided session | The box under the commitment says where the session stands: on its day «Tu sesión es hoy a las 08:00: 1 h»; after its day «Tu sesión de esta semana era el lunes… La semana sigue: puedes hacerla ahora»; running «Sesión en marcha» with the clock; afterwards «Llevas 25 min de 1 h en la sesión de esta semana»; done «Sesión de esta semana hecha: 45 min de tiempo real, de 1 h comprometidos». Buttons: «▶ Empezar la sesión» / «Empezar ahora» / «Continuar la sesión», «■ Detener», «Finalizar la sesión» (with the real time, optional), «Abrir de nuevo», «Moverla en Mi semana». The timer is Mi día's: the page can be left and the session resumed. |
| Four short lists | «Qué mirar en tu sesión»: **Prospectos por explorar**, **Clientes sin contactar**, **Proveedores sin compras recientes**, **Correos pendientes**. Five lines first («Ver las N más»), the most important first, each with its reason («Revelado hace 20 días, aún sin explorar», «Sin contacto registrado hace 60 días», «Última compra hace 120 días · 2 órdenes en tus Necesidades», what the customer answered and when). An empty list says so in plain words. |
| The personal mailbox | Under «Correos pendientes»: «Son las respuestas a correos enviados desde SOLU que aún no tienen una respuesta tuya desde SOLU. SOLU todavía no sabe qué correos marcaste o dejaste sin responder en tu buzón personal: esos míralos en Correos del buzón». |
| From each line | «Abrir» (the record), «Agendar» (a block in the week), «Convertir en objetivo», «Posponer» (until a day), and «Descartar» (prospects, suppliers) or «No requiere acción» (customers). Prospects also «Pasar a…» (another person who prospects). Emails: «Ya la atendí» and «No requiere respuesta». What was postponed, dismissed or attended waits under «Pospuestas, descartadas y atendidas (N)» with «Traer de vuelta». |
| Objectives of the week | «Objetivos de la semana»: «SOLU sugiere» up to five, each with the fact it comes from, and «Añadir»; «+ Objetivo propio» (type, target in number, own words, optional related customer, supplier or Need). Each objective: its type, «Llevas 2 de 3 · 1 registrado en SOLU · 1 marcado a mano», a bar in two inks (solid = on record, hatched = by hand), the sentence that says how SOLU counts it, «+1 a mano», «−1», «Cambiar», «Quitar», and «Meta alcanzada» when it gets there. |
| Never invented | Progress comes only from what is on record (calls, emails, prospects decided, purchase orders, Needs, quotes presented). What SOLU cannot count is marked by the person and always shown apart as «marcado a mano». |
| Hoy | A person with no commitment reads one quiet invitation on their first working day of the week («Definir mi compromiso» · «Ahora no»). With a commitment: a card on the day of the session, afterwards while the week goes on and it has not been held, and while it runs. Nothing once it is done or paused. |
| Who sees it | On the page: «Es tu compromiso contigo. Tu líder y Gerencia solo podrán ver cuánto tiempo te comprometiste, tus objetivos de la semana y su resultado; nunca tu agenda, tus otros bloques ni lo que anotas en tus cierres.» (the view itself is delivery 3). |
| Other weeks | «‹ Semana anterior» shows an earlier week as it was (commitment, session, objectives), with nothing to change; a week that has not started sends back to the current one. |

Code: `src/lib/monday-rules.ts` (pure: the day of the session, which commitment is in force in a week, the state of the session, the four lists, how each type of objective counts, what SOLU suggests, the words), `src/lib/monday.ts` (reads: `mondayView`, `mondayCard`, `sessionLine`, `goalFacts`), `src/app/(app)/mi-plan/prospeccion/` (`page.tsx`, `MondayBoard.tsx`), `src/app/(app)/mi-dia/MondayHoy.tsx`, the new actions at the end of `src/app/(app)/mi-plan/actions.ts` (`saveCommitment`, `pauseCommitment`, `resumeCommitment`, `startSession`, `snoozeInvite`, `addGoal`, `lineGoal`, `editGoal`, `bumpGoal`, `removeGoal`, `dismissProspect`, `passProspect`, `attendReply`), `src/lib/week.ts` (the session's block is made once a week on its day; `quietTotal`), small changes in `WeekBoard.tsx`, `BlockDialog.tsx`, `DayBoard.tsx`, `mi-dia/page.tsx`, `mi-plan/page.tsx`, `mercado/prospectos` (who explores a prospect, who decided it and when), `lp-*` styles in `globals.css`, `scripts/monday.test.mts` (`npm run test:monday`). Migration `20270225120000_monday_prospecting` (only adds: `WorkSeries.kind`, `Prospect.ownerId / ownerName / decidedAt / decidedById`, table `WorkGoal`). Guides, Spanish and English: new `lunes-compromiso`, `lunes-sesion`, `lunes-objetivos`; one sentence added to `miplan`, `semana-repetir`, `semana-bloques`, `midia-today`, `prospectos`.

### Proposals the owner accepted (2026-12-22, «OK, empieza la entrega 1»)

| # | Accepted |
|---|---|
| D1 | A prospect is a person's when they revealed it in «Explorar prospectos» or it was handed to them. «Pasar a…» hands it to someone whose profile opens that screen; «Descartar» is Mercado's own «Descartar». "Explored" = passed to Mercado or dismissed. |
| D2 | Suppliers: those with at least one purchase order (not cancelled) on a Need the person owns, and no purchase order from anyone for 90 days. |
| D3 | Emails: replies to emails sent from SOLU, on a Need the person owns (or, with no Need, a customer they own). A reply is attended when a later email left SOLU to that address or about that record. |
| D4 | When the day of the session passed and it was not held, it stays available for the rest of the week; SOLU makes its block the day it is started. |
| D5 | One invitation on «Hoy» for whoever has no commitment, with «Ahora no». |
| D6 | The three new lists live only inside the session; the suggestions column of Mi semana stays as it was. |

### Defaults taken in delivery 1 (NOT confirmed)

| # | Default |
|---|---|
| LP-01 | SOLU suggests 60 minutes from 08:00. The shortest block is Mi semana's own (15 minutes, in steps of 15); SOLU adds no minimum of its own. One commitment per person. |
| LP-02 | A change closes the commitment in force and opens a new one from this week's Monday; nothing is rewritten, so each earlier week keeps the time it had. This week's block follows the change only while it is untouched (open, no real time, no timer running); once started, this week stays as it was and the change is valid from the next. Blocks of later weeks that were already made are made again with the new hour. |
| LP-03 | «Pausar» takes the untouched blocks out and keeps everything else; «Reanudar» opens a new commitment from this week. A paused commitment gets no invitation and no card on «Hoy». |
| LP-04 | The session's block belongs to its week: it can be moved inside the week, not to another week («La sesión de esta semana se queda en esta semana: la próxima ya tiene la suya»), and it cannot be delegated. Taken out of a week by hand, the session can still be held. |
| LP-05 | The next working day = the first day Monday to Friday of that week that is not a Colombian holiday nor an approved absence of the person. The day is the company's (Bogotá), never UTC. |
| LP-06 | The session counts as held when its block has real time or was finished (not when it was closed as «no hizo falta»). Deliveries 2 and 3 read it. |
| LP-07 | Lists: five lines first. Prospects — the ones with a verified email first, then the ones waiting longest. Customers — Mi semana's own rule and order (45 days; strategic first, then with business, then to activate), which offers six at a time; when more than six are quiet the list says the true total. Suppliers — the longest without a purchase first. Emails — the oldest reply first; three days or more waiting reads «Por cuidar». |
| LP-08 | Emails: replies of the last 30 days, not bounced. «Ya la atendí» is the person's word: it takes the line out and counts on a mail objective as «marcado a mano». «No requiere respuesta» takes it out and counts nothing. |
| LP-09 | A dismissed or postponed line stays out until its day or until «Traer de vuelta»; «Posponer» offers next Monday. A line that was scheduled leaves the list while its block is open. |
| LP-10 | Objectives: twelve a week at most; SOLU suggests five at most, in this order: replies (target up to 5), quiet customers (up to 3), prospects (up to 5), suppliers (up to 2), Needs and proposals (the person's own weekly average of up to eight earlier weeks, rounded up). Nothing is suggested from nothing, a target never asks for more than the list has, and a type that already has an objective is not suggested again. |
| LP-11 | How each type counts, from this week's records only: **Contactar clientes inactivos** — customers of the person that had gone 45 days and now have a call, meeting or email recorded by them · **Explorar prospectos** — their prospects passed to Mercado or dismissed · **Retomar proveedores** — quiet suppliers with a new purchase order on their Needs · **Responder correos** — replies answered from SOLU, plus «Ya la atendí» shown as by hand · **Generar Needs** — Needs of theirs created with the result the customer wants · **Enviar propuestas** — quotes presented on their Needs · **Otro** — by hand only. An objective tied to a customer, supplier, Need or prospect counts only that record; when SOLU has no fact for that pair, it says so and the person marks it. |
| LP-12 | A line turned into an objective is an objective about that one record, target 1; it cannot be converted twice. |
| LP-13 | Only the current week's objectives can be added, changed, marked or removed. «Quitar» asks first. |
| LP-14 | The invitation shows only on the person's first working day of the week; «Ahora no» keeps it out for 28 days. |
| LP-15 | The sentence about who sees what (above) is a promise delivery 3 has to keep. |
| LP-16 | Nothing is emailed and nothing new is written to Outlook by this delivery; the block reaches the person's Outlook only the way every block of Mi semana already does when they connected it. Everything works with the AI off: there is no AI in it. |

### Checked (2026-12-22)

- `npm run test:monday`: 30 rule checks (the day of the session with holidays and absences, which commitment is in force in each week and after a change or a pause, the states of the session, what counts as held, the four lists and their keys, when a customer or a supplier counts as quiet, when a reply counts as answered, how each type of objective counts — tied to a record or not —, what is on record against what is by hand, the suggestions and their caps, coach tone of every sentence). All other rule suites pass: week 13, day 14, voice 10, close 12, panorama 14, team 15, journey 12, meetings 28, DHL 30, countries 9, quotes 13, docs 16, closing 22, status 27, cancel 16. `npm run typecheck` clean. `guide-en-check`: 228 guides.
- With injected dates against the private local copy (`crm_lunes`): 14 checks — no commitment, the invitation only on the first working day (also when Monday 11 Jan 2027 is a holiday), «Ahora no», a plain Monday block made once, the holiday Monday, an absence on Monday and Tuesday, a whole week away, the session after its day, a past week, a week before the commitment, a block taken out by hand, a pause, another person's line.
- Browser, on a production build against the private local copy, with the AI off and no real email or Outlook event, on Tuesday 22 Dec 2026 (evening, Bogotá): **122 checks in eight parts, run twice (the second time on the final build, all passing)**. A person with no commitment whose profile does not prospect, and the invitation on «Hoy» with «Ahora no» (16) · the four lists of the negotiator, what SOLU suggests, saving the commitment, the block next week, on a holiday Monday and on an absence, «Bloques que se repiten», «Hoy» (24) · start, leave and come back, stop, a change in the middle of the week after starting, last week untouched, a week not started, finish with the real time, open again, the block's own window, moving it to another week refused (21) · every exit of a line: objective, schedule, postpone and bring back, no action needed, dismiss, hand to another person, already attended, no answer needed (14) · objectives: add the suggested, own ones, by hand and back, change, the facts on record moving them alone (a call, a Need, an email, a purchase order, a prospect dismissed), remove, the bar in two inks (22) · the commercial director in English with her own lists only, her own commitment, the session today because Monday was an absence, pause and resume, and the buttons' own requests sent by hand with another person's objective — refused, nothing changed (14) · Gerencia with their own page only, and who explores a prospect in Mercado (4) · phone width 390 px: nothing sticks out, the lists stack, the forms fit, buttons large enough (7).
- The on-screen guide on the build: «¿Cómo hago…?» offers the new guides and «Guíame» starts them with their buttons ringed. The neighbouring screens (Hoy, Mi semana, Cierre de la semana, Semana de mi equipo, Mi panorama, Explorar prospectos, Necesidades) open with no page error as negotiator and as director.
- Migration `20270225120000_monday_prospecting` applied to the private copy only. It only adds; its date is after the latest migration of every worktree (`20270224123000_work_close`).
- Found by the checks and fixed: «Ahora no» refreshed the page, so the card left before its one kind line could be read (it no longer refreshes) · the suggestion said «6 clientes tuyos…» when seven were quiet, because Mi semana offers six at a time (the suggestions now speak of «Tu lista tiene…», and the list states the true total) · a list emptied by the person's own decisions said «Ningún proveedor… lleva 90 días» (it now says «Nada por decidir aquí por ahora: lo que había ya lo agendaste, lo pospusiste o lo marcaste») · «Ver las 1 más» (now «Ver 1 más») · a request with a malformed id made the server fail instead of answering (every new action now answers «ya no está…» and changes nothing).
- Seen once and not explained: in the first round, one page load of the English part reported a display mismatch between server and browser (React 418). It did not happen again in the second full round, nor when each page of that part was opened on purpose in every state. Nothing on the new screens reads the clock while drawing.
- `npm run test:mailbox` fails one check on this computer, as it did before this work (see «Publishing»: the computer's `.env` has mail settings).
- **Not checked:** the live site; a person with Outlook connected (the block reaching a real calendar); real prospects (without the Apollo key the list is empty); real replies to real emails; a real Monday at the hour of the session (the suite ran on a Tuesday: «today» was checked through an absence on Monday and through injected dates; «Empezar ahora» before its day only in the rule checks); the earlier browser suites of Mi semana, Mi día and Cierres were not run again on this build (they belong to another worktree's private database) — only what this delivery touches in them; lists with hundreds of lines.

### Differences between the document and the code (the code rules)

- The document speaks of emails "set aside". SOLU has no such mark: `OutboundMail` keeps who the email was about, not who sent it, and keeps no "attended". The list uses the replies SOLU records (`repliedAt`) and reads the owner from the Need or the customer (D3).
- SOLU already reads each person's own mailbox live («Correo» → «Mi buzón»), without storing anything; what it cannot tell is which emails are flagged or unanswered. That is delivery 4's subject, and the list says so on screen.
- Only the profiles that open «Explorar prospectos» (Gerencia, Director Comercial, Negociador Comercial, Marketing) have prospects; for the others the list says it does not apply. Without the Apollo key nobody can reveal prospects, so the list is empty on the live site today.
- Mi semana offers at most six customers with no contact, and a customer the person dismissed keeps its place among the six: the seventh does not come up until one of the six is contacted. The session keeps that rule (it reuses the same suggestions) and states the true total.
- A repeating block of Mi semana is never made for a day that already passed, nor on a holiday. The session follows the first (D4) and moves on the second.

### Open

- Deliveries 2, 3 and 4.
- LP-01 … LP-16.
- Should the list of customers with no contact bring up the next one when one of the six is dismissed or postponed (today it does not, here or in Mi semana)?
- Guía de campo and Update Log: after «publicar» (the on-screen guides are already in `guide-data.json`; `guide-sync` must not run before the Guía de campo has the three new guides).
- Videos (both remade on 2026-12-22): MI DÍA 04 «Mi semana» shows the week bar, which now has one more link, «Lunes de prospección»; MI DÍA 01 «Hoy» shows «Hoy», where a card can now appear (the invitation on the first working day of the week, or the session of a person with a commitment). Nothing they teach changed. The owner decides: remake or leave as they are; and whether «Lunes de prospección» gets its own video.

## Lunes de prospección — Entrega 2 (2026-12-23)

The owner answered «OK, empieza la entrega 2» (2026-12-23). The ask, from `Prompt-CRM-Lunes-de-Prospeccion.md`: the review goes inside the existing «Cierre de la semana», not on another screen; it shows committed time and real time, and each objective with its target and progress; each objective ends as met, partly met or not met — SOLU proposes the state and the person confirms, and may add what happened, with no obligation; what was not met can go on to the next Monday, keeping that it comes from the week before; and when the week is closed, the figures of that moment stay kept.

| The owner's ask | What is on screen |
|---|---|
| Inside the existing closing | MI DÍA → Mi semana → **Cierre de la semana** (`/mi-plan/cierre`) has one more section, «TU LUNES DE PROSPECCIÓN: COMPROMISO Y OBJETIVOS», after «Lo que produjo la semana» and before «Oportunidades de mejora». Its header counts the objectives («4 objetivos: 1 cumplido · 1 parcial · 1 no cumplido · 1 por confirmar») and has the door «Abrir Lunes de prospección» to that week's session. No new screen, no new tab. |
| Committed and real time | Two boxes, «Tiempo comprometido» and «Tiempo real de la sesión», and one plain sentence: «Te comprometiste a 1 h y tu sesión tuvo 45 min de tiempo real.» Every other case is said as a fact: «…La sesión aún no tiene tiempo real; la semana sigue.», «…La sesión de esa semana no tiene tiempo real anotado.», «…Cerraste la sesión sin anotar tiempo real.», «…Quitaste el bloque de esta semana…», «Aún no has definido tu compromiso.», «Tu compromiso está en pausa.», «Esa semana no tenías un compromiso en marcha.», «Esa semana no tuvo un día hábil para ti, así que no hubo sesión.» |
| Each objective with its target and progress | The same rows as the session: its words, its type, the bar in two inks and «Avance: 1 de 3 · 1 registrado en SOLU · 1 marcado a mano». An objective about one customer, supplier or Need says «Sobre: …». |
| SOLU proposes, the person confirms | Under each objective: «SOLU propone: Parcial. Tú lo confirmas o eliges otro.», three choices — «Cumplido», «Parcial», «No cumplido» — with the proposed one already pressed, and «Confirmar cómo quedó». Afterwards the objective reads «Parcial · confirmado por ti»; when the person chose another state than the proposed one, a small line keeps the fact: «Con lo registrado, SOLU proponía: Parcial.» «Cambiar» opens it again. |
| What happened, with no obligation | «¿Qué pasó? (opcional, solo para ti)», up to 500 letters. It shows under the objective. Esc does not lose what is being written. |
| On to the next Monday | «Pasar al lunes siguiente» on what is partly met or not met, with «Lo que faltó irá a la semana del 28 de dic.» Then: «Lo que faltó pasa a tus objetivos de la semana del 28 de dic.» and «Deshacer». In its new week the objective carries «Viene de la semana del 21 de dic», on the session page and in that week's closing. |
| The figures of the closing stay | «Cerrar la semana» keeps, at that moment, the committed and real time of the session and what each objective had (counted and by hand). The section then says «Cifras guardadas al cerrar la semana (miércoles, 23 de dic, 07:31).» If the record moves later: «Desde entonces el registro cambió.» with «Guardar las cifras de ahora» (one click: the week is closed again with the same note). |
| Who sees it | At the foot of the section: «Tu líder y Gerencia solo podrán ver el tiempo comprometido y real de tu sesión, tus objetivos y cómo quedaron. Lo que escribes en «¿Qué pasó?» y lo que anotas al cerrar es solo para ti.» (the view itself is delivery 3). |
| No commitment, no objectives | «Aún no has definido tu compromiso.» · «Esta semana aún no tiene objetivos.» with «Definir mi compromiso y mis objetivos»; a week gone says «Esa semana no tuvo objetivos.» and offers nothing to define there. |
| While the week goes on | «La semana sigue. SOLU propone cómo quedó cada objetivo desde el jueves, 24 de dic, tu último día hábil de la semana; un objetivo que ya llegó a su meta se propone como cumplido desde ya.» |

Code: `src/lib/monday-rules.ts` (pure, new: `lastWorkDay`, `weekEnding`, `proposeResult`, `canCarry`, `carryWeek`, `carriedGoal`, `frozenProgress`, `reviewTally`, `tallyText`, `reviewTime`, `reviewProgressText`, `RESULT`, `WHO_SEES_REVIEW`), `src/lib/monday.ts` (`mondayReview`, `freezeMonday`; `mondayView` shows the kept figures of a week gone and where a carried objective comes from), `src/app/(app)/mi-plan/cierre/MondayReview.tsx` (the section) and `page.tsx`, the actions at the end of `src/app/(app)/mi-plan/actions.ts` (`confirmGoal`, `carryGoal`, `uncarryGoal`; `closeWeek` now keeps the figures), `prospeccion/MondayBoard.tsx` (the marks «Viene de la semana del…» and «… · confirmado por ti»), `globals.css` (`lp-rv*`), `scripts/monday.test.mts` (10 new checks), `src/lib/guide.ts` (nine English words for the guide search). Migration `20270226120000_monday_review` adds seven columns to `WorkGoal` (`result`, `resultNote`, `resultAt`, `closedRecorded`, `closedManual`, `closedCounted`, `closedAt`); the time of the session is kept inside `WorkClose.figures` under `monday`. On-screen guides (ES and EN): the new `lunes-revision` («Lunes de prospección: revisa cómo quedaron tus objetivos»), one sentence added to `semana-cierre` and one to `lunes-objetivos`; six new button names in `guide-labels-en.json`, added by hand.

### Defaults taken in delivery 2 (NOT confirmed)

| # | Default |
|---|---|
| LP-17 | **When SOLU proposes.** An objective that reached its target is proposed as «Cumplido» at any moment. The rest only when the week is ending: from the person's last working day of that week (Monday to Friday, not a Colombian holiday, not an approved absence) or later; in a week with no working day, from its Friday. Then: something done → «Parcial»; nothing done where SOLU can count → «No cumplido»; nothing done where SOLU has no fact (an objective in the person's own words, or tied to a record this type cannot count) → SOLU proposes nothing and says «tú dices cómo quedó». |
| LP-18 | **The person's word is what stays.** They may confirm a state different from the proposed one (also «Cumplido» with less than the target, or «Parcial» with the target reached); SOLU keeps the proposal visible beside it and changes nothing. A confirmation can be changed any time with «Cambiar», also after the week is closed, and for any week up to the current one (never one that has not started). |
| LP-19 | **Nothing is confirmed for the person.** Closing the week confirms nothing by itself: an objective nobody confirmed stays «por confirmar», and the header counts it so. |
| LP-20 | **«¿Qué pasó?» is only for the person** (500 letters at most). The leader and Gerencia will see the state, never these words — the same promise as the closing note. |
| LP-21 | **What goes on is what was left**: the new target is the old one minus what was done, never less than 1 («Enviar 3 propuestas» with 1 done → «Enviar 2 propuestas»). The words follow the new number when they were SOLU's own; the person's own words stay as written. It keeps the type, the record it is about and the line it came from. |
| LP-22 | **Where it goes**: to the week after the one reviewed, and never to a week already gone — an objective of two weeks ago goes to the week in course. Only what is partly met or not met (confirmed, or proposed by SOLU and not yet confirmed) can go on, once. The limit of twelve objectives a week also holds for the week that receives it. |
| LP-23 | **«Deshacer»** takes the objective back out of its new week while nobody worked on it there (no progress by hand, no state, not passed on again). After that it stays, and is removed from «Lunes de prospección» like any other. |
| LP-24 | **What a closing keeps**: on each objective, what was counted from records, what was by hand, and whether SOLU could count it; on the closing, the committed and real time of the session, whether it was held and where it stood. They are worked out by the server at that moment, never taken from the page. Closing again (or «Guardar las cifras de ahora») keeps the new moment. A week closed before this delivery has no kept figures and reads what is on record today. |
| LP-25 | **A closed week shows its kept figures**, in its closing and — once the week is gone — on its session page. SOLU's proposal is worked out from them. The week in course keeps showing what is on record now on its session page. |
| LP-26 | **Colours**: «Cumplido» green, «Parcial» blue, «No cumplido» grey — never red, never a warning. |
| LP-27 | The button is «Confirmar cómo quedó», not a bare «Confirmar» (see the differences below). |
| LP-28 | The guide search learned nine English words (monday, prospecting, commitment, objective, objectives, week, closing, review, my) so a person working in English finds these guides by typing; before, only the English tab names and a short list of words were read. It can only add results to an English search. |

### Checked (2026-12-23)

- `npm run test:monday`: 40 rule checks, 10 of them new (the person's last working day with holidays and absences, from when SOLU proposes, what it proposes in each case and when it proposes nothing, what can go on, to which week, with which target and words, the figures kept read back as progress, the count of the header, the sentence about the time in every case, coach tone of every new sentence). All other rule suites pass: week 13, day 14, voice 10, close 12, panorama 14, team 15, journey 12, meetings 28, DHL 30, countries 9, quotes 13, docs 16, closing 22, status 27, cancel 16. `npm run typecheck` and `next build` pass. `guide-en-check`: 229 guides, English matches Spanish.
- With injected dates against the private local copy (`crm_lunes`): 11 checks — a Wednesday (only what reached its target is proposed), the Friday, a week reviewed one and three weeks later, an absence on Thursday and Friday, a week whose Friday is a holiday (1 Jan 2027), a whole week away, the figures kept at a closing and what happens when the record moves or an objective arrives afterwards, a week closed before these figures existed, a session held, a commitment changed mid-week and then paused, a week with nothing at all.
- Browser, on a production build against the private local copy, with the AI off and no real email or Outlook event, on Wednesday 23 Dec 2026: **95 checks in six parts, all passing on the final build** — this week as negotiator (46): the place of the section, the two times, nothing proposed mid-week, «Cumplido» proposed the moment a Need is created, the last working day reached through an approved absence, «No cumplido» and «Parcial» proposed, confirming against the proposal with a note, Esc, «Cambiar», «Cancelar», passing on and what is stored, «Deshacer» and when it is refused, requests sent by hand (passing twice, a week not started, a met objective, a state that does not exist, 501 letters, an objective with no state), closing the week and what is stored, the record moving after the closing, «Guardar las cifras de ahora» · a week gone (21): proposals from that week's record, passing to the week in course, the limit of twelve, two weeks ago, a week before the commitment, closing a week gone, its session page, a week not started · a person with no commitment and no objectives, and another person's objectives asked for by hand — refused, nothing changed (5) · Gerencia, their own page only (3) · the director in English (12) · a 390 px phone (8).
- Delivery 1's browser parts were run again on the same build: 115 checks, all passing (the few that only hold on a Tuesday were skipped: it was Wednesday).
- The on-screen guide on the build: «¿Cómo hago…?» offers the new guide for «revisar mis objetivos» and, in English, for "review my objectives"; «Guíame» starts it and rings «Cumplido», «Parcial», «No cumplido», «Confirmar cómo quedó», «Pasar al lunes siguiente» and «Deshacer» on the closing page, in both languages. «cerrar la semana» still offers the closing's own guide first.
- Hoy, Mi semana, Cierre de la semana (this week and last), Lunes de prospección (this week and last), Mi panorama, Necesidades, Semana de mi equipo and Cierres open with no page error as negotiator and as director — except the one load noted below.
- Migration `20270226120000_monday_review` applied to the private copy only. It only adds; its date is after the latest migration of every worktree (`20270224123000_work_close`; delivery 1's is `20270225120000`). Nothing else in SOLU reads `WorkClose.figures`, so the new `monday` entry changes no other screen.
- Found by the checks and fixed: a closed week had no plain way to keep new figures (the first wording said «cierra la semana de nuevo», which a closed week only allows by writing a note) → «Guardar las cifras de ahora» · the new guide's first title put it above the closing's own guide for «cerrar la semana» → renamed · in English the guide search found nothing for "review my objectives" → nine words added (LP-28) · the bar of an objective was read aloud as «Llevas…» in the review → «Avance…» · an objective whose origin was later removed showed no mark → «Viene de una semana anterior».
- A mistake of the test data, not of SOLU: the supplier chosen for "nothing happened" had received an email from SOLU that week, and SOLU counted it, correctly.
- Seen again and not explained: one page load of «Cierre de la semana» as the director (English) reported a display mismatch between server and browser (React 418). The same was seen once in delivery 1. It did not happen in the next 75 loads of the same pages, in the same order. Ruled out: the server and the browser write every date on these screens identically (24 formats compared), the review reads no clock while drawing, and the server's text and the screen's text are the same piece by piece. React repairs it by drawing the page again in the browser, so nothing is seen on screen. Cause not found.
- `npm run test:mailbox` fails one check on this computer, as before this work (see «Publishing»).
- **Not checked:** the live site; a person with Outlook connected; a real last working day of a week (reached through an approved absence and through injected dates); real objectives of real people; the leader's and Gerencia's view (delivery 3); a week with more than seven objectives on a phone; the earlier browser suites of Mi semana, Mi día and Cierres (they belong to another worktree's private database) — of «Cierre de la semana» only that the page opens, closes a week and keeps its own figures beside the new ones.

### Differences between the document and the code (the code rules)

- The document says «al cerrar la semana, las cifras de ese momento quedan guardadas». The closing already had a place for figures (`WorkClose.figures`) that nothing read; the session's time goes there, and each objective keeps its own, so the row and its figures never part.
- A closed week has no «Reabrir» (the day has one). The only way to close a week again was to write a note. «Guardar las cifras de ahora» closes it again with the note it had, so nobody has to write something just to refresh the figures.
- A week that has not started has no session page (delivery 1: it sends back to the week in course). So an objective passed to next Monday is seen there from that Monday on; until then the closing itself says where it went and offers «Deshacer».
- LP-13 (delivery 1) stands: only the current week's objectives can be added, changed, marked or removed. Confirming how an objective ended and passing it on are the review's own, and reach the weeks gone.
- The published English names of the on-screen guide carry `"confirmar": "re-confirm"`, older than this work. A bare «Confirmar» would not be ringed by the guide in English, so the button has its own name; that older entry was left as it is.
- SOLU counts what is on record. A supplier that got an email from SOLU on one of the person's Needs that week counts as picked up again, even when nobody thought of it as "the objective" — the review shows the count and the person has the last word.

### Open

- Deliveries 3 and 4.
- LP-17 … LP-28, and LP-01 … LP-16 of delivery 1.
- Should the leader see «¿Qué pasó?» (today: never)?
- Should what goes on to the next Monday ask for what was left (today) or for the whole target again?
- Should passing on wait for the person's confirmation (today SOLU's proposal is enough)?
- Delivery 3 reads what this delivery keeps: the state the person confirmed (or «por confirmar»), the kept figures of a closed week, and «no cerró la semana» as a plain fact.
- Guía de campo and Update Log: after «publicar» (four guides are waiting now: `lunes-compromiso`, `lunes-sesion`, `lunes-objetivos`, `lunes-revision`; `guide-sync` must not run before the Guía de campo has them).
- Videos: no training video shows the page «Cierre de la semana» (MI DÍA 04 only names its link in the week bar), so this delivery changes nothing a video shows. The questions of delivery 1 about MI DÍA 01 and 04 stay open.
