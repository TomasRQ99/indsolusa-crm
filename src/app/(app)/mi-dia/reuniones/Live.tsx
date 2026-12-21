"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

/** While a meeting is open, the page asks again every 20 seconds, so the state moves by itself. */
export function Live({ every = 20_000 }: { every?: number }) {
  const router = useRouter();
  useEffect(() => { const h = setInterval(() => { if (!document.hidden) router.refresh(); }, every); return () => clearInterval(h); }, [router, every]);
  return null;
}

/** Copies a text (the follow-up message) so the person pastes it in their own email. */
export function CopyText({ text, label, done }: { text: string; label: string; done: string }) {
  const [ok, setOk] = useState(false);
  return <button type="button" className="secondary sm" onClick={() => { navigator.clipboard?.writeText(text).then(() => { setOk(true); setTimeout(() => setOk(false), 2500); }).catch(() => null); }}>{ok ? done : label}</button>;
}
