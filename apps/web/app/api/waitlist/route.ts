import { NextResponse } from "next/server";

export const runtime = "nodejs";

// Retired Dec 2026. Sign-ups have been open since Nov 2026 and nothing links to
// the old waitlist form, so the only callers left were bots posting junk rows.
// Answer with 410 and point anyone real at the sign-in page. Past rows in the
// `waitlist` collection stay for the admin page and approve-waitlist.mjs.
const GONE = {
  error: "The waitlist has closed. Anyone can sign up now.",
  signUp: "https://my.dailyscribe.ca/start?ref=waitlist",
};

export function POST() {
  return NextResponse.json(GONE, { status: 410 });
}
