import { NextResponse, type NextRequest } from "next/server";
import { ensureDriveFolder, exchangeDriveCode, storeDriveToken } from "@/lib/google-drive";
import { canUseDrive, requireUserId } from "@/lib/session";

export const runtime = "nodejs";

/** Back from Google's consent screen. The outcome shows on the dashboard as `?drive=`. */
export async function GET(req: NextRequest) {
  const { origin, searchParams } = req.nextUrl;
  const finish = (outcome: "connected" | "cancelled" | "failed") => {
    const res = NextResponse.redirect(`${origin}/dashboard?drive=${outcome}`);
    res.cookies.set("drive_state", "", { path: "/api/drive", maxAge: 0 });
    return res;
  };

  const userId = await requireUserId();
  if (!userId || !(await canUseDrive())) return NextResponse.redirect(`${origin}/dashboard`);

  const state = req.cookies.get("drive_state")?.value;
  if (!state || searchParams.get("state") !== state) return finish("failed");
  const code = searchParams.get("code");
  if (!code) return finish("cancelled");

  try {
    const tokens = await exchangeDriveCode(code, origin);
    if (tokens === "not-granted") return finish("cancelled");
    // Proves Drive works before saying so, and shows the folder straight away.
    await ensureDriveFolder(tokens.accessToken);
    await storeDriveToken(userId, tokens.refreshToken);
    return finish("connected");
  } catch (err) {
    console.error("[drive/callback]", err instanceof Error ? err.message : err);
    return finish("failed");
  }
}
