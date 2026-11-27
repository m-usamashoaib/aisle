import "server-only";
import { cookies } from "next/headers";

const COOKIE = "aisle_visitor";

/**
 * Anonymous visitor id kept in an httpOnly cookie. Each visitor gets their own copy of the demo store,
 * so one visitor's returns and chats never show up for another.
 */
export async function visitorId(): Promise<string> {
  const jar = await cookies();
  const existing = jar.get(COOKIE)?.value;
  if (existing && /^[0-9a-f-]{36}$/.test(existing)) return existing;
  const id = crypto.randomUUID();
  jar.set(COOKIE, id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return id;
}
