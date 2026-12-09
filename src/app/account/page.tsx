import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import AppLayout from "@/components/AppLayout";
import AccountClient from "@/components/AccountClient";

export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const session = await auth();
  if (!session) redirect("/login");

  const user = await db.user.findUnique({
    where:  { id: session.user.id },
    select: { username: true, role: true, permissions: true, createdAt: true },
  });
  if (!user) redirect("/login");

  return (
    <AppLayout>
      <AccountClient
        username={user.username}
        role={user.role}
        permissions={user.permissions}
        createdAt={user.createdAt.toISOString()}
      />
    </AppLayout>
  );
}
