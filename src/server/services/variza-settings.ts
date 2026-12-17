import { decryptSecret } from "@/server/crypto";
import type { SiteSettings } from "./site-settings";

export const VARIZA_LABEL = "کارت به کارت (تأیید خودکار)";

export function varizaKeys(s: SiteSettings) {
  const read = (env: string | undefined, enc: string | null | undefined) => env?.trim() || (enc ? decryptSecret(enc) : "") || "";
  return { apiKey: read(process.env.VARIZA_API_KEY, s.variza?.apiKeyEnc), secret: read(process.env.VARIZA_WEBHOOK_SECRET, s.variza?.secretEnc) };
}

export function varizaCredentials(s: SiteSettings) {
  const v = s.variza;
  if (!v?.enabled || !(s.payments.tomanPerUsd > 0)) return null;
  const keys = varizaKeys(s);
  return keys.apiKey && keys.secret ? { ...keys, ...v, tomanPerUsd: s.payments.tomanPerUsd } : null;
}
