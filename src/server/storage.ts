import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { UPLOAD_LIMITS } from "@/config/business";
import { DomainError } from "@/lib/errors";

function uploadDir() {
  return path.resolve(/*turbopackIgnore: true*/ process.env.UPLOAD_DIR ?? "./storage/uploads");
}

export type StoredFile = { fileName: string; mimeType: string; size: number; storageKey: string };

const EXT: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "application/pdf": ".pdf",
};

export function filesFromForm(formData: FormData, field = "files"): File[] {
  return formData
    .getAll(field)
    .filter((v): v is File => typeof v === "object" && v !== null && "size" in v && (v as File).size > 0);
}

export function validateFiles(files: File[]) {
  if (files.length > UPLOAD_LIMITS.maxFiles) {
    throw new DomainError(`حداکثر ${UPLOAD_LIMITS.maxFiles} فایل قابل ارسال است.`);
  }
  for (const f of files) {
    if (!UPLOAD_LIMITS.mimeTypes.includes(f.type)) {
      throw new DomainError(`فرمت فایل «${f.name}» مجاز نیست. فقط JPG، PNG، WEBP و PDF پذیرفته می‌شود.`);
    }
    if (f.size > UPLOAD_LIMITS.maxBytes) {
      throw new DomainError(`حجم فایل «${f.name}» بیشتر از ۵ مگابایت است.`);
    }
  }
}

export async function storeFiles(files: File[]): Promise<StoredFile[]> {
  validateFiles(files);
  if (files.length === 0) return [];
  const dir = uploadDir();
  await mkdir(/*turbopackIgnore: true*/ dir, { recursive: true });
  const stored: StoredFile[] = [];
  for (const f of files) {
    const storageKey = randomBytes(16).toString("hex") + (EXT[f.type] ?? "");
    await writeFile(path.join(/*turbopackIgnore: true*/ dir, storageKey), Buffer.from(await f.arrayBuffer()));
    stored.push({ fileName: f.name.slice(0, 200), mimeType: f.type, size: f.size, storageKey });
  }
  return stored;
}

export async function readStoredFile(storageKey: string): Promise<Buffer> {
  if (!/^[a-f0-9]{32}(\.[a-z]+)?$/.test(storageKey)) throw new Error("Invalid storage key");
  return readFile(path.join(/*turbopackIgnore: true*/ uploadDir(), storageKey));
}
