import { db } from "@/server/db";
import { getCurrentUser } from "@/server/auth/session";
import { getCertificate } from "@/server/services/certificates";
import { renderCertificate } from "@/server/certificates/render";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const { id } = await ctx.params;
  const cert = await getCertificate(db, id);
  if (!cert || (cert.userId !== user.id && user.role !== "admin")) return new Response("Not found", { status: 404 });

  const download = new URL(req.url).searchParams.get("download") === "1";
  let png: Buffer;
  try {
    png = await renderCertificate(cert, download ? 2 : 1);
  } catch (e) {
    console.error("[certificates] could not draw", cert.id, e);
    return new Response("Could not draw the certificate", { status: 500 });
  }
  const file = `green-capital-${cert.kind === "challenge" ? "challenge" : "payout"}-certificate-${cert.number}.png`;
  return new Response(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      "Content-Length": String(png.length),
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${file}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=86400",
    },
  });
}
