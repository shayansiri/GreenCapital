import { describe, expect, it, vi } from "vitest";
import { db } from "@/server/db";
import { loginEvents, users } from "@/server/db/schema";
import { lastLogins, listLogins, recordLogin, sharedIpUsers } from "@/server/services/logins";

let seq = 0;
async function makeUser() {
  seq++;
  const [u] = await db.insert(users).values({ name: `u${seq}`, email: `u${seq}@logins.test`, passwordHash: "x" }).returning();
  return u;
}
const chrome = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/129.0.0.0 Safari/537.36";
const at = (minute: number) => new Date(Date.UTC(2026, 9, 7, 10, minute));

describe("sign-in history", () => {
  it("lists a user's sign-ins newest first and spots other users on the same IP", async () => {
    const [sara, reza, ali] = [await makeUser(), await makeUser(), await makeUser()];
    await recordLogin(db, { userId: sara.id, kind: "register", ip: "5.120.33.7", userAgent: chrome });
    await db.insert(loginEvents).values([
      { userId: sara.id, kind: "site", ip: "5.120.33.7", userAgent: chrome, createdAt: at(1) },
      { userId: sara.id, kind: "platform", ip: "2.180.4.11", userAgent: null, createdAt: at(2) },
      { userId: reza.id, kind: "site", ip: "2.180.4.11", userAgent: chrome, createdAt: at(3) },
      { userId: reza.id, kind: "site", ip: "2.180.4.11", userAgent: chrome, createdAt: at(4) },
      { userId: ali.id, kind: "site", ip: "91.98.1.1", userAgent: chrome, createdAt: at(5) },
    ]);

    const history = await listLogins(db, sara.id);
    expect(history.map((l) => l.kind)).toEqual(["register", "platform", "site"]);
    expect(history[0]).toMatchObject({ ip: "5.120.33.7", userAgent: chrome, accountLogin: null });

    expect(await sharedIpUsers(db, sara.id)).toEqual([{ userId: reza.id, name: reza.name, email: reza.email, ips: ["2.180.4.11"] }]);
    expect(await sharedIpUsers(db, ali.id)).toEqual([]);

    const last = await lastLogins(db, [reza.id, ali.id, sara.id]);
    expect(last.get(reza.id)?.createdAt).toEqual(at(4));
    expect(last.get(ali.id)?.ip).toBe("91.98.1.1");
    expect((await lastLogins(db, [])).size).toBe(0);
  });

  it("never stops a sign-in when it cannot be recorded", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(recordLogin(db, { userId: "no-such-user", kind: "site", ip: null, userAgent: null })).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledOnce();
    error.mockRestore();
  });
});
