import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { auth } from "@/auth";
import { isAppEntry, startPath } from "@/lib/user-prefs";
import { getTasks, getSprints, getEpics, getActiveSprint, getUsers, getSprintBurndown } from "@/lib/data";
import AppLayout from "@/components/AppLayout";
import DashboardClient from "@/components/DashboardClient";

export default async function DashboardPage() {
  const session = await auth();
  if (!session) redirect("/login");

  // Opening the app at "/" (bookmark, home-screen icon) lands on the personal
  // start page; the in-app "Dashboard" link still shows the dashboard.
  const target = startPath(session.user.startPage);
  if (target !== "/") {
    const h = await headers();
    if (isAppEntry({ rsc: h.get("rsc"), referer: h.get("referer"), host: h.get("host") })) {
      redirect(target);
    }
  }

  const [tasks, sprints, epics, activeSprint, users] = await Promise.all([
    getTasks(),
    getSprints(),
    getEpics(),
    getActiveSprint(),
    getUsers(),
  ]);
  const burndown = activeSprint ? await getSprintBurndown(activeSprint) : null;

  return (
    <AppLayout>
      <DashboardClient
        initialTasks={tasks}
        epics={epics}
        sprints={sprints}
        activeSprint={activeSprint}
        burndown={burndown}
        users={users}
      />
    </AppLayout>
  );
}
