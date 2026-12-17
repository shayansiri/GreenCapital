import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const DEV_FALLBACK = "sabzineh-dev-only-secret";
let warned = false;

function key(): Buffer {
  let secret = process.env.CREDENTIALS_SECRET;
  if (!secret || secret === "change-me") {
    if (process.env.NODE_ENV === "production") {
      throw new Error("CREDENTIALS_SECRET must be set in production");
    }
    if (!warned) {
      console.warn("[sabzineh] CREDENTIALS_SECRET is not set; using an insecure development key.");
      warned = true;
    }
    secret = DEV_FALLBACK;
  }
  return createHash("sha256").update(secret).digest();
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ["v1", iv.toString("base64url"), tag.toString("base64url"), data.toString("base64url")].join(".");
}

export function decryptSecret(payload: string): string {
  const [version, iv, tag, data] = payload.split(".");
  if (version !== "v1" || !iv || !tag || !data) throw new Error("Unsupported secret format");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function signValue(value: string): string {
  return createHmac("sha256", key()).update(value, "utf8").digest("base64url");
}

export function checkSignedValue(value: string, tag: string): boolean {
  const want = Buffer.from(signValue(value));
  const got = Buffer.from(tag);
  return want.length === got.length && timingSafeEqual(want, got);
}
