import { isDomainError } from "@/lib/errors";

export type ActionState = { ok?: boolean; error?: string; message?: string };

export const initialState: ActionState = {};

export async function guard(fn: () => Promise<ActionState | void>): Promise<ActionState> {
  try {
    return (await fn()) ?? { ok: true };
  } catch (e) {
    if (isDomainError(e)) return { error: e.message };
    throw e;
  }
}

export function str(fd: FormData, key: string): string {
  const v = fd.get(key);
  return typeof v === "string" ? v : "";
}
