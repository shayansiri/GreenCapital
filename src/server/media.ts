import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { DomainError } from "@/lib/errors";
import { faNum } from "@/lib/format";
import { MEDIA_MAX_BYTES, MEDIA_TYPES, MEDIA_TYPES_FA } from "@/lib/announcements";


function mediaDir() {
  return path.join(path.resolve(/*turbopackIgnore: true*/ process.env.UPLOAD_DIR ?? "./storage/uploads"), "media");
}

const KEY = /^[a-f0-9]{32}$/;
const filePath = (storageKey: string) => {
  if (!KEY.test(storageKey)) throw new Error("Invalid storage key");
  return path.join(/*turbopackIgnore: true*/ mediaDir(), storageKey);
};

export class TooLarge extends DomainError {}

export async function saveUpload(body: ReadableStream<Uint8Array> | null, mimeRaw: string, declaredSize: number) {
  const mimeType = mimeRaw.split(";")[0].trim().toLowerCase();
  const kind = MEDIA_TYPES[mimeType];
  if (!kind) throw new DomainError(`فقط ${MEDIA_TYPES_FA} پذیرفته می‌شود.`);
  const max = MEDIA_MAX_BYTES[kind];
  const tooBig = () => new TooLarge(`حداکثر حجم ${kind === "image" ? "تصویر" : "ویدیو"} ${faNum(max / 1024 / 1024)} مگابایت است.`);
  if (declaredSize > max) throw tooBig();
  if (!body) throw new DomainError("فایل خالی است.");

  await mkdir(/*turbopackIgnore: true*/ mediaDir(), { recursive: true });
  const storageKey = randomBytes(16).toString("hex");
  const target = filePath(storageKey);
  const partial = `${target}.part`;
  let size = 0;
  const counter = new Transform({
    transform(chunk: Buffer, _enc, done) {
      size += chunk.length;
      done(size > max ? tooBig() : null, chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(body as WebReadableStream<Uint8Array>), counter, createWriteStream(partial));
  } catch (e) {
    await rm(partial, { force: true });
    throw e instanceof DomainError ? e : new DomainError("بارگذاری فایل کامل نشد؛ دوباره تلاش کنید.");
  }
  if (size === 0) {
    await rm(partial, { force: true });
    throw new DomainError("فایل خالی است.");
  }
  await rename(partial, target);
  return { kind, mimeType, size, storageKey };
}

export async function removeStoredMedia(storageKey: string) {
  await rm(filePath(storageKey), { force: true });
}

export async function mediaResponse(file: { storageKey: string; mimeType: string }, rangeHeader: string | null): Promise<Response> {
  let size: number;
  try {
    size = (await stat(filePath(file.storageKey))).size;
  } catch {
    return new Response("Not found", { status: 404 });
  }
  const headers: Record<string, string> = {
    "Content-Type": file.mimeType,
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=31536000, immutable",
    "Content-Disposition": "inline",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'",
  };
  let start = 0;
  let end = size - 1;
  let status = 200;
  const m = rangeHeader?.match(/^bytes=(\d*)-(\d*)$/);
  if (m && (m[1] || m[2])) {
    if (m[1]) {
      start = Number(m[1]);
      end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    } else {
      start = Math.max(0, size - Number(m[2]));
    }
    if (start > end || start >= size) {
      return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    }
    status = 206;
    headers["Content-Range"] = `bytes ${start}-${end}/${size}`;
  }
  headers["Content-Length"] = String(end - start + 1);
  const stream = Readable.toWeb(createReadStream(filePath(file.storageKey), { start, end })) as unknown as ReadableStream<Uint8Array>;
  return new Response(stream, { status, headers });
}
