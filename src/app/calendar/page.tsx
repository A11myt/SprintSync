import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { getTasks, getSprints, getEpics, getUsers, getBoardSettings } from "@/lib/data";
import { isMonth } from "@/lib/calendar";
import AppLayout from "@/components/AppLayout";
import CalendarClient from "@/components/CalendarClient";

export const dynamic = "force-dynamic";

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const session = await auth();
  if (!session) redirect("/login");

  const { month } = await searchParams;
  const [tasks, sprints, epics, users, boardSettings] = await Promise.all([
    getTasks(),
    getSprints(),
    getEpics(),
    getUsers(),
    getBoardSettings(),
  ]);

  return (
    <AppLayout>
      <CalendarClient
        initialTasks={tasks}
        sprints={sprints}
        epics={epics}
        users={users}
        boardSettings={boardSettings}
        initialMonth={isMonth(month) ? month : undefined}
        currentUser={session.user?.name ?? undefined}
      />
    </AppLayout>
  );
}
