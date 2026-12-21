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
| 1. Mi semana | 3–14 | Built 2026-12-21 (this file) |
| 2. Mi día: timeline of the day, quick actions on a block, real time by timer or by hand, result + next move, planned vs actual | 15–18, 20–22 | Not started |
| 3. Voice: say what happened and SOLU fills the result | 19 | Not started; needs the AI key |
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
