import { NextResponse } from "next/server";
import { agentResult, bearer, checkAgentKey, type AgentResult } from "@/lib/meetings";

// The assistant hands in what it wrote after a meeting: summary, internal report, feedback, transcript and the
// structured part (pains, commitments, what was on screen, the draft for the customer). Everything is cleaned
// before it is stored; nothing is sent to anybody.
export const dynamic = "force-dynamic";
const MAX_BYTES = 3_000_000;

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await checkAgentKey(bearer(req)))) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const { id } = await params;
  let b: AgentResult;
  try {
    const raw = await req.text();
    if (raw.length > MAX_BYTES) return NextResponse.json({ ok: false, error: "too_large" }, { status: 413 });
    b = JSON.parse(raw) as AgentResult;
  } catch { return NextResponse.json({ ok: false, error: "bad_request" }, { status: 400 }); }
  if (!b || typeof b !== "object") return NextResponse.json({ ok: false, error: "bad_request" }, { status: 400 });
  try {
    const r = await agentResult(id, b);
    if (r !== "ok") return NextResponse.json({ ok: false, error: r }, { status: r === "not_found" ? 404 : r === "closed" ? 409 : 422 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("meeting result failed", e);
    return NextResponse.json({ ok: false, error: "failed" }, { status: 500 });
  }
}
