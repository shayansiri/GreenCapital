import { NextResponse, type NextRequest } from "next/server";
import { REFERRAL_COOKIE, REFERRAL_COOKIE_DAYS } from "@/lib/referral";
import { normalizeCode } from "@/server/services/referrals";

export async function GET(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const code = normalizeCode((await params).code);
  const res = NextResponse.redirect(new URL(code ? `/register?ref=${code}` : "/register", req.url));
  if (code) {
    res.cookies.set(REFERRAL_COOKIE, code, { maxAge: REFERRAL_COOKIE_DAYS * 86_400, httpOnly: true, sameSite: "lax", path: "/", secure: req.nextUrl.protocol === "https:" });
  }
  return res;
}
