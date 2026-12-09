import type { Metadata } from "next";
import "./globals.css";
import Providers from "@/components/Providers";
import { auth } from "@/auth";
import { storedTheme } from "@/lib/user-prefs";

export const metadata: Metadata = {
  title: "VaultBoard",
  description: "Project management for the vault",
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Theme saved on the account wins over this browser's localStorage and is
  // copied into it, so the sidebar toggle starts from the right state.
  const session = await auth();
  const accountTheme = storedTheme(session?.user?.theme);
  return (
    <html lang="en" className="bg-background">
      <head>
        {/* Prevent flash of wrong theme on load */}
        <script dangerouslySetInnerHTML={{ __html:
          `(function(){try{var a=${JSON.stringify(accountTheme)};if(a)localStorage.setItem('theme',a);var t=a||localStorage.getItem('theme');if(t==='light')document.documentElement.classList.add('light');}catch(e){}})()`
        }} />
      </head>
      <body className="bg-background text-ink font-mono antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
