import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { countUnreadNotifications, getNotifications, getSprints, getEpics, getUsers, getBoardSettings } from "@/lib/data";
import AppLayout from "@/components/AppLayout";
import NotificationsClient from "@/components/NotificationsClient";

export const dynamic = "force-dynamic";

export default async function NotificationsPage() {
  const session = await auth();
  if (!session) redirect("/login");

  // Sprints/epics/users/settings are needed to open the task dialog in place.
  const [notifications, unread, sprints, epics, users, boardSettings] = await Promise.all([
    getNotifications(session.user.name!),
    countUnreadNotifications(session.user.name!),
    getSprints(),
    getEpics(),
    getUsers(),
    getBoardSettings(),
  ]);

  return (
    <AppLayout>
      <NotificationsClient
        initialNotifications={notifications}
        initialUnread={unread}
        me={session.user.name!}
        sprints={sprints}
        epics={epics}
        users={users}
        boardSettings={boardSettings}
      />
    </AppLayout>
  );
}
