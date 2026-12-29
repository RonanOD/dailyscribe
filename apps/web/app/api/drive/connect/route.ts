import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/auth";
import { driveAuthUrl } from "@/lib/google-drive";
import { canUseDrive } from "@/lib/session";

export const runtime = "nodejs";

/** "Connect Google Drive": off to Google's consent screen, with a state cookie the callback checks. */
export async function GET(req: NextRequest) {
  const { origin } = req.nextUrl;
  if (!(await canUseDrive())) return NextResponse.redirect(`${origin}/dashboard`);
  const session = await auth();
  const state = randomBytes(16).toString("hex");
  const res = NextResponse.redirect(driveAuthUrl(origin, state, session?.user?.email));
  res.cookies.set("drive_state", state, {
    httpOnly: true,
    secure: origin.startsWith("https:"),
    sameSite: "lax", // sent on Google's top-level redirect back
    path: "/api/drive",
    maxAge: 600,
  });
  return res;
}
