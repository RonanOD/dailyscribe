import { collections, isTextSize } from "@dailyscribe/core";
import { ObjectId } from "mongodb";
import { NextResponse } from "next/server";
import { requireUserId } from "@/lib/session";

export const runtime = "nodejs";

/** Save the Text size setting (applies to every service's PDFs). */
export async function POST(req: Request) {
  const userId = await requireUserId();
  if (!userId || !ObjectId.isValid(userId)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as { size?: unknown };
  if (!isTextSize(body.size)) {
    return NextResponse.json({ error: "Pick Standard, Large or Extra large." }, { status: 400 });
  }
  const { users } = await collections();
  await users.updateOne({ _id: new ObjectId(userId) }, { $set: { textSize: body.size } });
  return NextResponse.json({ ok: true, size: body.size });
}
