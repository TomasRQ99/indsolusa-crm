# Módulo 11 — Operaciones v1.2: fit with the code, conflicts, decisions and build plan

Source: `Downloads/11_Operaciones_CLAUDE_CODE_OFICIAL_v1.2.md` (cut 2026-11-09). Sprint 0 analysis written 2026-11-10.
Precedence: Constitución Transversal → this module's document → integration contracts → higher version wins.
Section references: the v1.2 update at the end of the document reuses numbers 44–47; they are cited here as "v1.2 §44–47".

## 1. What already exists (reuse, don't rebuild)

| Spec area | In SOLU today | Gap |
|---|---|---|
| Handoff Comercial → Operaciones (§2.1) | Accepted PO (`PoAcceptance` snapshot with the full commitment), scope lines, supply basis, protected economics, `DispatchInstruction`, credit review, payment behaviour, logistics passport and import experience all exist on the Journey | No single "Operational Handoff" view assembled at acceptance |
| Purchase Requirement (§5) | `/compras`: requirement derived from the Journey, one-click Supplier PO from the supply basis | No PR object, purpose typology, allocations to several Deals, MOQ / unallocated quantity, readiness reading |
| Purchase authority (§7–11) | None for purchases. Payments: Director / Finanzas ≤ USD 25k, Gerencia unlimited, written in code | Versioned, configurable matrix by entity / purpose / role / person / amount; delegation; anti-fragmentation; authorization context; downside view |
| Profitability gate, savings (§12–13) | Supplier evidence (facts only), offers, RFQ comparison | Opportunities before buying, negotiation window, Savings Ledger |
| Supplier PO (§14) | `SupplierPO` with versions, "Liberar" command, history, lines, incoterm, terms | Separate facts authorized / sent / acknowledged / confirmed; diff on new version needs authorization rule |
| Supplier confirmation (§15–16) | `confirmedAt` only | Confirmation record compared with the PO (price, qty, scope, date, payment, incoterm, documents, warranty, packaging, new condition), functional scope included / excluded / optional / required |
| Payment obligation, authorization, execution (§17–21) | `PaymentRequirement` (milestones), `SupplierPayment` (request → independent bank verification → approve → execute), duplicate check, bank-change hard stop, `PaymentExecution` SENT / UNCERTAIN / CONFIRMED / FAILED | Maker–checker by policy and amount, payment method comparison at authorization, fees and effective FX on execution, sent / debited / supplier received / order released as separate facts |
| Supplier tracking (§22–24) | PO dates (ready, shipped, ETA), carrier ETA with source | Structured commitments (reported vs committed vs occurred), adaptive milestones by kind (stock, manufactured, service, repair), waiting-with-control thresholds |
| Logistics readiness, freight (§25–28) | `LogisticsObservation` passport with sources (never overwritten), supply option logistics | Freight Requirement, option comparison ("cost to fulfill") |
| Shipment, ETA architecture (§29–30) | `Shipment` with lines, events, decisions, customs hold, disputed receipt, five truths, protected / at risk | Consolidation of several POs / Deals and partial shipment balance; full date set; promise health with four states and its reason |
| Freight audit, claims (§31) | None | Carrier rating rules, four-way match, variances, tolerances, claims with real recovery |
| Customs (§32–33) | Customs hold on shipment, `ImportExperience` | Import readiness by applicability, Customs Case, expected vs actual time and cost |
| Goods receipt, inventory (§34) | Receipt confirmation on shipment creates the remisión | Identity / condition / completeness checks, receiving exceptions, quarantine, physical / allocated / available stock. **SOLU has no inventory at all** |
| Evidence, product experience (§35–36) | Product 360, `ProductFact`, part aliases, visit attachments | Guided photo capture at receipt and before dispatch feeding passport and experience |
| Showcase / SEO (§37) | None | Publication candidates, eligibility, public pages, public Need intake |
| Delivery, remission, POD (§38–39, v1.2 §44) | `Delivery` + lines + serials, POD flag, reception code, `DispatchInstruction` (C6), "sin despachar", "entregado sin facturar" | Dispatch order and state model, Delivery Profile by company + site, resources, attempts, evidence, customer entry reference (MIGO) as its own waiting state |
| Invoice readiness (§40) | Billing Readiness checklist, DIAN recording, accounting bridge | Billing Basis on the Deal (order, delivery, acceptance, milestone, advance + balance, recurring) |
| Collection, bank reconciliation (§41–42) | Promises, expected pay date, aging, `CustomerPayment` applied to invoices, reconcile with residual note | Bank Transaction import and matching (suggested / confirmed / partial / unmatched), one-to-many, withholdings, internal transfers, cards |
| Final economics (§43–44) | Protected snapshot; "final" box on accepted quotes (executed supplier payments + expected freight) | Deal cost ledger, shared-cost allocation rule, protected / current / final, variance bridge, close states |
| Customer result (§45) | Result & Closure (states, evidence, recovery, continuity signal) | Warranty / claim case |
| Home, future, exceptions (§46–50) | Per-area lists; attention bell; coverage scan | Operations Home with the six blocks, Operations Future, Commercial Impact Gate, one Operational Exception object |
| Carrier gateway, DHL (§53) | Manual tracking entry | Gateway + adapters, carrier accounts, DHL MyDHL API |
| Security, audit (§54) | Roles, audit trail, bank verification, no self-approval in Eságara / travel / credit | Separation of system admin vs policy authority |
| Coverage (v1.2 §46) | `CoverageAssignment` + emergency scan (Comercial C8b) | Add pickups, supplier payments, customs events, dispatches and claims to the scan |

Rough reading: about a third of the module exists in some form; purchasing control, freight audit, inventory, bank matching, final economics and the carrier gateway are new.

## 2. Contradictions and conflicts (reported, not normalized)

1. **Currency.** The document's examples run in COP (sale COP 180M, credit in COP). SOLU keeps everything in USD before IVA (C-21). Authority limits, exposure and credit need one stated base currency. **Decision O-02.**
2. **"Margin" vs Eságara.** The document says margin / Protected Margin; SOLU's canonical word is Eságara, shown in $ and %. Screens will say Eságara.
3. **Who owns bank reconciliation and collection.** §41–42 put them in Operaciones; the module flow says Administración administers resources, the pages already live under Administración, and Module 14 has not arrived. **Decision O-06.**
4. **Hard-coded authority.** Payment limits (USD 25k) are written in code and Gerencia has every power; §7 requires a configurable, versioned matrix and that a technical administrator can't raise their own limit. **Decisions O-02, O-03.**
5. **Inventory.** The document assumes stock (physical / allocated / available, quarantine). SOLU has none, and it is not known whether the company holds stock or only passes goods through. **Decision O-01.**
6. **Internal, asset and project purchases.** Today every Supplier PO needs a Journey. Budgets and cost centres belong to Module 14. **Decision O-05.**
7. **DHL integration needs things only the company can get:** an active DHL Express account with MyDHL API access and credentials (kept in Render's environment, never in chat or code). The adapter must be written from DHL's official documentation, not from memory, and cannot be verified without those credentials. **Decision O-07.**
8. **File storage.** Receipt and dispatch photos, labels, PODs and integration evidence are stored as bytes in the database, on Neon's free plan (about 0.5 GB). This module will outgrow it. **Decision O-08.**
9. **Public surfaces.** The Showcase / SEO pages with a public Need form (§37) and "Track your solution" (§53.7) are pages for people without a login: a different kind of product surface (privacy, spam, what is exposed). **Decisions O-12, O-13.**
10. **AI and WhatsApp.** Extraction, guided capture and the official WhatsApp channel are assumed; SOLU's AI is off and WhatsApp is manual. V1 is rule-based with the AI step pluggable, as in the other modules.
11. **Events.** §52 asks for domain events with ids, causation and idempotency keys. SOLU has an audit trail and a durable job table, not an event bus. Proposal: keep the audit trail as the record and use the job table as inbox / outbox for integrations; add an explicit integration-attempt record.
12. **Roles.** §49 lists eleven functional roles; SOLU has six. Proposal: keep the six and express treasury maker / checker, receiver and logistics as permissions granted by policy, not new roles. **Decision O-04.**
13. **"SOLU expected = ETA + 3 + 1 days"** is written in code; §30 asks for the full date architecture with configurable rules.
14. **Tariff classification.** SOLU may record and compare, never choose a classification because it pays less (§12.3, AC39). No professional validation exists inside SOLU.
15. **Two selling companies.** Authority, carrier accounts and legal entity on purchases must be per company (USA / Colombia); the Colombian company's accounting gaps (pesos with IVA, withholdings) are still open from Comercial.

## 3. Decision log — configurable, not invented in code

| ID | Decision | Status |
|---|---|---|
| O-01 | Does the company hold stock, and where is goods receipt done (Miami warehouse, Colombia, both)? | **Decided 2026-11-10:** the company will hold stock. Where receipt is done is still to be asked at O6. |
| O-02 | Purchase authority matrix: levels, amounts, base currency, per company | **Decided 2026-11-10:** approvers are Gerencia, Finanzas and Administración, changeable in SOLU. New role Administración = same powers as Finanzas for now. Two levels: Finanzas / Administración up to USD 25,000 (editable), Gerencia above. Approval only when something is off (stock, cost above protected, customer over credit, new supplier, 100 % advance above the limit). One policy for both companies for now. |
| O-03 | Who may change limits and policies, and who must confirm (admin can't raise own limit) | Built as: only Gerencia changes the policy, every change is a version, nobody approves their own request. A second confirmation of policy changes was not asked and is not built. |
| O-04 | Maker–checker: which combinations one person may hold, by amount | Open — needed for O4 |
| O-05 | Internal, asset and project purchases: now, or wait for Module 14 | **Decided 2026-11-10:** customer and stock purchases now; the company's own purchases wait for Module 14. |
| O-06 | Bank reconciliation: which banks, how statements arrive (file, manual), where it lives in the menu | Open — needed for O9 |
| O-07 | DHL Express account and API access; which company owns it; other carriers / forwarders in use | **Decided 2026-11-10:** the company has a DHL account with API access; credentials will be shared later (through Render's environment, never chat). The adapter can be built now and verified when they arrive. Owning company and other carriers still to be asked. |
| O-08 | Where photos and documents are stored once they outgrow the free database | **User answer 2026-11-10:** "we will increase the CPU later on". Note: the limit is database storage (Neon), not Render's CPU; to be clarified with options and costs at O6. |
| O-09 | Freight audit: volumetric divisor, rounding and tolerances per carrier / service | **Decided 2026-11-10:** review above 3 % (and above USD 10), claim recommended above 10 %; common express formula (÷5000, round up to 0.5 kg) loaded for DEFAULT/DHL/FEDEX/UPS as editable and marked "to confirm against the contract". Gerencia edits on /operaciones/transportadores#reglas; each change raises the rule version. |
| O-10 | Savings: what counts as the baseline (first quote, last purchase, supply basis) | **Decided 2026-11-10:** the supplier's first quote. |
| O-11 | When a Journey's economics are "substantially complete" and "final" | Open — needed for O9 |
| O-12 | Customer tracking page without login, and which milestones notify the customer | Open — needed for O5b |
| O-13 | Showcase / SEO: build it, on which website, who approves publication | Open — proposed last |
| O-14 | Delivery: own messenger / vehicle, national carriers, customer pickup; Delivery Profile requirements | Open — needed for O8 |
| O-15 | Waiting-with-control and materiality thresholds (days without evidence, exposure increase that escalates) | Open — needed for O0/O2 |
| O-16 | Cash context for approvers: SOLU has no bank balances; show only what it knows, or wait for bank data | Open — needed for O2 |

## 4. Build plan by waves

Each wave is committed separately, tested, and starts with its open decisions being asked.

- **O0 Handoff, Operations Home and Exceptions (§2.1, §46–48, §50; AC35, AC37) — DONE 2026-11-10.** Built: Operaciones › Inicio (`/operaciones`, `ops-home.ts`) with Needs attention (open exceptions, customs holds, disputed receipts, unconfirmed payments), Ready for next step (accepted PO without purchase, unreleased purchase, payment to verify / approve / execute, pickup pending, received not dispatched, delivered not invoiced), Customer promise at risk (Protected / Narrow / At risk / Breached / No expected date, each with its reason; carrier date never replaces the promise, `ops-rules.ts`), Waiting with control, Resource exposure in facts. `OperationalException` (kind, expected, actual, impact, evidence, options, recommended next step, owner, deadline; a bare alert is refused) with the Commercial Impact Gate (one task for the Journey owner only when promise, scope, price, compliance or relationship is touched). Operational Handoff (`/deals/[id]/handoff`), read-only and assembled from the Journey. Coverage scan now includes pickups, supplier payments, customs holds and exceptions. Policy `opsPolicy` (narrow = 2 days, upcoming = 14 days) is versioned but has no edit screen yet and its values await O-15. Not in O0: Operations Future as its own view, Profitability opportunities block (arrives with O3), inventory and FX exposure. Also closed: the "Entregado sin facturar" button no longer issues a SOLU invoice for a company that invoices through DIAN. Original scope: Operational Handoff assembled at PO acceptance from existing records (no re-typing). Operations Home with the six blocks and Operations Future, built over what exists. One `OperationalException` object (expected, actual, impact, options, owner, deadline). Commercial Impact Gate. Coverage scan extended (v1.2 §46). No new business rules needed beyond O-15: fastest value.
- **O1 Purchase Requirement (§4–6; AC1–2) — DONE 2026-11-10.** Decision O-05: customer and stock purchases now; internal, asset and project purchases wait for Module 14. Built: `PurchaseRequirement` + lines + `PurchaseAllocation` (`pr-rules.ts` `pr-v1`, `pr.ts`). A customer purchase gets its requirement automatically when the Supplier PO is prepared from the Journey (100 % assigned to it); the buyer can raise the quantity (supplier minimum) and assign units to other Journeys with an accepted PO; the draft Supplier PO quantity follows. Unassigned units = Inventory Exposure with quantity and value, authorized by Finanzas or Gerencia, never the requester (interim until the O2 matrix); the authorization covers exactly the quantity and value shown, so buying more needs a new one. Purchase Readiness is derived (purpose, product identity, quantity, supplier, offer freshness, stock authorization), each blocker with impact, way out, owner and evidence; cost above the quote's protected cost and a customer over its credit limit are shown as notes for the approver. Releasing a Supplier PO is refused while its requirement needs resolution. Operaciones › Requerimientos (list, approver queue, "+ Compra para stock"). **Limits:** a stock-only requirement can be requested and authorized but its Supplier PO arrives with inventory (O6), because Supplier POs are tied to a Journey in about 100 places; unit of measure, technical specification and expected-cost editing per line are stored but have no edit screen; the release refusal was unit-tested through the readiness rules but not clicked through in the browser (the test order had other unmet conditions). Original scope: PR with purpose, item type, economic nature; lines; allocation to one or several Deals; MOQ and unallocated quantity as Inventory Exposure; Purchase Readiness as a derived reading with blocker, impact, path, owner.
- **O2 Purchase authority (§7–11; AC3–7) — DONE 2026-11-10.** Decisions: approvers are Gerencia, Finanzas and Administración; new role `ADMINISTRACION` with the same powers as Finanzas for now (`isMoneyRole`); two levels by amount (level 1 Finanzas / Administración up to USD 25,000, Gerencia above); approval only when something is off. Built: versioned `purchasePolicy` (roles per level, limit, related-days window, triggers on/off) edited by Gerencia at Operaciones › Requerimientos; reasons STOCK, COST_ABOVE_PROTECTED, OVER_CREDIT, NEW_SUPPLIER, FULL_ADVANCE (above the limit) (`purchase-auth.ts`); Related Commitment Total = same supplier within the window for the same Journey or product, and the level is read against it (AC3); `PurchaseApproval` with the reasons, amounts, level, frozen approver context (customer sale, Eságara $ and %, credit limit, open and overdue AR, won-not-invoiced; supplier known/new, terms, open POs, advances; cash next 14 days; downside sentences), the policy version, and approve / return with question / decline / escalate to level 2; never the requester. An approval covers exactly the amount, stock and reasons it saw; anything more needs a new one. It replaces O1's separate stock decision (stock fields are still filled by it). Purchase Readiness and the Supplier PO release include it. **Limits:** amounts are compared as USD even if the requirement is in another currency; temporary delegation of approval authority (§7.4) is not built (absence coverage does not grant it); policy per company / purpose / person is not built (one policy for both companies); payment-behaviour days and FX exposure are not in the context yet; bank balances are unknown to SOLU and the screen says so; the spec's separation of system administrator and policy authority is met only as "Gerencia edits, and nobody approves their own request". Original scope: Versioned matrix per company; temporary delegation (reusing coverage); anti-fragmentation (Related Commitment Total); approval request with full context (purchase, customer credit and exposure, supplier exposure, cash, downside view); approve / ask / return / escalate.
- **O3 Buying well (§12–16; AC11–13, AC38) — DONE 2026-11-10.** Decision O-10: a saving is measured against the supplier's first quote (`SupplierPO.firstQuoteAmount` / `firstQuoteRef`, set when the order is prepared, editable while a draft; existing orders took their current total). Built on the Supplier PO page (`SpoBuying`, `buying-rules.ts`): **Antes de comprar** — negotiation window Open / Narrow / Closed from the days left before the supplier must ship, with its advice, and opportunities that carry their evidence (a cheaper last purchase of the same part, a cheaper offer from another supplier in the same currency, earlier savings with this supplier "no guarantee it repeats", other unreleased orders to consolidate, 100 % advance); no generic "ask for a discount". **Hechos de la orden** — authorized/released, sent (how, by whom), acknowledged, confirmed, as separate facts. **Confirmación del proveedor** (`SupplierConfirmation`) — recorded with its source, prefilled from the order, compared line by line: price (with economic impact), quantity, scope, ready date, payment, incoterm, currency, documents, warranty, packaging, new conditions; the functional scope (required components from the Journey's scope lines) is its own row and a lower price with a different scope is called out as not a saving (AC13); material differences need a written resolution before the order counts as confirmed; the old one-click "supplier confirmed" now leads here (AC12). **Ahorros** (`SavingsEntry`) — kind, baseline with its source, final, gross saving, passed to the customer, retained, evidence, responsible; a saving that isn't one is refused (AC38). **Limits:** the window thresholds (more than 7 days open, 2–7 narrow) are defaults in code awaiting O-15, not yet a policy screen; freight and customs / duty opportunities (§12.2–12.3, AC39) arrive with O5 and O7; the scope rows of the confirmation were unit-tested but not clicked through (the test Journey had no scope lines); a resolution is free text and does not yet create the new order version or tell Comercial by itself; there is no savings list across orders yet. Original scope: Profitability gate with negotiation window; Savings Ledger (gross, passed to customer, retained); Supplier PO facts authorized / sent / acknowledged / confirmed; Supplier Confirmation compared with the PO; functional scope confirmation.
- **O4 Paying and supplier tracking (§17–24; AC8–10, AC14) — DONE 2026-11-10.** Decision: payments follow the same approval policy as purchases. Built: payment approval authority read from the versioned `purchasePolicy` (level-1 roles up to the limit, level-2 above; never who requested or who verified the bank); the fixed limits were removed from code, so Director Comercial no longer approves payments unless Gerencia adds the role. Buy and pay stay separate decisions (purchase approval in O2, payment approval here; AC8). `PaymentExecution` records method, actual fee and effective exchange rate. Four separate facts on a payment: sent, bank debited (confirmed execution), supplier received, order released, in that order, each with how we know (`PaymentFacts`). Payment method comparison from the supplier's recorded options before paying, reusing Comercial's cost rule (extra cost, total, days to release, confirmed or not). `SupplierCommitment` with milestones by kind of order (stock 5, manufactured 7, service 4, repair 7), status reported / committed / occurred with source and last confirmation, and a reading: healthy wait before the date (no task is created, AC14), due on the date and through 1 grace day, missed afterwards (`commitment-rules.ts`). Operations home lists healthy waits under Waiting with control, due ones under Ready, missed ones under Needs attention. Bank-change hard stop and duplicate detection (AC9–10) already existed. **Limits:** maker–checker combinations by amount (§19.3, O-04) were not asked and stay as the existing rule (requester, verifier and approver are different people); the grace day is a default in code; card statement vs bank payment (AC31) and bank reconciliation arrive with O9; a missed commitment does not open an Operational Exception by itself; the method comparison and the fee / FX inputs were not clicked through in the browser (no test payment was waiting for execution with recorded options). Original scope: Buy vs pay as separate authorizations; maker–checker by policy; payment method comparison; execution record with fees, FX and the four facts; supplier commitments; adaptive milestones; waiting with control.
- **O5a Freight and shipments (§25–30; AC15, AC17, AC41) — DONE 2026-11-10 (consolidation and partial shipment still open).** Built on the Supplier PO page (`SpoFreight`, `freight-rules.ts`): `FreightRequirement` prefilled from the supply option, the order and the customer (never re-typed), each weight with who stated it; **Logistics Readiness** derived, naming each missing item and why transport can't be booked without it, with customs documents asked only for international moves; a stated weight outside what was measured before for the part asks for reconfirmation and overwrites nothing (AC15, golden step 9); `FreightQuote` options compared by **cost to fulfil**: arrival = pickup or ready date + transit + customs and last mile, read against the customer promise with its reason; choosing an option that is not the cheapest, or that doesn't protect the promise, needs a written reason. Shipment page (`ShipmentDates`): the nine separate dates of §30 (three new fields: planned departure, actual departure, expected customs release), current expected delivery as the latest of plan / carrier ETA / customs release, and promise health with its reason; the carrier date never replaces the promise (AC17). **Carrier Integration Gateway** (`carriers/gateway.ts`): adapter interface with declared capabilities and a Manual adapter; every option is typed by hand until the DHL adapter (O5b). **Not built:** shipment consolidation across several Supplier POs / Journeys and partial-shipment balance (§29, AC16) — the Shipment is still tied to one PO and one Journey; freight opportunities in the profitability gate; a Freight Requirement approval step; the clearance and last-mile days (3 + 1) remain constants in code. Original scope: Logistics readiness, Freight Requirement, option comparison, consolidation and partial shipment, full date set, promise health with its reason. Carrier Gateway with the manual adapter.
- **O5b DHL adapter (§53; AC41–52) — FRAME ONLY, 2026-11-10; the DHL calls are NOT written.** DHL's developer portal rejected automated access from this environment, so the MyDHL API specification could not be read, and no field name was guessed (a wrong create-shipment call would make a wrong real shipment). Built: `CarrierAccount` (carrier, owning company, test / production, last 4 digits only, `secretRef`), credentials only in server environment variables `<REF>_API_KEY`, `<REF>_API_SECRET`, `<REF>_ACCOUNT` (AC51), `CarrierIntegrationAttempt` with a unique idempotency key and PENDING / OK / FAILED / UNCERTAIN for reconciling before repeating (AC44, table only, nothing writes to it yet), `carriers/dhl.ts` registered in the gateway with no capabilities and `configured() = false`, and Operaciones › Transportadores showing each account and whether each credential is present (presence only, never a value). **To finish O5b:** the user provides the MyDHL API specification file (OpenAPI / Swagger, downloadable from the DHL developer portal once logged in) and adds the three credentials in Render; then each call is written from the specification and verified in DHL's test environment: rating, capability, create shipment and labels, pickup, tracking (events kept raw and normalized), pieces, proof of delivery, documents, landed cost as contrast, customer communication classes and the tracking page (O-12 still open). O-07 still open on: which company owns the account, other carriers / forwarders. Original scope: Carrier accounts, rate, capability, create shipment, labels, pickup, tracking, pieces, POD, documents, landed cost as contrast, customer communication, tracking page. Starts only with DHL credentials (O-07) and after reading DHL's official documentation.
- **O6 Receipt, inventory and evidence (§34–35; AC21–24) — DONE 2026-11-10 (product experience and stock-only orders still open).** Decisions: goods are received in Miami and in Colombia (`StockLocation`, seeded); the Negociador Operativo, the Journey owner or management record receipts; photos stay in the database, shrunk, at most 8 per receipt, with a space meter (O-08). Built: `GoodsReceipt` + lines on the Supplier PO page (`SpoReceipt`, `stock-rules.ts`): ordered / received / balance per line, so a partial delivery keeps its balance and the order counts as received only when every line arrived; per line the checks beyond quantity (exact part, condition, completeness, documents) and serials; the first failed check is the receiving exception and needs what was seen in writing; a short quantity is an exception only when the supplier will send nothing more. `StockLot`: clean units go first to the Journeys the purchase requirement assigned (COMMITTED), the rest is AVAILABLE; units in doubt (identity, condition, completeness) go whole to QUARANTINE and are resolved in writing as released, damaged or to be returned; quarantined and damaged units can't be marked as leaving. Operaciones › Inventario: physical / allocated / available / in doubt by warehouse and part (AC23), the lots, and how much space photos and documents use. Each receiving exception opens an Operational Exception. Our measured weight is added to the product's logistics passport as a new WAREHOUSE_MEASURED observation, never an overwrite (AC24; only for single-line orders whose part exists in the catalog). **Stock-only Supplier PO — DONE 2026-11-10 (follow-up):** an authorized INVENTORY requirement with a supplier creates its Supplier PO through an internal holder (`Deal.internal` under an `Account.internal` "Inventario propio"), because Supplier POs are tied to a Journey in about 100 places. The order, payments, shipment and receipt then work unchanged; received units become AVAILABLE stock (released quarantine too). Releasing it does not ask for a customer PO. The holder is filtered out of the Journeys list, customers list and customer pickers, Focus, Insights and the credit list. **Technical debt:** this is a holder record, not a nullable Journey; other queries that list every Deal or Account may still show it and should filter `internal: false` when touched. **Not built:** stock leaving automatically when a delivery is made (marked by hand until O8); a screen to rename or add warehouses; guided photo capture by product category and dispatch evidence (§35.2–35.3); the Product Experience knowledge base and publication candidates (§36–37); reserving available stock for a new Journey. Original scope: Goods receipt checks, receiving exceptions, quarantine, stock states, guided evidence capture feeding passport and product experience.
- **O7 Freight audit and customs (§31–33; AC18–20).** Carrier rating rules, four-way match, variances, tolerances, claims with real recovery; import readiness and Customs Case.
  **DONE 2026-11-10.** `CarrierRatingRule`, `CarrierInvoice`, `FreightClaim`, `CustomsCase`; pure rules in `src/lib/freight-audit.ts`; actions in `logistica/auditoria-actions.ts`; cards `ShipmentAudit` and `ShipmentCustoms` on `/logistica/[id]`; rules table on `/operaciones/transportadores`. A recovered claim needs credit note + amount received and writes a `SavingsEntry` (CLAIM_RECOVERY). An invoice with no quote and no weight shows "nothing to compare against", never a match. A quote in another currency is not compared automatically.
  **Limits:** invoice typed by hand (no PDF reading, no carrier feed); surcharges are listed for a person to confirm, not checked against a contract table; volumetric weight assumes equal boxes from one "L×W×H" entry; duties in USD only; the Customs Case does not move the shipment's customs state or dates by itself (the existing hold/cleared buttons still do); open claims and customs holds are not yet listed on the Operations home; no claim deadline reminder.
- **O8a DONE 2026-11-10.** `DispatchOrder`, `DeliveryAttempt`, `DeliveryEvidence`, `DeliveryRequirement` (customer Delivery Profile by phase), `Deal.billingBasis`, `Delivery.receptionKind/receptionAt`; rules in `src/lib/dispatch-rules.ts`; `/operaciones/despachos` (+ `[id]`, `actions.ts`), `DealDispatchOrders` on `/deals/[id]/despacho`. State model of §44.1 derived from facts; committed stock leaves the warehouse at dispatch (oldest first); a failed attempt is immutable, reopens scheduling and opens an exception; delivered creates the remisión. O-14 resolved by supporting all six resource kinds of §44.3 as a pick list.
  **Limits (O8b / O9):** billing basis is informative only (does not gate invoicing); High-Value Commitment (§45) not built; delivery cost stored on the order, not yet posted to a cost ledger (O9); stock is not returned to the warehouse automatically after a failed attempt; no capacity calendar for resources; delivery profile is per customer with a free-text site, not per registered site; aging shown per order, no aggregate metric; the older "Nueva remisión" and shipment "Confirmar recibo" paths still create remisiones without a dispatch order; evidence upload not clicked through in the browser.
- **O8b DONE 2026-11-10.** High-Value Commitment Protection (§45), derived, no table: `src/lib/hv-rules.ts` (`hvMilestone`, `hvClosure`, `hvRisks`), `src/lib/hv.ts`, `/operaciones/compromisos`. Threshold = Comercial's `focusPolicy.materialEsagaraUsd` (one definition of "high value"). Visible until operational + financial closure. Ops home now lists dispatch orders (ready / customer wait / entry missing) and open freight claims.
  **Limits:** closure counts units and invoices, not the customer-result confirmation; receivable shown is the Journey's own invoices; purchases in other currencies appear only through their USD payments; no notification when a commitment turns to risk (it shows on the page).
- **O9a DONE 2026-11-10 (§42).** Decisions: statements are uploaded as files from Bank of America, every time a new one arrives; withholdings are recorded and kept in the customer's history (O9b); final Eságara counts supplier, freight, customs duties, delivery, bank fees and travel (O9c). Built: `BankAccount`, `BankStatement`, `BankTransaction`, `BankMatch`; `src/lib/bank-csv.ts` (column detection by titles, refuses a file it can't identify, comma-decimal amounts refused, stable row identity so overlapping uploads never duplicate; `matchState`, `suggest`); `/administracion/banco` (+ `actions.ts`).
  **Limits:** CSV only (no PDF statement, no bank connection); format verified against a sample I wrote, not a real Bank of America export; a bank match is evidence and does not by itself reconcile the customer payment or confirm the supplier payment (existing steps stay); cards (§42.5) not modelled; no suggestion from open invoices, only from payments already recorded; list shows the latest 400 movements.
- **O9b DONE 2026-11-10 (§42.3).** Withholdings by type (RETEFUENTE, RETEICA, RETEIVA, OTHER with a note), with optional certificate added later. Stored as a `CustomerPayment` with `kind = "WITHHOLDING"` applied to one invoice and marked reconciled at creation: every existing balance calculation honours it without change, and cash views filter `kind: "CASH"` (payments list, bank matching, cash-journey reconcile interval). `src/lib/withholding.ts` (`settlement`, `withholdingProblem`), `administracion/retenciones-actions.ts`, `Withholdings` component on Pagos recibidos and on Customer 360.
  **Technical debt:** any new query over `customerPayment` meant as cash must filter `kind: "CASH"`. **Limits:** amounts in USD only (a peso certificate is converted by the person); no percentage rules or automatic calculation; the collection half of commissions treats a withheld amount as collected; disputes are not a separate bucket yet.
- **O9c DONE 2026-11-10 (§43.1, §44).** `DealCost` ledger (only for costs no other record holds, and shares of shared costs with `sharedId`, `splitMethod` VALUE | UNITS | MANUAL, `splitNote`); `Deal.economicsState` OPEN | SUBSTANTIAL | FINAL (+ snapshot `economicsFinal`). `src/lib/economics-rules.ts` (`economics`: protected / expected today / facts, bridge whose lines add up exactly; `splitShared`), `src/lib/economics.ts` (`dealEconomics` reads supplier orders, carrier invoices, recovered claims, duties, dispatch cost, bank fees and the ledger), `/deals/[id]/economia` (+ `actions.ts`). Decision: shared costs split by sale value by default; the person may choose units or by hand with a written reason.
  **Limits:** financing cost not included (finance rate pending); travel is typed by hand (a mission is not tied to one Journey); other-currency records are listed and not converted; FX effect is not its own bridge line; split by weight/volume not offered; no list across Journeys yet (per-Journey page only); warranty/claims (§45.1) and module metrics (§55–63) not built.
- **O9d / metrics / O10 DONE 2026-11-10** (user: "tackle these remaining points however you see fit").
  - **Warranty and claims (§45.1):** `Warranty`, `CustomerClaim` (GAR-YYMM-NNNN), `ClaimNote`; `src/lib/warranty-rules.ts`; `/deals/[id]/garantia` (+ actions), `/operaciones/garantias`. A case opens an Operations exception; its cost goes to the cost ledger unless economics are FINAL (then it stays on the case and says so).
  - **Metrics (§55–63):** `src/lib/ops-metrics.ts`, `/operaciones/metricas`. Counts from facts, each with its sample; under 5 cases shows the count and no percentage. Nothing per person. Not measured (said on the page): PR→PO time, cash days funded, FX exposure, transit variance, financing cost.
  - **Product experience base (§36–37.2):** `ProductExperience`; `src/lib/experience-rules.ts` (eligibility, 7-point review, `readiness`, `draftWarnings`, availability note); `/operaciones/experiencias`. Review ticks by Gerencia / Director Comercial / Marketing; changing the public draft or eligibility resets the review. **O-13 decision taken by me, to confirm:** the public showcase website (§37.3 SEO pages, §37.4 public form that creates a Need) is NOT built: it is outward-facing and needs the user's decision on where it is hosted and who publishes. "Ready" only means reviewed.
  **Limits:** warranty months are typed (no default policy); no photo evidence on a claim; a claim's cost is USD only; experiences are not linked to the product catalogue records or receipt photos, only by part-number text.
- **Follow-ups DONE 2026-11-11** (user: leave the open decisions pending, build what needs none). `OpsPolicy` now also holds `graceDays`, `warrantyMonths`, `warrantyEndingDays`, with `OPS_POLICY_BOUNDS` / `cleanOpsPolicy` (out-of-range refused, never clamped); `/operaciones/configuracion` (+ actions `saveOpsPolicy`, `saveLocation`) edits thresholds as versions and manages warehouses (a warehouse holding stock can't be switched off); `/administracion/economia` lists accepted Journeys protected vs expected, worst first; a failed delivery attempt returns its lots to stock (`outNote` match — not clicked through in the browser); bank suggests an open invoice owing exactly the movement's amount (`createPaymentForInvoice`, balance rechecked on save).
  **Still pending on the user:** DHL spec + credentials, finance rate, showcase publication, maker–checker threshold (O-04), Colombian company legal data, Module 14 and 12–16 documents, confirming carrier weight rules. Negotiation-window days (7/2) and clearance + last-mile days (3 + 1) remain constants in code.
- **O8 Dispatch and delivery (§38–40, v1.2 §44–45, §47; AC27).** Dispatch order and states, Delivery Profile, resources, attempts, evidence, customer entry reference, Billing Basis, High-Value Commitment.
- **O9 Money closing (§41–45; AC28–34, AC40).** Bank transactions and matching, withholdings, internal transfers, cards; Deal cost ledger and shared-cost allocation; protected / current / final with variance bridge and close states; warranty case; metrics (§55–63).
- **O10 Showcase / SEO (§37; AC25–26).** Publication candidates and eligibility; public pages and Need intake. Proposed last, subject to O-13.

Not built: opaque scores, automatic payments, automatic sending of customs information, automatic publication, any tariff classification chosen for a lower duty.

## Information received 2026-11-11 (not built; decisions open)

- **DHL account owner (answers the open question of O5b):** the direct DHL account, with special rates and negotiable discounts, belongs to **Importsoluciones**; Industry Solutions USA ships through it. Importsoluciones' own system is already connected to the DHL API and calculates freight. Open: whether SOLU connects to DHL at all, or takes the freight figure from their system.
- **Courier vs cargo rule:** courier account up to 49 kg; cargo account (formal import and nationalisation) when FOB value of the goods alone is above USD 2,000 or **physical** weight is above 50 kg (from 50.1 kg; never volumetric). Not yet used by `logisticsReadiness` / `importReadiness`.
- **Authorisation ranges by level** (COP and SMLV, 2025, to be validated by the company): person levels Emprendedor / Junior / Senior; steps Personal → peer (mentor informed) → senior peer → MMS and mentor → Gerencia → partners if relevant risk. SOLU has no such levels today, works in USD, and the table doesn't say what is being authorised. Relates to O-04 (second review by amount) and to Module 12 R-09.

## Courier or cargo rule — DONE 2026-11-11

`shipClass(physicalKg, fobUsd, policy)` in `src/lib/ops-rules.ts`; thresholds `courierMaxKg` 49, `cargoOverKg` 50, `cargoFobUsd` 2000 are part of the versioned `opsPolicy` (edited on `/operaciones/configuracion`; cargo weight can't start below courier). Shown on the freight block of every international Supplier PO (`SpoFreight`): COURIER, CARGO (formal import and nationalisation, with the reason), BETWEEN (49–50 kg: the rule doesn't say; to confirm) or UNKNOWN (weight or USD value missing — never assumed courier). FOB = the purchase order amount when it is in USD.
**Limits:** it informs, it doesn't block or pick a carrier account; a purchase in another currency shows as "data missing"; one purchase order = one shipment (no consolidation), so several small orders shipped together are not added up.

## Importsoluciones' freight calculator (screenshot received 2026-11-11, not built)

Inputs they type: origin and destination country and city, discount %, documents or package, insured yes/no, shipping date, extra costs, optional charges (export declaration, remote pickup, lithium regulation, non-stackable), and per piece: quantity, physical kg, length, height, width (cm). Calculated: volumetric kg, billable kg (the larger), and the cost = DHL tariff − discount + piece surcharge + fuel surcharge + insurance + extra charges. In the example 70 × 20 × 20 cm at 2 kg gives 6 kg volumetric and 6 kg billable, consistent with ÷ 5000 (5.6) rounded up; it cannot tell whether rounding is to 0.5 kg or to the whole kg. A second figure, "peso volumétrico TCC" (12 for the same piece), uses another carrier's divisor. The screenshot shows a DHL account number: it was not copied anywhere.
Open: whether SOLU's freight quote should carry this breakdown (tariff, discount, fuel, insurance, extras) instead of one total.

## Freight quote breakdown — DONE 2026-11-11 (user: "carry that breakdown")

`FreightQuote.breakdown` (Json) and `freightBreakdown` in `src/lib/freight-rules.ts`: cost = tariff − discount % + piece surcharge + fuel surcharge + insurance + extra charges (export declaration, remote pickup, lithium regulation, non-stackable, other). SOLU does the sum; a total typed as well must agree; parts without a tariff are refused; a plain total without breakdown still works. The option row shows the formula. The form also shows the expected billable weight (larger of physical and volumetric by the DEFAULT weight rule).
**Limits:** typed by hand from Importsoluciones' calculator (no connection to it or to DHL); the carrier-invoice audit still compares totals, not each part of the breakdown; the billable-weight hint was not verified on screen.

## Documents from accounting on the dispatch (Cierre de órdenes, part 1), 2026-12-17

`WAITING_DOCUMENTS` now also means "accounting was asked for documents and they are not ready" (`docsStateOf`). It warns
and does not block: `leavesWithoutDocs` makes the departure ask for a one-line reason, kept in
`DispatchOrder.noDocsReason` and on the Need's timeline. A cancelled dispatch frees its request for the next one with
the same units; after a failed attempt the documents stay with the dispatch. Details in `administracion-14-fit-and-plan.md`.

## Closing the order (Cierre de órdenes, part 2), 2026-12-21

A block «Cierre de la orden» sits first on the Result page (`/deals/[id]/resultado`, `components/OrderClosing.tsx`):
one card per delivery, every value read from its record (`lib/order-closings.ts`) and linked to it. The rules are pure
and tested (`lib/order-closing.ts`, `npm run test:closing`). A closing is a row of `OrderClosing` (who, when, the
closing date, the summary as reviewed); reopening needs a reason and keeps the row as history.

Owner decisions (2026-12-17): closing the order is separate from closing the Need; the closing date is the day of the
last delivery; the three DIAN confirmations are required for the Colombian company, or the order closes by writing why.

Defaults chosen while building, not yet confirmed by the owner:
- Hard (cannot close): nothing delivered, units still to deliver (unless the Need is "no longer relevant"), a delivery
  without its invoice, an invoice the customer rejected and that was not submitted again.
- Soft (close by writing one reason): a DIAN confirmation, an outbound tracking number with a carrier or a direct
  shipment, an inbound tracking number on an import, who received the delivery.
- A soft detail is typed in the block and saved in its own record (delivery, dispatch order, shipment, supplier order,
  invoice step). It stays fillable after the order is closed, so confirmations that arrive later can be recorded.
- "Local purchase" = the supplier's country is the selling company's country. With no country on the supplier, the
  shipment's own "international" mark decides.
- A delivery typed without a dispatch order has no type of dispatch and no outbound number is asked. A delivery born
  from a supplier's shipment to the customer is "direct": that shipment's number is the outbound one.
- The purchases behind a delivery are the supplier orders that name one of its products (code, else description); an
  order with no lines, or a delivery nothing matches, takes them all.
- Who closes and reopens: the Need's owner, management or a Negociador Operativo (`canCloseOrder`). The DIAN
  confirmations: also Finanzas and Administración (`canEditMoney`).
- The Need's closing list shows «Orden cerrada» as information; it does not hold «Cerrar Necesidad».
- `InvoiceStep` gained the kind `GOODS_RECEIVED`, ranked between "received" and "accepted" (`cash-rules.ts`); an
  invoice at that step still counts as "not accepted yet" for the collection alerts (`awaitsAcceptance`).
- The dispatch page lets the carrier's tracking number be typed or corrected after the goods left («Guardar guía»).
  A shipment's tracking number still cannot be corrected on the shipment page once it has one.

### Follow-up, 2026-12-21: correct a shipment's tracking number

- The owner asked that a wrong inbound tracking number can be corrected in its own record. The shipment page
  (`/logistica/[id]`) has a block «GUÍA DEL TRANSPORTISTA» with «Corregir guía» («Agregar guía» when there is none)
  and «Guardar guía». It is there at every stage, also after the goods were received, for whoever runs the
  delivery (canEditOps). The Need's timeline says who changed it, from what to what; `Shipment.tracking` is audited.
- In «CIERRE DE LA ORDEN» each inbound number links to where it is corrected: a shipment's to its page (`#guia`),
  a supplier order's to the Need's Execute tab (carrier ETA form).
- Video `operaciones-10-llegadas` shows this page: the owner chose to remake it at the end with the others.

## Every supplier order and its status (Cierre de órdenes, part 3), 2026-12-21

The list `OPERACIONES → Comprar → Compras` (`/compras`) was improved rather than adding a new screen: it already was
the list of supplier orders, the training videos enter there, and `/operaciones` and `/operaciones/sin-despachar`
look at a Need, not at a purchase. Each row: supplier and order, Need and customer, value, status, what comes next
(a link to the place where it is done) and «Abrir». Chips with a count per status, filters by person, customer and
supplier, and a search box (order, Need, customer, supplier, customer's PO, product; any order of words, accents
ignored). The status is never chosen by hand: `lib/order-status.ts` works it out from the records (pure, tested with
`npm run test:status`); `lib/order-statuses.ts` reads the records.

The statuses, in the order an order moves: Borrador, Liberada, Enviada, Pagada, En tránsito, En bodega, Documentos
pedidos, Documentos listos, Despachada, Entregada, Cerrada, Cancelada. The current SOLU's numbered icons were not
copied (they were read from a small picture; to confirm with Dayanna).

Defaults chosen while building, not yet confirmed by the owner:
- «Liberada» was added (released to the supplier but not sent yet), so a released order is not called «Enviada».
- «Pagada» = at least one payment confirmed by the bank before the goods ship. Approved or sent to the bank is not paid.
- A payment milestone due after the ship-by day is credit: it does not hold the shipment, and the next step goes on to
  the shipment. Due on the ship-by day counts as before (the hour is ignored).
- A stopped payment (the bank's answer to verify, or uncertain) or an unpaid milestone past its date shows in red
  under the next step, with a link to the order's payment plan. Closed and cancelled orders show no alert.
- Part of the goods in the warehouse and the rest on the way: the order shows its least advanced part, marked
  "en parte". The same with a partial delivery to the customer.
- Documents asked to accounting before the goods arrive do not change the status; they count once the goods are in.
- A purchase for stock (an internal Need) ends at «En bodega»: there is no dispatch, closing or next step.
- An order counts as delivered when every product of its Need was delivered, or when the Need is "no longer relevant"
  and something was delivered. Delivered and invoiced → «Cerrar la orden»; closed = the Need's order closing (part 2).
- The list opens on «Abiertas» (everything but closed orders, and cancelled ones with nothing left to settle; see
  part 4). Within a status, the order that has been there longest comes first.
- Everyone who can open `/compras` sees every order (as before); «Mis órdenes» narrows it to the Need's owner.

## Cancelling a supplier order (Cierre de órdenes, part 4), 2026-12-22

«Cancelar orden» sits on the order (`/compras/[id]`), in the right column under «Liberada por», for an order already
released (a draft is discarded, as before). Before confirming it shows what the order already has: payments confirmed
by the bank, payments sent to the bank, payment requests, shipments not received and units in the warehouse, each with
what will have to be settled. A reason is required: «Se creó por error», «El proveedor no tiene existencias», «El
cliente desistió de la compra», «El cliente devolvió el producto» or «Otro motivo» (with a note). The order is never
deleted: it keeps its history, shows «Cancelada» in the list and on the Need («Órdenes canceladas»), and a line goes
on the Need's timeline. A block «ORDEN CANCELADA» on the order lists what is left to settle; each thing is settled
with «Guardar cómo se resolvió». Rules in `lib/order-cancel.ts` (pure, `npm run test:cancel`); reading in
`lib/order-cancels.ts`; actions in `compras/cancel-actions.ts`. New fields on SupplierPO (cancelledAt, by, reason,
note, what was seen, how each thing was settled), migration `20270222142000_cancel_supplier_po` (adds only).

Who: the same people who release an order (its owner, Gerencia, Director Comercial, Negociador Operativo). Money paid
is settled by Finanzas, Administración, Gerencia or Director Comercial; a shipment or goods also by those who cancel.
The owner chose both (2026-12-22).

Defaults chosen while building, not yet confirmed by the owner:
- Five reasons: «desistió» and «devolvió» are separate.
- What is left to settle is worked out from the records every time; only the decisions are stored. Something settled
  opens again if more money is paid or more units arrive than when it was settled.
- No money moves: a payment confirmed by the bank is settled by recording «El proveedor devolvió el dinero», «Queda
  como crédito a favor con el proveedor» or another solution with a note.
- A payment already at the bank is not settled on the order: Treasury records the bank's answer as always; if it is
  confirmed, it becomes money paid to settle.
- Payment requests not yet at the bank stop: they leave Treasury's queues, the alerts and the forecasts, and Treasury
  lists them apart as «Detenidos: la orden se canceló». Verifying, approving and asking for a payment are refused by the
  server. A transfer that had already left the bank can still be recorded («Ya había salido del banco: registrarlo»).
- Goods: «Queda en el inventario» turns this order's units kept for the Need into available stock; «Vuelve al
  proveedor» marks them «Por devolver al proveedor»; units already delivered never change. Units received after the
  cancel come in as available stock, and a lot released from quarantine goes to available stock too.
- A shipment the carrier already delivered, or one going straight to the customer, is worded as such.
- If the person's page is stale (a payment, shipment or receipt appeared while deciding), the cancel is refused and the
  page shows what the order has now. Two people at once: the second is told it was already cancelled.
- An order whose Need's order closing is in force cannot be cancelled until the closing is reopened on «Resultado».
- The order's purchase requirement is cancelled with it. «Preparar Supplier PO» makes a new order; the cancelled one is
  not reused.
- A cancelled order no longer counts in the Need's steps, alerts, cash forecast, exposure, the supplier's open and late
  orders, costs and last cost. A cancelled order that never shipped does not count as late for the supplier.
- A cancelled order stays in «Abiertas» while something is left to settle; its «Lo que sigue» says what (the bank's
  answer first, then the money, the shipment, the goods).
- Not built: refunds or credits as money records (only the decision is written), and returning goods physically (the
  inventory's «Sacar» does it, as before).

## Several mailboxes (Cierre de órdenes, part 5), 2026-12-22

MI DÍA → Comunicación → Correos del buzón now ticks several of the person's mailboxes at once and shows their emails
together, newest first, each labelled with its mailbox. A received email can be answered from the mailbox that received
it («Responder»): the reply page shows «Sale desde <address>» and the button says «Enviar respuesta desde <address>».
If a mailbox fails, a notice names it and why; the others still show. Who opens what lives in `src/lib/mailbox.ts`.

Owner's decisions (2026-12-22):
- A team mailbox of the company's Microsoft 365 (e.g. ventas@) opens for the people Gerencia names. A person's own
  mailbox (their login email) opens for that person only, always.
- Only Gerencia adds Microsoft 365 mailboxes, in EQUIPO → Configuración → Buzones compartidos (`/admin/buzones`,
  `canManageMailboxes`). Only the address is typed, never a password; Gerencia ticks who opens each one.
- Mailboxes outside Microsoft 365 stay in Render → Environment: MAILBOX2_ … MAILBOX9_, each with its OWNER. SOLU only
  shows them, what is missing and «Probar conexión»; there is no password box in SOLU.
- A Microsoft 365 limit on which mailboxes SOLU can reach (RBAC for Applications): steps written for whoever manages the
  company's Microsoft 365, in the document «SOLU: limitar qué buzones de Microsoft 365 puede leer».

What I decided (not confirmed):
- A mailbox is always named by a key (mio, empresa, t:<id>, x2…x9), never by an address from the URL or a form; the old
  «externo» means x2. A key the person may not open is refused and named, never read.
- The company mailbox (MAIL_FROM) still opens for everyone, as before.
- A team mailbox whose address is (or later becomes) a SOLU person's login email is refused when added, and from then on
  opens for nobody but that person. The company address and Render mailboxes are refused as team mailboxes too.
- Removing a team mailbox takes it out of SOLU for everyone (kept for the history); adding the same address brings it
  back with the people ticked then. Nothing changes in Microsoft 365.
- Buzones compartidos tests each team mailbox with Microsoft when the page opens and says: works, blocked (the limit or
  the permission), not found, or try later.
- Only received emails get «Responder». Microsoft mailboxes answer through Microsoft's own reply (same conversation,
  original quoted, copy in that mailbox's Sent Items); outside mailboxes through their own outgoing server with the
  thread headers, original quoted, copy in their sent folder. The text is never stored: `MailboxReply` keeps who, from
  which mailbox, to whom, the subject and the outcome; one key per reply screen, so a double click never sends twice.
  A connection cut mid-send is shown as «No sabemos si la respuesta salió».
- The list shows the 30 most recent emails of each ticked mailbox; «Mi buzón» alone is ticked at first.
- `/correo/nuevo` «Enviar desde» offers every ready outside mailbox of its owner.
- Not built: replying to sent emails, reply-all, attachments in a reply, and changing a team mailbox's name.
