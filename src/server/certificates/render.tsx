import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import type { Certificate } from "@/server/db/schema";
import {
  CERT_DESIGN_VERSION,
  CERT_FIELDS,
  CERT_H,
  CERT_THEME,
  CERT_TYPE,
  CERT_W,
  CERT_X,
  TOURNAMENT_CERT_DESIGN_VERSION,
  TOURNAMENT_CERT_FIELDS,
  TOURNAMENT_CERT_THEME,
} from "@/lib/certificate-design";
import { certificateText } from "@/server/services/certificates";
import { tournamentCertificateText, type TournamentCertificate } from "@/server/services/tournament-certificates";


type Scale = 0.5 | 1 | 2;

const ASSETS = () => path.resolve(/*turbopackIgnore: true*/ "assets/certificates");
const CACHE = () => path.resolve(/*turbopackIgnore: true*/ process.env.UPLOAD_DIR ?? "./storage/uploads", "certificates");

const g = globalThis as unknown as { __certAssets?: Promise<Assets> };
type Assets = {
  art: Record<Certificate["kind"] | "tournament", string>;
  fonts: { name: string; data: Buffer; weight: 400 | 500 | 600 | 700; style: "normal" | "italic" }[];
};

function assets(): Promise<Assets> {
  g.__certAssets ??= (async (): Promise<Assets> => {
    const dir = ASSETS();
    const png = async (kind: string) => `data:image/png;base64,${(await readFile(path.join(dir, `${kind}.png`))).toString("base64")}`;
    const font = async (file: string) => readFile(path.join(dir, "fonts", file));
    const [challenge, payout, tournament, vibes, cinzel, cormorant, m500, m600, m700] = await Promise.all([
      png("challenge"),
      png("payout"),
      png("tournament"),
      font("GreatVibes-Regular.ttf"),
      font("Cinzel-Bold.ttf"),
      font("CormorantGaramond-MediumItalic.ttf"),
      font("Montserrat-Medium.ttf"),
      font("Montserrat-SemiBold.ttf"),
      font("Montserrat-Bold.ttf"),
    ]);
    return {
      art: { challenge, payout, tournament },
      fonts: [
        { name: "Great Vibes", data: vibes, weight: 400, style: "normal" },
        { name: "Cinzel", data: cinzel, weight: 700, style: "normal" },
        { name: "Cormorant Garamond", data: cormorant, weight: 500, style: "italic" },
        { name: "Montserrat", data: m500, weight: 500, style: "normal" },
        { name: "Montserrat", data: m600, weight: 600, style: "normal" },
        { name: "Montserrat", data: m700, weight: 700, style: "normal" },
      ],
    };
  })().catch((e) => {
    g.__certAssets = undefined;
    throw e;
  });
  return g.__certAssets!;
}

function nameSize(name: string, size: number, maxWidth: number) {
  const estimate = name.length * 0.48 * size;
  return estimate > maxWidth ? Math.floor(maxWidth / (name.length * 0.48)) : size;
}

function amountSize(amount: string, size: number, maxWidth = 980) {
  const estimate = amount.length * 0.56 * size;
  return estimate > maxWidth ? Math.floor(maxWidth / (amount.length * 0.56)) : size;
}

function picture(c: Certificate, art: string, s: Scale) {
  const t = CERT_THEME[c.kind];
  const text = certificateText(c);
  const px = (n: number) => n * s;
  const ty = CERT_TYPE;
  const at = (left: number, top: number) => ({ position: "absolute" as const, left: px(left), top: px(top), display: "flex" as const });
  const gradientText = (stops: string[]) => ({
    backgroundImage: `linear-gradient(90deg, ${stops.join(", ")})`,
    backgroundClip: "text" as const,
    color: "transparent",
  });
  const F = CERT_FIELDS[c.kind];
  const name = F.name;
  const size = nameSize(text.name, name.size, name.maxWidth);
  const nameTop = name.top + (name.size - size) * ty.name.lineHeight * 0.78;
  const room = { top: Math.round(size * 0.45), side: Math.round(size * 0.3), bottom: Math.round(size * 0.3) };

  return (
    <div style={{ width: px(CERT_W), height: px(CERT_H), display: "flex", position: "relative" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={art} width={px(CERT_W)} height={px(CERT_H)} style={{ position: "absolute", left: 0, top: 0 }} alt="" />

      {"amount" in F ? (
        <div
          style={{
            ...at(CERT_X, F.amount.top + (F.amount.size - amountSize(text.amount, F.amount.size))),
            fontFamily: ty.amount.family,
            fontWeight: ty.amount.weight,
            fontSize: px(amountSize(text.amount, F.amount.size)),
            lineHeight: `${px(ty.amount.lineHeight)}px`,
            letterSpacing: px(ty.amount.letterSpacing),
            color: "#FFFFFF",
            textShadow: `0 0 ${px(30)}px rgba(233, 196, 106, 0.5)`,
            whiteSpace: "nowrap",
          }}
        >
          {text.amount}
        </div>
      ) : null}

      <div
        style={{
          ...at(CERT_X - room.side, nameTop - room.top),
          fontFamily: ty.name.family,
          fontSize: px(size),
          lineHeight: ty.name.lineHeight,
          whiteSpace: "nowrap",
          padding: `${px(room.top)}px ${px(room.side)}px ${px(room.bottom)}px ${px(room.side)}px`,
          ...gradientText(t.name),
        }}
      >
        {text.name}
      </div>

      {"accountChip" in F ? (
        <div
          style={{
            ...at(CERT_X, F.accountChip.top),
            alignItems: "center",
            gap: px(14),
            padding: `${px(11)}px ${px(22)}px`,
            borderRadius: px(6),
            backgroundColor: `${t.accent}14`,
            border: `${px(1.2)}px solid ${t.accent}80`,
          }}
        >
          <span
            style={{
              fontFamily: ty.chipLabel.family,
              fontWeight: ty.chipLabel.weight,
              fontSize: px(ty.chipLabel.size),
              letterSpacing: px(ty.chipLabel.letterSpacing),
              lineHeight: `${px(ty.chipLabel.lineHeight)}px`,
              textTransform: "uppercase",
              color: t.accent,
            }}
          >
            Funded account
          </span>
          <span
            style={{
              fontFamily: ty.chipValue.family,
              fontWeight: ty.chipValue.weight,
              fontSize: px(ty.chipValue.size),
              letterSpacing: px(ty.chipValue.letterSpacing),
              lineHeight: `${px(ty.chipValue.lineHeight)}px`,
              color: t.ink,
            }}
          >
            {text.accountSize}
          </span>
        </div>
      ) : null}

      <div
        style={{
          ...at(CERT_X, F.date.top),
          fontFamily: ty.date.family,
          fontWeight: ty.date.weight,
          fontSize: px(ty.date.size),
          letterSpacing: px(ty.date.letterSpacing),
          lineHeight: `${px(ty.date.lineHeight)}px`,
          color: t.ink,
        }}
      >
        {text.date}
      </div>

      <div
        style={{
          position: "absolute",
          right: px(CERT_W - F.number.right),
          top: px(F.number.top),
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-end",
          gap: px(6),
        }}
      >
        <span
          style={{
            fontFamily: ty.numberLabel.family,
            fontWeight: ty.numberLabel.weight,
            fontSize: px(ty.numberLabel.size),
            letterSpacing: px(ty.numberLabel.letterSpacing),
            lineHeight: `${px(ty.numberLabel.lineHeight)}px`,
            textTransform: "uppercase",
            color: t.muted,
          }}
        >
          Certificate No.
        </span>
        <span
          style={{
            fontFamily: ty.numberValue.family,
            fontWeight: ty.numberValue.weight,
            fontSize: px(ty.numberValue.size),
            letterSpacing: px(ty.numberValue.letterSpacing),
            lineHeight: `${px(ty.numberValue.lineHeight)}px`,
            color: t.ink,
          }}
        >
          {text.number}
        </span>
      </div>
    </div>
  );
}

function tournamentPicture(c: TournamentCertificate, art: string, s: Scale) {
  const t = TOURNAMENT_CERT_THEME;
  const F = TOURNAMENT_CERT_FIELDS;
  const ty = CERT_TYPE;
  const text = tournamentCertificateText(c);
  const px = (n: number) => n * s;
  const at = (left: number, top: number) => ({ position: "absolute" as const, left: px(left), top: px(top), display: "flex" as const });
  const size = nameSize(text.name, F.name.size, F.name.maxWidth);
  const nameTop = F.name.top + (F.name.size - size) * ty.name.lineHeight * 0.78;
  const room = { top: Math.round(size * 0.45), side: Math.round(size * 0.3), bottom: Math.round(size * 0.3) };
  const chip = (label: string, value: string) => (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: px(14),
        padding: `${px(11)}px ${px(22)}px`,
        borderRadius: px(6),
        backgroundColor: `${t.accent}14`,
        border: `${px(1.2)}px solid ${t.accent}80`,
      }}
    >
      <span
        style={{
          fontFamily: ty.chipLabel.family,
          fontWeight: ty.chipLabel.weight,
          fontSize: px(ty.chipLabel.size),
          letterSpacing: px(ty.chipLabel.letterSpacing),
          lineHeight: `${px(ty.chipLabel.lineHeight)}px`,
          textTransform: "uppercase",
          color: t.accent,
        }}
      >
        {label}
      </span>
      <span
        style={{
          fontFamily: ty.chipValue.family,
          fontWeight: ty.chipValue.weight,
          fontSize: px(ty.chipValue.size),
          letterSpacing: px(ty.chipValue.letterSpacing),
          lineHeight: `${px(ty.chipValue.lineHeight)}px`,
          color: t.ink,
        }}
      >
        {value}
      </span>
    </div>
  );

  return (
    <div style={{ width: px(CERT_W), height: px(CERT_H), display: "flex", position: "relative" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={art} width={px(CERT_W)} height={px(CERT_H)} style={{ position: "absolute", left: 0, top: 0 }} alt="" />

      <div
        style={{
          ...at(CERT_X, F.place.top),
          fontFamily: "Cinzel",
          fontWeight: 700,
          fontSize: px(F.place.size),
          letterSpacing: px(3),
          color: "#FFFFFF",
          textShadow: `0 0 ${px(26)}px rgba(233, 196, 106, 0.55)`,
          whiteSpace: "nowrap",
        }}
      >
        {text.place}
      </div>

      <div
        style={{
          ...at(CERT_X - room.side, nameTop - room.top),
          fontFamily: ty.name.family,
          fontSize: px(size),
          lineHeight: ty.name.lineHeight,
          whiteSpace: "nowrap",
          padding: `${px(room.top)}px ${px(room.side)}px ${px(room.bottom)}px ${px(room.side)}px`,
          backgroundImage: `linear-gradient(90deg, ${t.name.join(", ")})`,
          backgroundClip: "text",
          color: "transparent",
        }}
      >
        {text.name}
      </div>

      <div
        style={{
          ...at(CERT_X, F.body.top),
          width: px(F.body.width),
          fontFamily: "Cormorant Garamond",
          fontStyle: "italic",
          fontWeight: 500,
          fontSize: px(F.body.size),
          lineHeight: `${px(F.body.lineHeight)}px`,
          color: t.body,
        }}
      >
        {text.body}
      </div>

      <div style={{ ...at(CERT_X, F.chips.top), gap: px(14) }}>
        {text.prize ? chip(text.prizeLabel, text.prize) : null}
        {chip("Tournament", text.period)}
      </div>

      <div
        style={{
          ...at(CERT_X, F.date.top),
          fontFamily: ty.date.family,
          fontWeight: ty.date.weight,
          fontSize: px(ty.date.size),
          letterSpacing: px(ty.date.letterSpacing),
          lineHeight: `${px(ty.date.lineHeight)}px`,
          color: t.ink,
        }}
      >
        {text.date}
      </div>

      <div
        style={{
          position: "absolute",
          right: px(CERT_W - F.number.right),
          top: px(F.number.top),
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-end",
          gap: px(6),
        }}
      >
        <span
          style={{
            fontFamily: ty.numberLabel.family,
            fontWeight: ty.numberLabel.weight,
            fontSize: px(ty.numberLabel.size),
            letterSpacing: px(ty.numberLabel.letterSpacing),
            lineHeight: `${px(ty.numberLabel.lineHeight)}px`,
            textTransform: "uppercase",
            color: t.muted,
          }}
        >
          Certificate No.
        </span>
        <span
          style={{
            fontFamily: ty.numberValue.family,
            fontWeight: ty.numberValue.weight,
            fontSize: px(ty.numberValue.size),
            letterSpacing: px(ty.numberValue.letterSpacing),
            lineHeight: `${px(ty.numberValue.lineHeight)}px`,
            color: t.ink,
          }}
        >
          {text.number}
        </span>
      </div>
    </div>
  );
}

export async function renderTournamentCertificate(c: TournamentCertificate, scale: Scale): Promise<Buffer> {
  const file = path.join(CACHE(), `tj-${c.entryId}-v${c.version}-d${TOURNAMENT_CERT_DESIGN_VERSION}@${scale}x.png`);
  try {
    return await readFile(file);
  } catch {
  }
  const a = await assets();
  const res = new ImageResponse(tournamentPicture(c, a.art.tournament, scale), { width: CERT_W * scale, height: CERT_H * scale, fonts: a.fonts });
  const png = Buffer.from(await res.arrayBuffer());
  await mkdir(CACHE(), { recursive: true });
  await writeFile(file, png).catch((e) => console.error("[certificates] could not keep", file, e));
  return png;
}

export async function renderCertificate(c: Certificate, scale: Scale): Promise<Buffer> {
  const file = path.join(CACHE(), `${c.id}-v${c.version}-d${CERT_DESIGN_VERSION}@${scale}x.png`);
  try {
    return await readFile(file);
  } catch {
  }
  const a = await assets();
  const res = new ImageResponse(picture(c, a.art[c.kind], scale), { width: CERT_W * scale, height: CERT_H * scale, fonts: a.fonts });
  const png = Buffer.from(await res.arrayBuffer());
  await mkdir(CACHE(), { recursive: true });
  await writeFile(file, png).catch((e) => console.error("[certificates] could not keep", file, e));
  return png;
}
