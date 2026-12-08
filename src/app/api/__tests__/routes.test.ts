/**
 * Wiring tests for API routes without a database: `auth()` and the data
 * layer are mocked, so these check what the routes add on top of the pure
 * modules – session/permission checks, validation → 400, call order and
 * arguments, and error → status mapping. The DB queries themselves are not
 * covered (see docs/ROADMAP.md: test DB).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const auth = vi.fn();
vi.mock("@/auth", () => ({ auth: () => auth() }));

const data = {
  getTasks:         vi.fn(),
  getTask:          vi.fn(),
  createTask:       vi.fn(),
  updateTask:       vi.fn(),
  deleteTask:       vi.fn(),
  restoreTask:      vi.fn(),
  planTasks:        vi.fn(),
  editTasks:        vi.fn(),
  archiveTasks:     vi.fn(),
  restoreTasks:     vi.fn(),
  editChecklist:    vi.fn(),
  getDependencies:  vi.fn(),
  addDependency:    vi.fn(),
  removeDependency: vi.fn(),
  notifyAssignee:   vi.fn(),
  notifyUnblocked:  vi.fn(),
  getSprint:        vi.fn(),
  getSprints:       vi.fn(),
  updateSprint:     vi.fn(),
  saveSprintReport: vi.fn(),
  deleteSprint:     vi.fn(),
  getComments:      vi.fn(),
  createComment:    vi.fn(),
  notifyCommentRecipients: vi.fn(),
  getNotifications:        vi.fn(),
  countUnreadNotifications: vi.fn(),
  ensureDueReminders:      vi.fn(),
  getCalendarToken:        vi.fn(),
  rotateCalendarToken:     vi.fn(),
  revokeCalendarToken:     vi.fn(),
  getCalendarFeed:         vi.fn(),
  markNotificationsRead:   vi.fn(),
};
vi.mock("@/lib/data", () => data);

const tasksRoute   = await import("../tasks/route");
const taskRoute    = await import("../tasks/[id]/route");
const restoreRoute = await import("../tasks/[id]/restore/route");
const planRoute    = await import("../tasks/plan/route");
const bulkRoute    = await import("../tasks/bulk/route");
const archiveRoute = await import("../tasks/archive/route");
const bulkRestoreRoute = await import("../tasks/restore/route");
const sprintRoute  = await import("../sprints/[id]/route");
const commentsRoute      = await import("../tasks/[id]/comments/route");
const notificationsRoute = await import("../notifications/route");
const checklistRoute     = await import("../tasks/[id]/checklist/route");
const dependenciesRoute  = await import("../tasks/[id]/dependencies/route");
const calendarRoute      = await import("../calendar/route");
const calendarFeedRoute  = await import("../calendar/[token]/route");

const admin  = { user: { name: "ada",  role: "admin",  permissions: [] } };
const member = { user: { name: "bob",  role: "member", permissions: [] } };
const editor = { user: { name: "cleo", role: "member", permissions: ["canDelete"] } };

function req(method: string, body?: unknown, url = "http://test/api/x"): NextRequest {
  return new NextRequest(url, {
    method,
    ...(body !== undefined && {
      body: typeof body === "string" ? body : JSON.stringify(body),
      headers: { "content-type": "application/json" },
    }),
  });
}
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.clearAllMocks();
  auth.mockResolvedValue(member);
});

describe("session check", () => {
  it.each([
    ["GET /api/tasks",            () => tasksRoute.GET(req("GET"))],
    ["POST /api/tasks",           () => tasksRoute.POST(req("POST", { title: "x" }))],
    ["PATCH /api/tasks/[id]",     () => taskRoute.PATCH(req("PATCH", { title: "x" }), ctx("t1"))],
    ["DELETE /api/tasks/[id]",    () => taskRoute.DELETE(req("DELETE"), ctx("t1"))],
    ["POST restore",              () => restoreRoute.POST(req("POST"), ctx("t1"))],
    ["POST /api/tasks/plan",      () => planRoute.POST(req("POST", { ids: ["t1"], sprint: "S1" }))],
    ["POST /api/tasks/bulk",      () => bulkRoute.POST(req("POST", { ids: ["t1"], set: { priority: "high" } }))],
    ["POST /api/tasks/archive",   () => archiveRoute.POST(req("POST", { ids: ["t1"] }))],
    ["POST /api/tasks/restore",   () => bulkRestoreRoute.POST(req("POST", { ids: ["t1"] }))],
    ["PATCH /api/sprints/[id]",   () => sprintRoute.PATCH(req("PATCH", { status: "active" }), ctx("S1"))],
    ["DELETE /api/sprints/[id]",  () => sprintRoute.DELETE(req("DELETE"), ctx("S1"))],
    ["GET comments",              () => commentsRoute.GET(req("GET"), ctx("t1"))],
    ["POST comments",             () => commentsRoute.POST(req("POST", { body: "hi" }), ctx("t1"))],
    ["POST checklist",            () => checklistRoute.POST(req("POST", { op: "add", text: "x" }), ctx("t1"))],
    ["GET dependencies",          () => dependenciesRoute.GET(req("GET"), ctx("t1"))],
    ["POST dependencies",         () => dependenciesRoute.POST(req("POST", { blocker: "t2" }), ctx("t1"))],
    ["DELETE dependencies",       () => dependenciesRoute.DELETE(req("DELETE", undefined, "http://test/api/x?blocker=t2"), ctx("t1"))],
    ["GET /api/notifications",    () => notificationsRoute.GET(req("GET"))],
    ["POST /api/notifications",   () => notificationsRoute.POST(req("POST"))],
    ["GET /api/calendar",         () => calendarRoute.GET()],
    ["POST /api/calendar",        () => calendarRoute.POST()],
    ["DELETE /api/calendar",      () => calendarRoute.DELETE()],
  ])("%s → 401 without session, no data access", async (_name, call) => {
    auth.mockResolvedValue(null);
    const res = await call();
    expect(res.status).toBe(401);
    for (const fn of Object.values(data)) expect(fn).not.toHaveBeenCalled();
  });
});

describe("tasks", () => {
  it("GET filters by query parameters", async () => {
    data.getTasks.mockResolvedValue([
      { id: "a", sprint: "S1", status: "todo" },
      { id: "b", sprint: "S2", status: "todo" },
      { id: "c", sprint: "S1", status: "done" },
    ]);
    const res = await tasksRoute.GET(req("GET", undefined, "http://test/api/tasks?sprint=S1&status=todo"));
    expect((await res.json()).map((t: { id: string }) => t.id)).toEqual(["a"]);
  });

  it("POST rejects invalid payloads with 400 and the error list", async () => {
    const res = await tasksRoute.POST(req("POST", { title: "", status: "nope" }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.errors.length).toBeGreaterThan(0);
    expect(data.createTask).not.toHaveBeenCalled();
  });

  it("POST answers 400 on malformed JSON", async () => {
    const res = await tasksRoute.POST(req("POST", "{not json"));
    expect(res.status).toBe(400);
  });

  it("POST creates with the session user as author and notifies the assignee", async () => {
    const task = { id: "t1", title: "Hi", assignee: "cleo" };
    data.createTask.mockResolvedValue(task);
    const res = await tasksRoute.POST(req("POST", { title: "Hi", assignee: "cleo" }));
    expect(res.status).toBe(201);
    expect(data.createTask).toHaveBeenCalledWith(expect.objectContaining({ title: "Hi", createdBy: "bob" }));
    expect(data.notifyAssignee).toHaveBeenCalledWith(task, "bob");
  });

  it("PATCH notifies only when the assignee actually changes", async () => {
    data.getTask.mockResolvedValue({ id: "t1", assignee: "cleo" });
    data.updateTask.mockResolvedValue({ id: "t1", assignee: "cleo" });
    await taskRoute.PATCH(req("PATCH", { assignee: "cleo" }), ctx("t1"));
    expect(data.notifyAssignee).not.toHaveBeenCalled();

    data.updateTask.mockResolvedValue({ id: "t1", assignee: "ada" });
    await taskRoute.PATCH(req("PATCH", { assignee: "ada" }), ctx("t1"));
    expect(data.notifyAssignee).toHaveBeenCalledTimes(1);
  });

  it("PATCH notifies waiting tasks only when the status changes to done", async () => {
    data.getTask.mockResolvedValue({ id: "t1", status: "review" });
    data.updateTask.mockResolvedValue({ id: "t1", status: "done" });
    await taskRoute.PATCH(req("PATCH", { status: "done" }), ctx("t1"));
    expect(data.notifyUnblocked).toHaveBeenCalledWith({ id: "t1", status: "done" }, "bob");
    expect(data.notifyAssignee).not.toHaveBeenCalled();

    vi.clearAllMocks();
    data.getTask.mockResolvedValue({ id: "t1", status: "done" });
    await taskRoute.PATCH(req("PATCH", { status: "done" }), ctx("t1"));
    data.getTask.mockResolvedValue({ id: "t1", status: "todo" });
    data.updateTask.mockResolvedValue({ id: "t1", status: "review" });
    await taskRoute.PATCH(req("PATCH", { status: "review" }), ctx("t1"));
    expect(data.notifyUnblocked).not.toHaveBeenCalled();
  });

  it("PATCH without assignee does not load the old task", async () => {
    data.updateTask.mockResolvedValue({ id: "t1" });
    await taskRoute.PATCH(req("PATCH", { title: "New" }), ctx("t1"));
    expect(data.getTask).not.toHaveBeenCalled();
    expect(data.updateTask).toHaveBeenCalledWith("t1", { title: "New" }, "bob");
  });

  it("PATCH maps a missing record (Prisma P2025) to 404", async () => {
    data.updateTask.mockRejectedValue(Object.assign(new Error("not found"), { code: "P2025" }));
    const res = await taskRoute.PATCH(req("PATCH", { title: "New" }), ctx("nope"));
    expect(res.status).toBe(404);
  });

  it("unexpected errors become a generic 500 without internals", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    data.getTasks.mockRejectedValue(new Error("connection string postgres://secret"));
    const res = await tasksRoute.GET(req("GET"));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("secret");
    spy.mockRestore();
  });
});

describe("bulk planning (POST /api/tasks/plan)", () => {
  it("validates before touching data", async () => {
    const res = await planRoute.POST(req("POST", { ids: [], sprint: "S1" }));
    expect(res.status).toBe(400);
    expect(data.planTasks).not.toHaveBeenCalled();
  });

  it("rejects a missing sprint key instead of clearing sprints", async () => {
    const res = await planRoute.POST(req("POST", { ids: ["t1"] }));
    expect(res.status).toBe(400);
    expect(data.planTasks).not.toHaveBeenCalled();
  });

  it("invalid JSON → 400", async () => {
    const res = await planRoute.POST(req("POST", "{nope"));
    expect(res.status).toBe(400);
  });

  it("passes de-duplicated ids, sprint and actor; any member may plan", async () => {
    data.planTasks.mockResolvedValue({ ok: true, tasks: [{ id: "t1", sprint: "S1" }], changed: 1 });
    const res = await planRoute.POST(req("POST", { ids: ["t1", "t2", "t1"], sprint: "S1" }));
    expect(res.status).toBe(200);
    expect(data.planTasks).toHaveBeenCalledWith(["t1", "t2"], "S1", "bob");
    expect(await res.json()).toEqual({ tasks: [{ id: "t1", sprint: "S1" }], changed: 1 });
  });

  it("null sprint removes tasks from their sprint", async () => {
    data.planTasks.mockResolvedValue({ ok: true, tasks: [], changed: 0 });
    await planRoute.POST(req("POST", { ids: ["t1"], sprint: null }));
    expect(data.planTasks).toHaveBeenCalledWith(["t1"], null, "bob");
  });

  it.each([
    [{ ok: false, reason: "sprint-not-found" },                       400],
    [{ ok: false, reason: "tasks-not-found", ids: ["t2"] },           404],
    [{ ok: false, reason: "blocked", message: "closed sprint" },      409],
  ])("maps %o → %i", async (result, status) => {
    data.planTasks.mockResolvedValue(result);
    const res = await planRoute.POST(req("POST", { ids: ["t1", "t2"], sprint: "S1" }));
    expect(res.status).toBe(status);
    const json = await res.json();
    expect(typeof json.error).toBe("string");
    if (result.reason === "tasks-not-found") expect(json.ids).toEqual(["t2"]);
  });

  it("unexpected errors → 500 without internals", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    data.planTasks.mockRejectedValue(new Error("db exploded"));
    const res = await planRoute.POST(req("POST", { ids: ["t1"], sprint: "S1" }));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toMatch(/exploded/);
    spy.mockRestore();
  });
});

describe("bulk edit (POST /api/tasks/bulk)", () => {
  it.each([
    ["empty ids",       { ids: [], set: { priority: "high" } }],
    ["missing set",     { ids: ["t1"] }],
    ["empty set",       { ids: ["t1"], set: {} }],
    ["sprint in set",   { ids: ["t1"], set: { sprint: "S1" } }],
    ["bad priority",    { ids: ["t1"], set: { priority: "asap" } }],
    ["empty addTags",   { ids: ["t1"], set: { addTags: [] } }],
    ["add+remove same", { ids: ["t1"], set: { addTags: ["ui"], removeTags: ["UI"] } }],
  ])("%s → 400 before touching data", async (_name, body) => {
    const res = await bulkRoute.POST(req("POST", body));
    expect(res.status).toBe(400);
    expect(data.editTasks).not.toHaveBeenCalled();
  });

  it("invalid JSON → 400", async () => {
    expect((await bulkRoute.POST(req("POST", "{nope"))).status).toBe(400);
  });

  it("passes de-duplicated ids, the patch and the actor; any member may edit", async () => {
    data.editTasks.mockResolvedValue({ ok: true, tasks: [{ id: "t1", priority: "high" }], changed: 1, reassigned: [] });
    const res = await bulkRoute.POST(req("POST", { ids: ["t1", "t2", "t1"], set: { priority: "high", epic: null } }));
    expect(res.status).toBe(200);
    expect(data.editTasks).toHaveBeenCalledWith(["t1", "t2"], { priority: "high", epic: null }, "bob");
    expect(await res.json()).toEqual({ tasks: [{ id: "t1", priority: "high" }], changed: 1 });
    expect(data.notifyAssignee).not.toHaveBeenCalled();
  });

  it("passes tag operations through", async () => {
    data.editTasks.mockResolvedValue({ ok: true, tasks: [], changed: 0, reassigned: [] });
    await bulkRoute.POST(req("POST", { ids: ["t1"], set: { addTags: ["ui"], removeTags: ["old"] } }));
    expect(data.editTasks).toHaveBeenCalledWith(["t1"], { addTags: ["ui"], removeTags: ["old"] }, "bob");
  });

  it("notifies each reassigned task after the change", async () => {
    const t1 = { id: "t1", assignee: "cleo" }, t2 = { id: "t2", assignee: "cleo" };
    data.editTasks.mockResolvedValue({ ok: true, tasks: [t1, t2], changed: 2, reassigned: [t1, t2] });
    await bulkRoute.POST(req("POST", { ids: ["t1", "t2"], set: { assignee: "cleo" } }));
    expect(data.notifyAssignee).toHaveBeenCalledTimes(2);
    expect(data.notifyAssignee).toHaveBeenCalledWith(t1, "bob");
    expect(data.notifyAssignee).toHaveBeenCalledWith(t2, "bob");
  });

  it.each([
    [{ ok: false, reason: "epic-not-found" },               400],
    [{ ok: false, reason: "tasks-not-found", ids: ["t2"] }, 404],
    [{ ok: false, reason: "too-many-tags",   ids: ["t2"] }, 400],
  ])("maps %o → %i", async (result, status) => {
    data.editTasks.mockResolvedValue(result);
    const res = await bulkRoute.POST(req("POST", { ids: ["t1", "t2"], set: { epic: "E1" } }));
    expect(res.status).toBe(status);
    const json = await res.json();
    expect(typeof json.error).toBe("string");
    if ("ids" in result) expect(json.ids).toEqual(["t2"]);
    expect(data.notifyAssignee).not.toHaveBeenCalled();
  });

  it("unexpected errors → 500 without internals", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    data.editTasks.mockRejectedValue(new Error("db exploded"));
    const res = await bulkRoute.POST(req("POST", { ids: ["t1"], set: { priority: "low" } }));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toMatch(/exploded/);
    spy.mockRestore();
  });
});

describe("bulk archive (POST /api/tasks/archive)", () => {
  it("members without canDelete get 403 before validation", async () => {
    const res = await archiveRoute.POST(req("POST", { ids: ["t1"] }));
    expect(res.status).toBe(403);
    expect(data.archiveTasks).not.toHaveBeenCalled();
  });

  it.each([
    ["empty ids",  { ids: [] }],
    ["ids string", { ids: "t1" }],
    ["no body",    "{nope"],
  ])("%s → 400", async (_name, body) => {
    auth.mockResolvedValue(editor);
    expect((await archiveRoute.POST(req("POST", body))).status).toBe(400);
    expect(data.archiveTasks).not.toHaveBeenCalled();
  });

  it("canDelete/admin archive de-duplicated ids with the actor", async () => {
    auth.mockResolvedValue(editor);
    data.archiveTasks.mockResolvedValue({ ok: true, archived: 2 });
    const res = await archiveRoute.POST(req("POST", { ids: ["t1", "t2", "t1"] }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ archived: 2 });
    expect(data.archiveTasks).toHaveBeenCalledWith(["t1", "t2"], "cleo");

    auth.mockResolvedValue(admin);
    expect((await archiveRoute.POST(req("POST", { ids: ["t1"] }))).status).toBe(200);
  });

  it("unknown/already archived tasks → 404 with ids", async () => {
    auth.mockResolvedValue(admin);
    data.archiveTasks.mockResolvedValue({ ok: false, reason: "tasks-not-found", ids: ["t9"] });
    const res = await archiveRoute.POST(req("POST", { ids: ["t1", "t9"] }));
    expect(res.status).toBe(404);
    expect((await res.json()).ids).toEqual(["t9"]);
  });

  it("unexpected errors → 500 without internals", async () => {
    auth.mockResolvedValue(admin);
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    data.archiveTasks.mockRejectedValue(new Error("db exploded"));
    const res = await archiveRoute.POST(req("POST", { ids: ["t1"] }));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toMatch(/exploded/);
    spy.mockRestore();
  });
});

describe("bulk restore (POST /api/tasks/restore)", () => {
  it("members without canDelete get 403 before validation", async () => {
    const res = await bulkRestoreRoute.POST(req("POST", { ids: ["t1"] }));
    expect(res.status).toBe(403);
    expect(data.restoreTasks).not.toHaveBeenCalled();
  });

  it.each([
    ["empty ids",  { ids: [] }],
    ["ids number", { ids: 3 }],
    ["array body", ["t1"]],
    ["no body",    "{nope"],
  ])("%s → 400", async (_name, body) => {
    auth.mockResolvedValue(editor);
    expect((await bulkRestoreRoute.POST(req("POST", body))).status).toBe(400);
    expect(data.restoreTasks).not.toHaveBeenCalled();
  });

  it("canDelete/admin restore de-duplicated ids with the actor and get the counts", async () => {
    auth.mockResolvedValue(editor);
    data.restoreTasks.mockResolvedValue({ ok: true, restored: 2, toBacklog: 1 });
    const res = await bulkRestoreRoute.POST(req("POST", { ids: ["t1", "t2", "t1"] }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ restored: 2, toBacklog: 1 });
    expect(data.restoreTasks).toHaveBeenCalledWith(["t1", "t2"], "cleo");

    auth.mockResolvedValue(admin);
    expect((await bulkRestoreRoute.POST(req("POST", { ids: ["t1"] }))).status).toBe(200);
  });

  it("unknown/not archived tasks → 404 with ids", async () => {
    auth.mockResolvedValue(admin);
    data.restoreTasks.mockResolvedValue({ ok: false, reason: "tasks-not-found", ids: ["t9"] });
    const res = await bulkRestoreRoute.POST(req("POST", { ids: ["t1", "t9"] }));
    expect(res.status).toBe(404);
    expect((await res.json()).ids).toEqual(["t9"]);
  });

  it("unexpected errors → 500 without internals", async () => {
    auth.mockResolvedValue(admin);
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    data.restoreTasks.mockRejectedValue(new Error("db exploded"));
    const res = await bulkRestoreRoute.POST(req("POST", { ids: ["t1"] }));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toMatch(/exploded/);
    spy.mockRestore();
  });
});

describe("checklist (POST /api/tasks/[id]/checklist)", () => {
  it("passes the parsed op and actor to the data layer and returns the task", async () => {
    data.editChecklist.mockResolvedValue({ ok: true, task: { id: "t1", body: "- [x] a" } });
    const res = await checklistRoute.POST(req("POST", { op: "toggle", index: 0, text: "a", checked: true }), ctx("t1"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: "t1", body: "- [x] a" });
    expect(data.editChecklist).toHaveBeenCalledWith("t1", { op: "toggle", index: 0, text: "a", checked: true }, "bob");
  });

  it("rejects invalid ops with 400 without touching data", async () => {
    const res = await checklistRoute.POST(req("POST", { op: "add", text: " " }), ctx("t1"));
    expect(res.status).toBe(400);
    expect((await checklistRoute.POST(req("POST", "not json"), ctx("t1"))).status).toBe(400);
    expect(data.editChecklist).not.toHaveBeenCalled();
  });

  it("maps not-found to 404 and conflict to 409", async () => {
    data.editChecklist.mockResolvedValueOnce({ ok: false, reason: "not-found" });
    expect((await checklistRoute.POST(req("POST", { op: "add", text: "x" }), ctx("t9"))).status).toBe(404);
    data.editChecklist.mockResolvedValueOnce({ ok: false, reason: "conflict" });
    expect((await checklistRoute.POST(req("POST", { op: "remove", index: 0, text: "x" }), ctx("t1"))).status).toBe(409);
  });
});

describe("archive / restore rights", () => {
  it("members without canDelete get 403", async () => {
    expect((await taskRoute.DELETE(req("DELETE"), ctx("t1"))).status).toBe(403);
    expect((await restoreRoute.POST(req("POST"), ctx("t1"))).status).toBe(403);
    expect(data.deleteTask).not.toHaveBeenCalled();
    expect(data.restoreTask).not.toHaveBeenCalled();
  });

  it("canDelete permission and admins may archive and restore", async () => {
    auth.mockResolvedValue(editor);
    expect((await taskRoute.DELETE(req("DELETE"), ctx("t1"))).status).toBe(204);
    expect(data.deleteTask).toHaveBeenCalledWith("t1", "cleo");

    auth.mockResolvedValue(admin);
    data.restoreTask.mockResolvedValue({ id: "t1" });
    expect((await restoreRoute.POST(req("POST"), ctx("t1"))).status).toBe(200);
  });

  it("restore of a non-archived task → 404", async () => {
    auth.mockResolvedValue(admin);
    data.restoreTask.mockResolvedValue(null);
    expect((await restoreRoute.POST(req("POST"), ctx("t1"))).status).toBe(404);
  });
});

describe("sprints", () => {
  it("activating deactivates the other active sprint", async () => {
    data.getSprints.mockResolvedValue([
      { id: "S1", status: "active" },
      { id: "S2", status: "planned" },
    ]);
    data.updateSprint.mockResolvedValue({ id: "S2", status: "active" });
    const res = await sprintRoute.PATCH(req("PATCH", { status: "active" }), ctx("S2"));
    expect(res.status).toBe(200);
    expect(data.updateSprint).toHaveBeenCalledWith("S1", { status: "planned" });
    expect(data.updateSprint).toHaveBeenCalledWith("S2", { status: "active" });
  });

  it("closing saves the report first, then moves open tasks back and archives done ones", async () => {
    const calls: string[] = [];
    data.getSprint.mockResolvedValue({ id: "S1", status: "active", title: "S1" });
    data.saveSprintReport.mockImplementation(async () => { calls.push("report"); });
    data.getTasks.mockResolvedValue([
      { id: "a", sprint: "S1", status: "done" },
      { id: "b", sprint: "S1", status: "in-progress" },
      { id: "c", sprint: "S2", status: "todo" },
    ]);
    data.deleteTask.mockImplementation(async (id: string) => { calls.push(`archive:${id}`); });
    data.updateTask.mockImplementation(async (id: string) => { calls.push(`backlog:${id}`); });
    data.updateSprint.mockResolvedValue({ id: "S1", status: "closed" });

    const res = await sprintRoute.PATCH(req("PATCH", { status: "closed", moveOpenToBacklog: true }), ctx("S1"));
    expect(res.status).toBe(200);
    expect(calls).toEqual(["report", "archive:a", "backlog:b"]);
    expect(data.updateTask).toHaveBeenCalledWith("b", { status: "backlog", sprint: null }, "bob");
    expect(data.updateSprint).toHaveBeenCalledWith("S1", { status: "closed" });
  });

  it("a failing report does not block closing", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    data.getSprint.mockResolvedValue({ id: "S1", status: "active" });
    data.saveSprintReport.mockRejectedValue(new Error("boom"));
    data.updateSprint.mockResolvedValue({ id: "S1", status: "closed" });
    const res = await sprintRoute.PATCH(req("PATCH", { status: "closed" }), ctx("S1"));
    expect(res.status).toBe(200);
    spy.mockRestore();
  });

  it("closing an already closed sprint does not overwrite its report", async () => {
    data.getSprint.mockResolvedValue({ id: "S1", status: "closed" });
    data.updateSprint.mockResolvedValue({ id: "S1", status: "closed" });
    await sprintRoute.PATCH(req("PATCH", { status: "closed" }), ctx("S1"));
    expect(data.saveSprintReport).not.toHaveBeenCalled();
  });

  it("closing an unknown sprint → 404", async () => {
    data.getSprint.mockResolvedValue(null);
    const res = await sprintRoute.PATCH(req("PATCH", { status: "closed" }), ctx("S9"));
    expect(res.status).toBe(404);
    expect(data.updateSprint).not.toHaveBeenCalled();
  });

  describe("DELETE", () => {
    it("needs admin or canDelete", async () => {
      expect((await sprintRoute.DELETE(req("DELETE"), ctx("S1"))).status).toBe(403);
      expect(data.deleteSprint).not.toHaveBeenCalled();
    });

    it("deletes and reports the number of moved tasks", async () => {
      auth.mockResolvedValue(editor);
      data.deleteSprint.mockResolvedValue({ ok: true, movedTasks: 3 });
      const res = await sprintRoute.DELETE(req("DELETE"), ctx("S1"));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ movedTasks: 3 });
      expect(data.deleteSprint).toHaveBeenCalledWith("S1", "cleo");
    });

    it("maps not-found → 404 and blocked → 409 with the reason", async () => {
      auth.mockResolvedValue(admin);
      data.deleteSprint.mockResolvedValue({ ok: false, reason: "not-found" });
      expect((await sprintRoute.DELETE(req("DELETE"), ctx("S9"))).status).toBe(404);

      data.deleteSprint.mockResolvedValue({ ok: false, reason: "blocked", message: "Active sprints cannot be deleted" });
      const res = await sprintRoute.DELETE(req("DELETE"), ctx("S1"));
      expect(res.status).toBe(409);
      expect((await res.json()).error).toMatch(/Active/);
    });
  });
});

describe("comments", () => {
  it("POST rejects empty, missing and malformed bodies with 400", async () => {
    for (const body of [{ body: "   " }, {}, { body: 42 }, "{not json", "null"]) {
      const res = await commentsRoute.POST(req("POST", body), ctx("t1"));
      expect(res.status).toBe(400);
    }
    expect(data.createComment).not.toHaveBeenCalled();
  });

  it("POST answers 404 for missing (or archived) tasks without saving", async () => {
    data.getTask.mockResolvedValue(null);
    const res = await commentsRoute.POST(req("POST", { body: "hi" }), ctx("nope"));
    expect(res.status).toBe(404);
    expect(data.createComment).not.toHaveBeenCalled();
    expect(data.notifyCommentRecipients).not.toHaveBeenCalled();
  });

  it("POST saves the trimmed comment as the session user and notifies (incl. mentions)", async () => {
    const task = { id: "t1", title: "Hi", assignee: "cleo", createdBy: "ada" };
    data.getTask.mockResolvedValue(task);
    data.createComment.mockResolvedValue({ id: "c1", taskId: "t1", author: "bob", body: "@cleo look" });
    const res = await commentsRoute.POST(req("POST", { body: "  @cleo look  " }), ctx("t1"));
    expect(res.status).toBe(201);
    expect((await res.json()).id).toBe("c1");
    expect(data.createComment).toHaveBeenCalledWith("t1", "bob", "@cleo look");
    expect(data.notifyCommentRecipients).toHaveBeenCalledWith(task, "bob", "@cleo look");
  });
});

describe("notifications", () => {
  it("only reads and marks the session user's notifications", async () => {
    data.getNotifications.mockResolvedValue([]);
    await notificationsRoute.GET(req("GET"));
    expect(data.getNotifications).toHaveBeenCalledWith("bob");

    const res = await notificationsRoute.POST(req("POST"));
    expect(res.status).toBe(204);
    expect(data.markNotificationsRead).toHaveBeenCalledWith("bob");
  });

  it("GET ?before= pages older notifications of the session user", async () => {
    data.getNotifications.mockResolvedValue([]);
    const res = await notificationsRoute.GET(req("GET", undefined, "http://test/api/notifications?before=n9"));
    expect(res.status).toBe(200);
    expect(data.getNotifications).toHaveBeenCalledWith("bob", "n9");
  });

  it("GET ?count=unread returns the total unread count of the session user", async () => {
    data.countUnreadNotifications.mockResolvedValue(42);
    const res = await notificationsRoute.GET(req("GET", undefined, "http://test/api/notifications?count=unread"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ unread: 42 });
    expect(data.countUnreadNotifications).toHaveBeenCalledWith("bob");
    expect(data.getNotifications).not.toHaveBeenCalled();
  });

  it("GET ?today= first creates due reminders for the session user, then counts", async () => {
    data.countUnreadNotifications.mockResolvedValue(3);
    const today = new Date().toISOString().slice(0, 10);
    const res = await notificationsRoute.GET(req("GET", undefined, `http://test/api/notifications?count=unread&today=${today}`));
    expect(res.status).toBe(200);
    expect(data.ensureDueReminders).toHaveBeenCalledWith("bob", today);
    expect(data.ensureDueReminders.mock.invocationCallOrder[0])
      .toBeLessThan(data.countUnreadNotifications.mock.invocationCallOrder[0]);
  });

  it("GET without ?today= creates no reminders (older clients)", async () => {
    data.countUnreadNotifications.mockResolvedValue(0);
    await notificationsRoute.GET(req("GET", undefined, "http://test/api/notifications?count=unread"));
    expect(data.ensureDueReminders).not.toHaveBeenCalled();
  });

  it.each([
    ["a far-away today", "?count=unread&today=2001-01-01"],
    ["unknown count", "?count=all"],
    ["empty before",  "?before="],
    ["both",          "?count=unread&before=n1"],
  ])("GET rejects %s with 400", async (_name, qs) => {
    const res = await notificationsRoute.GET(req("GET", undefined, `http://test/api/notifications${qs}`));
    expect(res.status).toBe(400);
    expect(data.getNotifications).not.toHaveBeenCalled();
    expect(data.countUnreadNotifications).not.toHaveBeenCalled();
    expect(data.ensureDueReminders).not.toHaveBeenCalled();
  });

  it("POST with ids marks only those, for the session user", async () => {
    const res = await notificationsRoute.POST(req("POST", { ids: ["n1", " n2 ", "n1"] }));
    expect(res.status).toBe(204);
    expect(data.markNotificationsRead).toHaveBeenCalledWith("bob", ["n1", "n2"]);
  });

  it("POST with {} or ids: null still marks all", async () => {
    await notificationsRoute.POST(req("POST", {}));
    await notificationsRoute.POST(req("POST", { ids: null }));
    expect(data.markNotificationsRead).toHaveBeenNthCalledWith(1, "bob");
    expect(data.markNotificationsRead).toHaveBeenNthCalledWith(2, "bob");
  });

  it.each([
    ["empty ids",      { ids: [] }],
    ["non-string ids", { ids: [1] }],
    ["ids not array",  { ids: "n1" }],
    ["array body",     ["n1"]],
    ["malformed JSON", "{nope"],
  ])("POST rejects %s with 400 and marks nothing", async (_name, body) => {
    const res = await notificationsRoute.POST(req("POST", body));
    expect(res.status).toBe(400);
    expect(data.markNotificationsRead).not.toHaveBeenCalled();
  });
});

describe("dependencies (/api/tasks/[id]/dependencies)", () => {
  const view = { blockedBy: [{ id: "t2", title: "B", status: "todo", archived: false }], blocks: [], blocked: true };

  it("GET returns the view, 404 for unknown tasks", async () => {
    data.getDependencies.mockResolvedValueOnce(view);
    const res = await dependenciesRoute.GET(req("GET"), ctx("t1"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(view);
    expect(data.getDependencies).toHaveBeenCalledWith("t1");
    data.getDependencies.mockResolvedValueOnce(null);
    expect((await dependenciesRoute.GET(req("GET"), ctx("t9"))).status).toBe(404);
  });

  it("POST passes task, trimmed blocker and actor, answers 201 with the view", async () => {
    data.addDependency.mockResolvedValue({ ok: true, view });
    const res = await dependenciesRoute.POST(req("POST", { blocker: " t2 " }), ctx("t1"));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual(view);
    expect(data.addDependency).toHaveBeenCalledWith("t1", "t2", "bob");
  });

  it("POST validates the body before touching data", async () => {
    expect((await dependenciesRoute.POST(req("POST", {}), ctx("t1"))).status).toBe(400);
    expect((await dependenciesRoute.POST(req("POST", "not json"), ctx("t1"))).status).toBe(400);
    expect(data.addDependency).not.toHaveBeenCalled();
  });

  it.each([
    ["not-found", 404], ["blocker-not-found", 400], ["self", 400], ["cycle", 400], ["too-many", 400], ["duplicate", 409],
  ])("POST maps %s → %i", async (reason, status) => {
    data.addDependency.mockResolvedValueOnce({ ok: false, reason });
    const res = await dependenciesRoute.POST(req("POST", { blocker: "t2" }), ctx("t1"));
    expect(res.status).toBe(status);
    expect(typeof (await res.json()).error).toBe("string");
  });

  it("DELETE reads the blocker from the query and returns the view", async () => {
    data.removeDependency.mockResolvedValue({ ok: true, view });
    const res = await dependenciesRoute.DELETE(req("DELETE", undefined, "http://test/api/x?blocker=t2"), ctx("t1"));
    expect(res.status).toBe(200);
    expect(data.removeDependency).toHaveBeenCalledWith("t1", "t2", "bob");
    expect((await dependenciesRoute.DELETE(req("DELETE"), ctx("t1"))).status).toBe(400);
    data.removeDependency.mockResolvedValueOnce({ ok: false, reason: "not-found" });
    expect((await dependenciesRoute.DELETE(req("DELETE", undefined, "http://test/api/x?blocker=t2"), ctx("t9"))).status).toBe(404);
  });

  it("maps unexpected errors (e.g. serialization failure) without leaking internals", async () => {
    data.addDependency.mockRejectedValueOnce(Object.assign(new Error("boom"), { code: "P2034" }));
    expect((await dependenciesRoute.POST(req("POST", { blocker: "t2" }), ctx("t1"))).status).toBe(409);
  });
});

describe("calendar subscription", () => {
  const TOKEN = "abcdefghijklmnopqrstuvwxyz012-_9";
  const withId = { user: { ...member.user, id: "u-bob" } };
  const feedCtx = (token: string) => ({ params: Promise.resolve({ token }) });

  it("manages only the session user's token", async () => {
    auth.mockResolvedValue(withId);
    data.getCalendarToken.mockResolvedValue(null);
    expect(await (await calendarRoute.GET()).json()).toEqual({ token: null });
    expect(data.getCalendarToken).toHaveBeenCalledWith("u-bob");

    data.rotateCalendarToken.mockResolvedValue(TOKEN);
    const created = await calendarRoute.POST();
    expect(created.status).toBe(201);
    expect(await created.json()).toEqual({ token: TOKEN });
    expect(data.rotateCalendarToken).toHaveBeenCalledWith("u-bob");

    expect((await calendarRoute.DELETE()).status).toBe(204);
    expect(data.revokeCalendarToken).toHaveBeenCalledWith("u-bob");
  });

  it("feed: malformed tokens → 404 without a lookup, unknown tokens → 404", async () => {
    auth.mockResolvedValue(null); // calendar apps have no session
    expect((await calendarFeedRoute.GET(req("GET"), feedCtx("nope.ics"))).status).toBe(404);
    expect(data.getCalendarFeed).not.toHaveBeenCalled();

    data.getCalendarFeed.mockResolvedValue(null);
    expect((await calendarFeedRoute.GET(req("GET"), feedCtx(`${TOKEN}.ics`))).status).toBe(404);
    expect(data.getCalendarFeed).toHaveBeenCalledWith(TOKEN);
  });

  it("feed: serves text/calendar, ?mine=1 keeps only the owner's tasks", async () => {
    auth.mockResolvedValue(null);
    data.getCalendarFeed.mockResolvedValue({
      username: "bob",
      tasks: [
        { id: "t1", title: "Mine",   status: "todo", priority: "medium", due: "2026-12-10", assignee: "bob" },
        { id: "t2", title: "Theirs", status: "todo", priority: "medium", due: "2026-12-11", assignee: "ada" },
      ],
      sprints: [], epics: [],
    });
    const all = await calendarFeedRoute.GET(req("GET", undefined, `http://test/api/calendar/${TOKEN}.ics`), feedCtx(`${TOKEN}.ics`));
    expect(all.status).toBe(200);
    expect(all.headers.get("content-type")).toBe("text/calendar; charset=utf-8");
    const allText = await all.text();
    expect(allText).toContain("SUMMARY:Mine");
    expect(allText).toContain("SUMMARY:Theirs");

    const mine = await calendarFeedRoute.GET(req("GET", undefined, `http://test/api/calendar/${TOKEN}.ics?mine=1`), feedCtx(`${TOKEN}.ics`));
    const mineText = await mine.text();
    expect(mineText).toContain("SUMMARY:Mine");
    expect(mineText).not.toContain("Theirs");
    expect(mineText).toContain("X-WR-CALNAME:SprintSync – bob (mine)");
  });
});
