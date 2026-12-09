import type { NextAuthConfig } from "next-auth";

declare module "next-auth" {
  interface Session {
    user: {
      id:          string;
      role:        string;
      permissions: string[];
      /** "dark" | "light" | null (see src/lib/user-prefs.ts) */
      theme?:      string | null;
      /** start page key | null (see src/lib/user-prefs.ts) */
      startPage?:  string | null;
    } & import("next-auth").DefaultSession["user"];
  }
}

const PUBLIC_PATHS = ["/login", "/setup"];
const PUBLIC_PREFIXES = [
  "/api/auth",
  "/api/sync",
  "/api/setup",       // first user creation (only when no users exist)
  "/api/invites/",    // invite acceptance (token in path)
  "/api/calendar/",   // iCal feed (secret token in path)
  "/api/reset/",      // password reset link (secret token in path)
  "/invite/",
  "/reset/",
];

// Edge-safe config: no Node.js modules, no DB calls.
// Used by middleware; the full auth.ts adds the Credentials provider on top.
export const authConfig: NextAuthConfig = {
  session: { strategy: "jwt" },
  secret: process.env.AUTH_SECRET,
  pages: { signIn: "/login" },
  providers: [],
  callbacks: {
    authorized({ auth, request: { nextUrl } }) {
      const { pathname } = nextUrl;

      if (PUBLIC_PATHS.includes(pathname)) return true;
      if (PUBLIC_PREFIXES.some(p => pathname.startsWith(p))) return true;

      // API routes: pass through — middleware handler returns 401
      if (pathname.startsWith("/api/")) return true;

      // Pages: NextAuth redirects to /login if false
      return !!auth;
    },
    jwt({ token, user }) {
      if (user) {
        token.id          = user.id;
        token.role        = (user as any).role        ?? "member";
        token.permissions = (user as any).permissions ?? [];
        token.sv          = (user as any).sessionVersion ?? 0;
        token.theme       = (user as any).theme       ?? null;
        token.startPage   = (user as any).startPage   ?? null;
      }
      return token;
    },
    session({ session, token }) {
      if (token.id)          session.user.id          = token.id          as string;
      if (token.role)        session.user.role        = token.role        as string;
      session.user.permissions = (token.permissions as string[]) ?? [];
      session.user.theme       = (token.theme     as string | null | undefined) ?? null;
      session.user.startPage   = (token.startPage as string | null | undefined) ?? null;
      return session;
    },
  },
};
