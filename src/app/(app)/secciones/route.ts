import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { placesFor } from "@/lib/sections";

// The sections this person can open, by name, for the search bar: typing «reuniones» takes them to MI DÍA → Reuniones.
// The top bar asks for the list once and looks for the name in the browser, so it answers on each keystroke.
// Not part of the training guide: it works the same with the guide turned off in Mi perfil.
export async function GET() {
  const user = await requireUser();
  return NextResponse.json({ lang: user.lang, places: placesFor(user) }, { headers: { "Cache-Control": "no-store" } });
}
