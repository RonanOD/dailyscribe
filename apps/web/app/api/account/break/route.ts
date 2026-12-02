import { BREAK_WEEKS, takeBreak, type BreakWeeks } from "@dailyscribe/core";
import { NextResponse } from "next/server";
import { cleanLeaveReasons } from "@/lib/leave-reasons";
import { requireUserId } from "@/lib/session";

export const runtime = "nodejs";

/** "Take a break": switch every service off until a date, then back on. */
export async function POST(req: Request) {
  const userId = await requireUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as { weeks?: unknown; reason?: unknown; reasons?: unknown };
  if (!(BREAK_WEEKS as readonly unknown[]).includes(body.weeks)) {
    return NextResponse.json({ error: "Pick 1, 2 or 4 weeks." }, { status: 400 });
  }
  const feedback = { reason: body.reason, reasons: cleanLeaveReasons(body.reasons) };
  const { services, resumeAt } = await takeBreak(userId, body.weeks as BreakWeeks, feedback, new Date());
  return NextResponse.json({ ok: true, services, resumeAt });
}
