// The «Herramientas» panel of the cost sheet (owner, 2026-12-29): the DHL calculator, the duties check and the
// market-price research live in a panel that slides in from the right, each one closed until the person opens it.
// What a tool tells the panel about itself, to show on its closed row and on the panel's tab.

export type ToolKey = "dhl" | "duty" | "price";
/** run = working right now · done = it has a result · fail = its last try did not finish. */
export type ToolStatus = { tone: "run" | "done" | "fail"; text: string } | null;
