import { NextResponse, type NextRequest } from "next/server";
import { driveFolderUrl } from "@/lib/google-drive";
import { requireUserId } from "@/lib/session";

export const runtime = "nodejs";

/** Open the reader's editions folder in Google Drive. */
export async function GET(req: NextRequest) {
  const { origin } = req.nextUrl;
  const userId = await requireUserId();
  if (!userId) return NextResponse.redirect(`${origin}/dashboard`);
  try {
    return NextResponse.redirect((await driveFolderUrl(userId)) ?? `${origin}/dashboard`);
  } catch (err) {
    console.error("[drive/open]", err instanceof Error ? err.message : err);
    return NextResponse.redirect(`${origin}/dashboard?drive=unavailable`);
  }
}
