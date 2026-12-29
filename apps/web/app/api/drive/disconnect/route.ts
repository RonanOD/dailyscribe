import { NextResponse } from "next/server";
import { disconnectDrive } from "@/lib/google-drive";
import { requireUserId } from "@/lib/session";

export const runtime = "nodejs";

export async function POST() {
  const userId = await requireUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  await disconnectDrive(userId);
  return NextResponse.json({ ok: true });
}
