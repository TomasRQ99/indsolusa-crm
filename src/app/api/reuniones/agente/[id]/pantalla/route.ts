import { NextResponse } from "next/server";
import { agentScreen, bearer, checkAgentKey } from "@/lib/meetings";
import { SCREEN_MAX_BYTES } from "@/lib/meeting-rules";

// One picture of what somebody shared on screen during the meeting: { n, hora, quien, jpeg (base64) }.
// Never a camera: the assistant keeps only shared content, and here only JPEG of a limited size is taken.
export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await checkAgentKey(bearer(req)))) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const { id } = await params;
  let b: { n?: unknown; hora?: unknown; quien?: unknown; jpeg?: unknown };
  try {
    const raw = await req.text();
    if (raw.length > SCREEN_MAX_BYTES * 1.4 + 2000) return NextResponse.json({ ok: false, error: "too_large" }, { status: 413 });
    b = JSON.parse(raw) as typeof b;
  } catch { return NextResponse.json({ ok: false, error: "bad_request" }, { status: 400 }); }
  const data = typeof b?.jpeg === "string" && /^[A-Za-z0-9+/=\s]+$/.test(b.jpeg) ? new Uint8Array(Buffer.from(b.jpeg, "base64")) : null;
  if (!data) return NextResponse.json({ ok: false, error: "bad_request" }, { status: 400 });
  const r = await agentScreen(id, Math.round(Number(b.n)), data, { hora: b.hora, quien: b.quien });
  if (r !== "ok") return NextResponse.json({ ok: false, error: r }, { status: r === "not_found" ? 404 : 422 });
  return NextResponse.json({ ok: true });
}
