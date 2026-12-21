# Reuniones (MI DÍA) — fit, decisions and plan

Source: the owner's request of 2026-12-21: "can we implement this into the CRM as a tool? a section in mi dia thats called meetings, and that allows you to add the invitation link for asistente de notas to join in? - this with the objective of collecting info for the team member and the client", with a consultant's proposal deck (a PDF of 16:9 pages) as the model of how the document for the client should look.

The note-taking assistant already existed outside SOLU, on the owner's computer: it joins a Teams meeting as a visible guest, writes who said what from the live captions, keeps what is shared on screen, and writes a summary, an internal report, a personal feedback and a follow-up email. This wave gives the team a door to it inside SOLU and a place where its results live.

## What was built (wave 1, 2026-12-21)

MI DÍA → **Reuniones** (`/mi-dia/reuniones`), tab after "Calendario de casos".

| Screen | What it does | Address |
|---|---|---|
| Reuniones | Says whether the assistant is on. Form to ask for it (paste the invitation; day and hour in Colombia time, or empty = now; customer, Need, company, language, purpose, who is coming, keep screens, required promise to tell people). Upcoming and in progress; earlier meetings. Gerencia: the block to create the assistant's key. | `/mi-dia/reuniones` |
| One meeting | While open: where it stands (refreshes every 20 s), the name it joins under, the phrase to say, cancel / take the assistant out. When ready: what to check first; **for the customer** (document + follow-up text to copy); **for us only** (pains, commitments, shared screens, internal report, personal feedback, transcript). | `/mi-dia/reuniones/[id]` |
| Correct the customer document | Every field of the document, filled with the assistant's draft. Saving marks it as reviewed. | `/mi-dia/reuniones/[id]/documento` |
| The customer document | 16:9 pages to print or save as PDF, in the look of the model: cover, what we understood (cards with figures), what it costs them today, how we can help, how we work (fixed text per selling company), next steps, closing. `?lang=EN\|ES`. | `/documentos/reunion/[id]` |
| A shared-screen picture | JPEG, only for whoever may open the meeting. | `/mi-dia/reuniones/[id]/pantalla/[n]` |

Code: `src/lib/meeting-rules.ts` (pure rules: reading an invitation, states, who sees what, cleaning everything the assistant sends, the customer-document shape and its leak check, Colombia time), `src/lib/meetings.ts` (database side and the assistant's key), `src/lib/meeting-deck.ts` (the customer document as HTML), `src/app/(app)/mi-dia/reuniones/**`, `src/app/api/reuniones/agente/**`, styles with the prefix `mt-` in `globals.css`. Tables `Meeting`, `MeetingFile` (migration `20270220120000_meetings`) and `MeetingAgent` (one row: the assistant's last call; its own table because it changes twice a minute and `MarketSetting` is audited change by change; migration `20270220121000_meeting_agent`). Tests: `npm run test:meetings` (16 tests, no database).

## How the assistant and SOLU talk

SOLU never joins a meeting. The assistant is a program on a company computer (`agente-reuniones\herramientas`, outside this repo: `crm.js`, `vigilar.js`). It calls SOLU with its own key, `Authorization: Bearer solu_mt_…`; SOLU keeps only the key's sha256 in `MarketSetting` (`meetingAgentKey`), like the worker key. `api/reuniones/agente` is outside the login gate in `middleware.ts` and checks the key itself.

| Call (POST, JSON) | Body | Answer |
|---|---|---|
| `/api/reuniones/agente` | `{ pc }` | `{ reuniones: [{ id, titulo, enlace, empieza, idioma, pantallas, nombre, persona, correoPersona, cliente, invitados, proposito, empresa }], canceladas: [id] }`. Also the heartbeat: the page says "El asistente está encendido" while the last call is under 12 minutes old. Hands out meetings from 2 h ago to 24 h ahead that still have their link. |
| `/api/reuniones/agente/[id]/estado` | `{ estado, nota }` with `CLAIMED`, `LOBBY`, `WRITING`, `WRITING_UP` or `PROBLEM` | `409 { cancelada: true }` once the meeting is closed: the assistant leaves and erases what it wrote down. |
| `/api/reuniones/agente/[id]/pantalla` | `{ n, hora, quien, jpeg }` (base64) | JPEG only, 600 KB and 40 pictures at most, only for a meeting that keeps screens and is being taken. |
| `/api/reuniones/agente/[id]/resultado` | `{ tema, inicio, fin, palabras, resumen_html, informe_html, feedback_html, transcripcion, datos: { verificar, correo, dolores, compromisos, pantallas, cliente } }` | The meeting becomes `DONE`. |

Nothing the assistant sends is trusted: HTML is cut to a short list of tags with no attributes (`cleanHtml`, again when shown), the structured part is cut to known shapes and sizes (`cleanResult`), a link inside a state note is masked.

## Decisions (mine, not yet confirmed by the owner)

- **RN-01 The assistant runs on a computer, not in SOLU.** It joins only while that computer is on and signed in; the page always says whether it is. A meeting nobody picked up two hours after its time reads "No se tomó". A cloud runner could use the same four calls later.
- **RN-02 Everyone but Junta can ask for it.** Each person sees their own meetings; Gerencia and Dirección Comercial see the team's.
- **RN-03 The personal feedback is only for the person who asked** (not even Gerencia). Owner or Gerencia may cancel and correct the customer document.
- **RN-04 The promise to tell people is required.** The assistant joins under a name that says what it is ("Asistente de notas de <person>", 50 letters at most). Cancelling takes it out and erases what it had written down.
- **RN-05 The link is a secret.** It carries the meeting's passcode: stored only until the meeting ends, never shown (only `teams.microsoft.com · …1234`), never audited, erased on end, cancel or problem. Only Teams meeting links are accepted (`teams.microsoft.com`, `teams.live.com`, `teams.cloud.microsoft`), also when wrapped by Outlook.
- **RN-06 SOLU sends nothing.** The customer document is opened, saved as PDF and attached by the person; the follow-up text is copied into their own email. (Sending from SOLU's compose screen is a later wave.)
- **RN-07 The customer document has no prices, costs, margins, dates of ours or supplier names.** The assistant is told so, a person reviews it, and the page refuses a document that contains an internal word (`CLIENT_DOC_MARKERS`) or the name of a supplier in SOLU.
- **RN-08 A meeting with a customer is recorded once in that customer's history** (Activity `MEETING`, source `ASISTENTE`, the summary as its text) when the result arrives.
- **RN-09 The same meeting asked twice takes one assistant**: the second request leads to the first.

## Not built / next

- Sending the follow-up email and the customer document from SOLU (compose screen with the PDF attached).
- Turning a pain or a commitment into a to-do, or a pain into the customer's diary, with one click.
- Erasing a transcript or a meeting on request; a retention period.
- An assistant that does not depend on one computer (cloud runner), and more than one assistant.
- A link from the Need page and from the customer page ("Pedir al asistente para una reunión").
- Meetings in "Hoy" and in the case calendar.
