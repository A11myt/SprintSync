import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { getArchivedTasks, getSprints, getEpics } from "@/lib/data";
import AppLayout from "@/components/AppLayout";
import ArchiveClient from "@/components/ArchiveClient";

export default async function ArchivePage() {
  const session = await auth();
  if (!session) redirect("/login");

  const [tasks, sprints, epics] = await Promise.all([
    getArchivedTasks(),
    getSprints(),
    getEpics(),
  ]);
  const canRestore =
    session.user.role === "admin" ||
    (session.user.permissions?.includes("canDelete") ?? false);

  return (
    <AppLayout>
      <ArchiveClient initialTasks={tasks} sprints={sprints} epics={epics} canRestore={canRestore} />
    </AppLayout>
  );
}
