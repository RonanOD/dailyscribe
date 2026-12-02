import { resumeBreaks } from "@dailyscribe/core";
import { NextResponse } from "next/server";
import { requireUserId } from "@/lib/session";

export const runtime = "nodejs";

/** "Resume now": end a break early, switching back on what it paused. */
export async function POST() {
  const userId = await requireUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const resumed = await resumeBreaks({ userId });
  return NextResponse.json({ ok: true, resumed: resumed.length > 0 });
}
