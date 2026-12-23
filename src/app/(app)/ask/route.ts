import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { boardMayOpen, canManageAll, isBoard, isGerencia } from "@/lib/permissions";
import { universalSearch } from "@/lib/search";
import { MODULES } from "@/lib/nav";
import { searchGuides } from "@/lib/guide";
import { searchSections } from "@/lib/sections";

// "Pregúntale a SOLU" (first version): finds records and screens related to the question.
// AI answers are not connected yet; the panel says so instead of pretending.
export async function GET(req: Request) {
  const user = await requireUser();
  const url = new URL(req.url);
  const q = (url.searchParams.get("q") ?? "").trim();
  if (!q) return NextResponse.json({ hits: [], screens: [], guides: [] });

  const words = q
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .split(/\s+/)
    .filter((w) => w.length > 2);
  const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const es = user.lang === "ES";
  const manager = canManageAll(user);

  // Sections by name, with the same rules as the search bar («reuniones» → MI DÍA → Reuniones). A question in a
  // sentence («¿dónde están las compras internas?») names the section among other words: then any word of the
  // question that is the name of a section offers it, as before.
  const named = searchSections(q, user, 5).map((s) => ({ href: s.place.href, label: s.place.path }));
  const screens = named.length ? named : MODULES.flatMap((m) =>
    m.tabs
      .filter((tab) => (!tab.managerOnly || manager) && (!tab.adminOnly || isGerencia(user)) && (!tab.roles || tab.roles.includes(user.role)) && (!isBoard(user) || boardMayOpen(tab.href)))
      .filter((tab) => words.some((w) => norm(`${tab.es} ${tab.en} ${m.es} ${m.en}`).includes(w)))
      .map((tab) => ({ href: tab.href, label: `${es ? m.es : m.en} → ${es ? tab.es : tab.en}` })),
  ).slice(0, 5);

  // Search the whole question first, then each meaningful word, until something matches.
  let hits = await universalSearch(q);
  for (const w of words) {
    if (hits.length) break;
    hits = await universalSearch(w);
  }
  // "¿Cómo hago una factura?" is a request for training: offer the on-screen guides first.
  // Respects the person's own switch in Mi perfil.
  const found = searchGuides(q, user);
  return NextResponse.json({ hits: hits.slice(0, 8), screens, guides: user.guideOn ? found : [], guideOff: !user.guideOn && found.length > 0 });
}
