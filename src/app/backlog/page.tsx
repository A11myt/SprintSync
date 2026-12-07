import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { canDelete } from "@/lib/permissions";
import { getDependencyEdges, getTasks, getSprints, getEpics, getUsers, getBoardSettings, getSprintReports } from "@/lib/data";
import AppLayout from "@/components/AppLayout";
import BacklogClient from "@/components/BacklogClient";

export default async function BacklogPage() {
  const session = await auth();
  if (!session) redirect("/login");

  const [tasks, sprints, epics, users, boardSettings, reports, dependencies] = await Promise.all([
    getTasks(),
    getSprints(),
    getEpics(),
    getUsers(),
    getBoardSettings(),
    getSprintReports(),
    getDependencyEdges(),
  ]);

  return (
    <AppLayout>
      <BacklogClient
        initialTasks={tasks}
        sprints={sprints}
        epics={epics}
        users={users}
        boardSettings={boardSettings}
        dependencies={dependencies}
        reports={reports}
        canArchive={canDelete(session.user)}
        currentUser={session.user?.name ?? undefined}
      />
    </AppLayout>
  );
}
