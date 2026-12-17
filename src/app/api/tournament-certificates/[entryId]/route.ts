import { db } from "@/server/db";
import { getCurrentUser } from "@/server/auth/session";
import { getTournamentCertificate } from "@/server/services/tournament-certificates";
import { renderTournamentCertificate } from "@/server/certificates/render";

export async function GET(req: Request, ctx: { params: Promise<{ entryId: string }> }) {
  const { entryId } = await ctx.params;
  const cert = await getTournamentCertificate(db, entryId);
  if (!cert) return new Response("Not found", { status: 404 });
  if (!cert.public) {
    const user = await getCurrentUser();
    if (!user || (user.id !== cert.userId && user.role !== "admin")) return new Response("Not found", { status: 404 });
  }
  const q = new URL(req.url).searchParams;
  const download = q.get("download") === "1";
  const scale = download ? 2 : q.get("size") === "thumb" ? 0.5 : 1;
  let png: Buffer;
  try {
    png = await renderTournamentCertificate(cert, scale);
  } catch (e) {
    console.error("[certificates] could not draw tournament certificate", cert.entryId, e);
    return new Response("Could not draw the certificate", { status: 500 });
  }
  return new Response(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      "Content-Length": String(png.length),
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="green-capital-trade-jackpot-certificate-${cert.number}.png"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": cert.public ? "public, max-age=3600" : "private, max-age=86400",
    },
  });
}
