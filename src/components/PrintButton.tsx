"use client";

/** Opens the browser's print window, where the page can also be saved as a PDF. */
export function PrintButton({ label }: { label: string }) {
  return <button type="button" className="btn secondary no-print" onClick={() => window.print()}>{label}</button>;
}
