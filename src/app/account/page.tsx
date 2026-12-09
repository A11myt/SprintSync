import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { getBoardSettings } from "@/lib/data";
import { storedMutedKinds } from "@/lib/notification-prefs";
import { NOTIFICATION_KINDS } from "@/lib/notifications";
import { storedStartPage, storedTheme } from "@/lib/user-prefs";
import AppLayout from "@/components/AppLayout";
import AccountClient from "@/components/AccountClient";

export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const session = await auth();
  if (!session) redirect("/login");

  const [user, boardSettings] = await Promise.all([
    db.user.findUnique({
      where:  { id: session.user.id },
      select: { username: true, role: true, permissions: true, createdAt: true,
                mutedNotifications: true, remindDueTomorrow: true,
                theme: true, startPage: true },
    }),
    getBoardSettings(),
  ]);
  if (!user) redirect("/login");
  const muted = storedMutedKinds(user.mutedNotifications);

  return (
    <AppLayout>
      <AccountClient
        username={user.username}
        role={user.role}
        permissions={user.permissions}
        createdAt={user.createdAt.toISOString()}
        initialMuted={NOTIFICATION_KINDS.filter(k => muted.has(k))}
        initialDueTomorrow={user.remindDueTomorrow}
        dueRemindersEnabled={boardSettings.dueReminders}
        initialTheme={storedTheme(user.theme)}
        initialStartPage={storedStartPage(user.startPage)}
      />
    </AppLayout>
  );
}
