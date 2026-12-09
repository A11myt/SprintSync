import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { db } from "@/lib/db";
import { authConfig } from "@/auth.config";
import { verifyPassword } from "@/lib/auth-helpers";
import { FailureLimiter } from "@/lib/rate-limit";
import { applyUserState } from "@/lib/session-refresh";

// Per-username lock after repeated wrong passwords: 10 failures → blocked
// for the rest of the 15-minute window. In-memory (single instance); kept on
// globalThis so dev hot reloads don't reset it.
const globalForLimiter = globalThis as unknown as { loginLimiter?: FailureLimiter };
const loginLimiter = (globalForLimiter.loginLimiter ??= new FailureLimiter({
  maxFailures: 10,
  windowMs:    15 * 60 * 1000,
}));

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  callbacks: {
    ...authConfig.callbacks,
    // Node runtime only (API routes, server components): reload role and
    // permissions from the DB on every session check, so demotions and
    // deletions take effect immediately instead of at token expiry.
    // The edge middleware keeps using the DB-free callback from auth.config.
    async jwt(params) {
      const token = await authConfig.callbacks!.jwt!(params);
      if (params.user || !token || typeof token.id !== "string") return token;
      try {
        const user = await db.user.findUnique({
          where:  { id: token.id },
          select: { id: true, username: true, role: true, permissions: true, sessionVersion: true,
                    theme: true, startPage: true },
        });
        // null → user deleted or session version bumped (password changed,
        // "sign out everywhere") → NextAuth clears the session cookie
        return applyUserState(token, user);
      } catch (err) {
        // DB unreachable: keep the existing claims rather than logging
        // everyone out; data access fails on its own in that case.
        console.error("[auth] could not refresh session from DB", err);
        return token;
      }
    },
  },
  providers: [
    Credentials({
      credentials: {
        username: { label: "Username", type: "text" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        const username = (credentials?.username as string)?.trim();
        const password = credentials?.password as string;
        if (!username || !password) return null;

        if (loginLimiter.isBlocked(username)) return null;

        const user = await db.user.findUnique({ where: { username } });
        if (!user || !verifyPassword(password, user.passwordSalt, user.passwordHash)) {
          loginLimiter.recordFailure(username);
          return null;
        }
        loginLimiter.reset(username);

        return {
          id: user.id, name: user.username, role: user.role, permissions: user.permissions,
          sessionVersion: user.sessionVersion, theme: user.theme, startPage: user.startPage,
        };
      },
    }),
  ],
});
