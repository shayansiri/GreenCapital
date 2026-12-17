import { afterEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { activity, passwordResets, sessions, users } from "@/server/db/schema";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import { adminResetLink, findResetToken, requestPasswordReset, resetPassword } from "@/server/services/password-reset";

const origin = "https://greencapital.test";
const clock = Date.UTC(2026, 9, 7, 10, 0);
const tokenOf = (link: string | null) => new URL(link ?? "http://x").searchParams.get("token") ?? "";

let seq = 0;
async function makeUser(role: "user" | "admin" = "user") {
  seq++;
  const [u] = await db
    .insert(users)
    .values({ name: `کاربر ${seq}`, email: `u${seq}@reset.test`, passwordHash: await hashPassword("old-password"), role })
    .returning();
  return u;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("password reset", () => {
  it("emails a link only to registered addresses, and not again within two minutes", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const user = await makeUser();
    expect(await requestPasswordReset(db, "nobody@reset.test", { ip: "1.2.3.4", origin }, clock)).toBeNull();
    expect(warn).not.toHaveBeenCalled();

    const link = await requestPasswordReset(db, `  ${user.email.toUpperCase()} `, { ip: "1.2.3.4", origin }, clock);
    expect(link).toMatch(/^https:\/\/greencapital\.test\/reset-password\?token=[\w-]{40,}$/);
    expect(warn).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0][0])).toContain(link!);
    const [row] = await db.select().from(passwordResets).where(eq(passwordResets.userId, user.id));
    expect(row).toMatchObject({ requestedIp: "1.2.3.4", usedAt: null, createdBy: null });
    expect(row.tokenHash).not.toBe(tokenOf(link));

    expect(await requestPasswordReset(db, user.email, { ip: "1.2.3.4", origin }, clock + 60_000)).toBeNull();
    expect(await requestPasswordReset(db, user.email, { ip: "1.2.3.4", origin }, clock + 3 * 60_000)).not.toBeNull();
  });

  it("sets the new password once, signs the user out everywhere and retires every open link", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const user = await makeUser();
    const first = tokenOf(await requestPasswordReset(db, user.email, { origin }, clock));
    const second = tokenOf(await requestPasswordReset(db, user.email, { origin }, clock + 5 * 60_000));
    await db.insert(sessions).values({ id: `s-${user.id}`, userId: user.id, expiresAt: new Date(clock + 86_400_000) });

    expect(await findResetToken(db, second, clock + 6 * 60_000)).toMatchObject({ userId: user.id, email: user.email });
    await expect(resetPassword(db, second, "short", clock + 6 * 60_000)).rejects.toThrow("۸ کاراکتر");
    expect(await resetPassword(db, second, "new-password-1", clock + 6 * 60_000)).toBe(user.email);

    const [after] = await db.select().from(users).where(eq(users.id, user.id));
    expect(await verifyPassword("new-password-1", after.passwordHash)).toBe(true);
    expect(await db.select().from(sessions).where(eq(sessions.userId, user.id))).toEqual([]);

    await expect(resetPassword(db, second, "another-password", clock + 7 * 60_000)).rejects.toThrow("نامعتبر");
    expect(await findResetToken(db, first, clock + 7 * 60_000)).toBeNull();
    const [log] = await db.select().from(activity).where(eq(activity.action, "password_reset.done"));
    expect(log).toMatchObject({ actorId: user.id, entityId: user.id });
  });

  it("refuses expired and made-up links", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const user = await makeUser();
    const token = tokenOf(await requestPasswordReset(db, user.email, { origin }, clock));
    await expect(resetPassword(db, token, "new-password-1", clock + 61 * 60_000)).rejects.toThrow("منقضی");
    await expect(resetPassword(db, "made-up", "new-password-1", clock)).rejects.toThrow("نامعتبر");
    await expect(resetPassword(db, "", "new-password-1", clock)).rejects.toThrow("نامعتبر");
    const [still] = await db.select().from(users).where(eq(users.id, user.id));
    expect(await verifyPassword("old-password", still.passwordHash)).toBe(true);
  });

  it("lets an admin make a link to hand over, without sending an email", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const admin = await makeUser("admin");
    const user = await makeUser();
    const link = await adminResetLink(db, admin.id, user.id, origin, clock);
    expect(warn).not.toHaveBeenCalled();
    const [row] = await db.select().from(passwordResets).where(eq(passwordResets.userId, user.id));
    expect(row).toMatchObject({ createdBy: admin.id });
    expect(await resetPassword(db, tokenOf(link), "from-the-admin", clock + 10 * 60_000)).toBe(user.email);
    await expect(adminResetLink(db, admin.id, "no-such-user", origin, clock)).rejects.toThrow("پیدا نشد");
  });
});
