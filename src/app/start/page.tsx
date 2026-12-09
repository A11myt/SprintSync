import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { startPath } from "@/lib/user-prefs";

export const dynamic = "force-dynamic";

/** Landing target after login: forwards to the personal start page (/account). */
export default async function StartPage() {
  const session = await auth();
  if (!session) redirect("/login");
  redirect(startPath(session.user.startPage));
}
