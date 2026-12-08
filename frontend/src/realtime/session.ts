/** Who we are on the wire. Auth (`/auth/login`, `/auth/pair`) lands with Lane I; until then a demo identity. */
export type Session = { token: string | null; userId: string; room: string };

const KEY = "musika-auth";

export function getSession(): Session {
  if (typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem(KEY);
      if (raw) {
        const v = JSON.parse(raw) as { token?: string; user?: { id?: string }; room?: string };
        const userId = v.user?.id ?? "u_demo";
        return { token: v.token ?? null, userId, room: v.room ?? `user:${userId}` };
      }
    } catch {
      /* ignore */
    }
  }
  return { token: null, userId: "u_demo", room: "user:u_demo" };
}

export function authHeaders(): Record<string, string> {
  const { token } = getSession();
  return token ? { Authorization: `Bearer ${token}` } : {};
}
