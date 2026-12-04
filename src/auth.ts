import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { db } from "@/lib/db";
import { authConfig } from "@/auth.config";
import { verifyPassword } from "@/lib/auth-helpers";
import { FailureLimiter } from "@/lib/rate-limit";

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

        return { id: user.id, name: user.username, role: user.role, permissions: user.permissions };
      },
    }),
  ],
});
