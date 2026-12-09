/**
 * Wiring tests for the epic, user, invite, setup, settings, sync and account routes –
 * same approach as routes.test.ts, but these routes also talk to Prisma
 * directly, so `@/lib/db` is mocked as well. Checks session/admin checks,
 * validation → 400, status mapping and what gets written; not the queries.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";

const auth = vi.fn();
vi.mock("@/auth", () => ({ auth: () => auth() }));

const data = {
  getEpics:            vi.fn(),
  createEpic:          vi.fn(),
  updateEpic:          vi.fn(),
  deleteEpic:          vi.fn(),
  getBoardSettings:    vi.fn(),
  updateBoardSettings: vi.fn(),
  getSprint:           vi.fn(),
  getSprintReport:     vi.fn(),
  saveSprintReport:    vi.fn(),
  logChanges:          vi.fn(),
  syncDependencies:    vi.fn(),
  notifyUnblocked:     vi.fn(),
};
vi.mock("@/lib/data", () => data);

const model = () => ({
  findMany: vi.fn(), findUnique: vi.fn(), count: vi.fn(), create: vi.fn(),
  update: vi.fn(), updateMany: vi.fn(), delete: vi.fn(), deleteMany: vi.fn(), upsert: vi.fn(),
});
const db = {
  user: model(), invite: model(), epic: model(), sprint: model(), task: model(), taskDependency: model(),
  passwordReset: model(),
  // Interactive transactions run against the same mocked models; array
  // transactions just await the (already mocked) operations.
  $transaction: vi.fn(async (arg: unknown) =>
    typeof arg === "function" ? (arg as (tx: unknown) => unknown)(db) : Promise.all(arg as unknown[])),
};
vi.mock("@/lib/db", () => ({ db }));

const epicsRoute    = await import("../epics/route");
const epicRoute     = await import("../epics/[id]/route");
const usersRoute    = await import("../users/route");
const userRoute     = await import("../users/[id]/route");
const invitesRoute  = await import("../invites/route");
const inviteRoute   = await import("../invites/[token]/route");
const setupRoute    = await import("../setup/route");
const settingsRoute = await import("../settings/route");
const syncRoute     = await import("../sync/route");
const passwordRoute = await import("../account/password/route");
const sessionsRoute = await import("../account/sessions/route");
const prefsRoute    = await import("../account/preferences/route");
const resetLinkRoute = await import("../users/[id]/reset-link/route");
const resetRoute    = await import("../reset/[token]/route");
const { hashResetToken } = await import("@/lib/password-reset");
const { hashPassword, verifyPassword } = await import("@/lib/auth-helpers");

const admin  = { user: { id: "u-ada", name: "ada", role: "admin",  permissions: [] } };
const member = { user: { id: "u-bob", name: "bob", role: "member", permissions: ["canDelete"] } };

function req(method: string, body?: unknown, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest("http://test/api/x", {
    method,
    headers: { ...(body !== undefined && { "content-type": "application/json" }), ...headers },
    ...(body !== undefined && { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
}
const ctx      = (id: string) => ({ params: Promise.resolve({ id }) });
const tokenCtx = (token: string) => ({ params: Promise.resolve({ token }) });
const prismaError = (code: string) =>
  new Prisma.PrismaClientKnownRequestError("mocked", { code, clientVersion: "test" });

function allMocks() {
  return [
    ...Object.values(data),
    ...[db.user, db.invite, db.epic, db.sprint, db.task, db.taskDependency, db.passwordReset].flatMap(m => Object.values(m)),
  ];
}

beforeEach(() => {
  vi.clearAllMocks();
  auth.mockResolvedValue(admin);
  data.syncDependencies.mockResolvedValue({ ok: true, added: 0, removed: 0 });
});

describe("session and admin checks", () => {
  it.each([
    ["GET /api/epics",           () => epicsRoute.GET()],
    ["POST /api/epics",          () => epicsRoute.POST(req("POST", { title: "x" }))],
    ["PATCH /api/epics/[id]",    () => epicRoute.PATCH(req("PATCH", { title: "x" }), ctx("E1"))],
    ["DELETE /api/epics/[id]",   () => epicRoute.DELETE(req("DELETE"), ctx("E1"))],
    ["GET /api/users",           () => usersRoute.GET()],
    ["POST /api/users",          () => usersRoute.POST(req("POST", { username: "x", password: "secret1" }))],
    ["PATCH /api/users/[id]",    () => userRoute.PATCH(req("PATCH", { role: "admin" }), ctx("u1"))],
    ["DELETE /api/users/[id]",   () => userRoute.DELETE(req("DELETE"), ctx("u1"))],
    ["GET /api/invites",         () => invitesRoute.GET()],
    ["POST /api/invites",        () => invitesRoute.POST()],
    ["DELETE /api/invites/[t]",  () => inviteRoute.DELETE(req("DELETE"), tokenCtx("t"))],
    ["GET /api/settings",        () => settingsRoute.GET()],
    ["PATCH /api/settings",      () => settingsRoute.PATCH(req("PATCH", { showComments: false }))],
  ])("%s → 401 without session, nothing touched", async (_name, call) => {
    auth.mockResolvedValue(null);
    expect((await call()).status).toBe(401);
    for (const fn of allMocks()) expect(fn).not.toHaveBeenCalled();
  });

  it.each([
    ["DELETE /api/epics/[id]",   () => epicRoute.DELETE(req("DELETE"), ctx("E1"))],
    ["POST /api/users",          () => usersRoute.POST(req("POST", { username: "x", password: "secret1" }))],
    ["PATCH /api/users/[id]",    () => userRoute.PATCH(req("PATCH", { role: "admin" }), ctx("u-bob"))],
    ["DELETE /api/users/[id]",   () => userRoute.DELETE(req("DELETE"), ctx("u1"))],
    ["GET /api/invites",         () => invitesRoute.GET()],
    ["POST /api/invites",        () => invitesRoute.POST()],
    ["DELETE /api/invites/[t]",  () => inviteRoute.DELETE(req("DELETE"), tokenCtx("t"))],
    ["PATCH /api/settings",      () => settingsRoute.PATCH(req("PATCH", { showComments: false }))],
  ])("%s → 403 for members (even with canDelete)", async (_name, call) => {
    auth.mockResolvedValue(member);
    expect((await call()).status).toBe(403);
    for (const fn of allMocks()) expect(fn).not.toHaveBeenCalled();
  });
});

describe("epics", () => {
  it("POST validates and creates", async () => {
    auth.mockResolvedValue(member);
    expect((await epicsRoute.POST(req("POST", { title: "", color: "red" }))).status).toBe(400);
    expect(data.createEpic).not.toHaveBeenCalled();

    data.createEpic.mockResolvedValue({ id: "E1" });
    const res = await epicsRoute.POST(req("POST", { title: "Auth" }));
    expect(res.status).toBe(201);
    expect(data.createEpic).toHaveBeenCalledWith(expect.objectContaining({ title: "Auth", status: "active" }));
  });

  it("PATCH maps a missing epic to 404", async () => {
    data.updateEpic.mockRejectedValue(prismaError("P2025"));
    expect((await epicRoute.PATCH(req("PATCH", { title: "x" }), ctx("E9"))).status).toBe(404);
  });

  it("DELETE: 409 while active tasks use it, 404 if missing, 204 otherwise", async () => {
    data.deleteEpic.mockResolvedValueOnce({ ok: false, reason: "in-use", openTasks: 2 });
    const busy = await epicRoute.DELETE(req("DELETE"), ctx("E1"));
    expect(busy.status).toBe(409);
    expect((await busy.json()).error).toContain("2 task(s)");

    data.deleteEpic.mockResolvedValueOnce({ ok: false, reason: "not-found" });
    expect((await epicRoute.DELETE(req("DELETE"), ctx("E9"))).status).toBe(404);

    data.deleteEpic.mockResolvedValueOnce({ ok: true, detachedArchived: 3 });
    expect((await epicRoute.DELETE(req("DELETE"), ctx("E1"))).status).toBe(204);
  });
});

describe("users", () => {
  it("GET never selects password hash or salt", async () => {
    auth.mockResolvedValue(member);
    db.user.findMany.mockResolvedValue([]);
    await usersRoute.GET();
    const { select } = db.user.findMany.mock.calls[0][0];
    expect(select).not.toHaveProperty("passwordHash");
    expect(select).not.toHaveProperty("passwordSalt");
  });

  it("POST: invalid credentials → 400, taken name → 409, otherwise a member", async () => {
    expect((await usersRoute.POST(req("POST", { username: "eve", password: "123" }))).status).toBe(400);

    db.user.findUnique.mockResolvedValueOnce({ id: "x" });
    expect((await usersRoute.POST(req("POST", { username: "eve", password: "secret1" }))).status).toBe(409);

    db.user.findUnique.mockResolvedValueOnce(null);
    db.user.create.mockImplementation(async ({ data }) => ({ id: "u2", ...data }));
    const res = await usersRoute.POST(req("POST", { username: " eve ", password: "secret1" }));
    expect(res.status).toBe(201);
    const created = db.user.create.mock.calls[0][0].data;
    expect(created).toMatchObject({ username: "eve", role: "member" });
    expect(created.passwordHash).not.toContain("secret1");
    expect(await res.json()).toEqual({ id: "u2", username: "eve", role: "member" });
  });

  it.each([
    [{ role: "owner" },                 "Invalid role"],
    [{ permissions: ["canEverything"] }, "Unknown permissions: canEverything"],
    [{ password: "123" },               "Password must be at least 6 characters"],
    [{},                                "Nothing to update"],
  ])("PATCH %j → 400 %s", async (body, error) => {
    const res = await userRoute.PATCH(req("PATCH", body), ctx("u-bob"));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe(error);
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("PATCH refuses to demote the last admin", async () => {
    db.user.findUnique.mockResolvedValue({ role: "admin" });
    db.user.count.mockResolvedValue(1);
    const res = await userRoute.PATCH(req("PATCH", { role: "member" }), ctx("u-ada"));
    expect(res.status).toBe(409);
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("PATCH demotes when another admin is left", async () => {
    db.user.findUnique.mockResolvedValue({ role: "admin" });
    db.user.count.mockResolvedValue(2);
    db.user.update.mockResolvedValue({ id: "u-cy", role: "member" });
    expect((await userRoute.PATCH(req("PATCH", { role: "member" }), ctx("u-cy"))).status).toBe(200);
    expect(db.user.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "u-cy" }, data: { role: "member" } }));
  });

  it("PATCH password ends all sessions of that user, role change does not", async () => {
    db.user.update.mockResolvedValue({ id: "u-bob" });
    expect((await userRoute.PATCH(req("PATCH", { password: "secret1" }), ctx("u-bob"))).status).toBe(200);
    expect(db.user.update.mock.calls[0][0].data.sessionVersion).toEqual({ increment: 1 });

    db.user.findUnique.mockResolvedValue({ role: "member" });
    db.user.count.mockResolvedValue(1);
    await userRoute.PATCH(req("PATCH", { role: "admin" }), ctx("u-bob"));
    expect(db.user.update.mock.calls[1][0].data).not.toHaveProperty("sessionVersion");
  });

  it("DELETE: not yourself, missing → 404, concurrent change → 409", async () => {
    expect((await userRoute.DELETE(req("DELETE"), ctx("u-ada"))).status).toBe(400);
    expect(db.$transaction).not.toHaveBeenCalled();

    db.user.findUnique.mockResolvedValue(null);
    db.user.delete.mockRejectedValueOnce(prismaError("P2025"));
    expect((await userRoute.DELETE(req("DELETE"), ctx("u9"))).status).toBe(404);

    db.$transaction.mockRejectedValueOnce(prismaError("P2034"));
    expect((await userRoute.DELETE(req("DELETE"), ctx("u-bob"))).status).toBe(409);
  });
});

describe("invites", () => {
  const future = () => new Date(Date.now() + 60_000);

  it("POST creates a random token that expires in 7 days", async () => {
    db.invite.create.mockResolvedValue({ id: "i1" });
    const res = await invitesRoute.POST();
    expect(res.status).toBe(201);
    const { token } = await res.json();
    expect(token).toMatch(/^[0-9a-f]{48}$/);
    const { expiresAt } = db.invite.create.mock.calls[0][0].data;
    const days = (expiresAt.getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.99);
    expect(days).toBeLessThanOrEqual(7);
  });

  it.each([
    ["unknown", null],
    ["used",    { usedAt: new Date(), expiresAt: new Date(Date.now() + 60_000) }],
    ["expired", { usedAt: null,       expiresAt: new Date(Date.now() - 60_000) }],
  ])("GET/POST with an %s token → 410", async (_name, invite) => {
    auth.mockResolvedValue(null); // public endpoints
    db.invite.findUnique.mockResolvedValue(invite);
    expect((await inviteRoute.GET(req("GET"), tokenCtx("t"))).status).toBe(410);
    expect((await inviteRoute.POST(req("POST", { username: "eve", password: "secret1" }), tokenCtx("t"))).status).toBe(410);
    expect(db.user.create).not.toHaveBeenCalled();
  });

  it("POST registers a member and consumes the token atomically", async () => {
    auth.mockResolvedValue(null);
    db.invite.findUnique.mockResolvedValue({ usedAt: null, expiresAt: future() });
    db.user.findUnique.mockResolvedValue(null);
    db.invite.updateMany.mockResolvedValue({ count: 1 });
    db.user.create.mockResolvedValue({ id: "u3", username: "eve" });

    const res = await inviteRoute.POST(req("POST", { username: "eve", password: "secret1" }), tokenCtx("t"));
    expect(res.status).toBe(201);
    expect(db.invite.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ token: "t", usedAt: null }),
    }));
    expect(db.user.create.mock.calls[0][0].data).not.toHaveProperty("role"); // DB default: member
  });

  it("POST loses the race for the token → 410, no user", async () => {
    auth.mockResolvedValue(null);
    db.invite.findUnique.mockResolvedValue({ usedAt: null, expiresAt: future() });
    db.user.findUnique.mockResolvedValue(null);
    db.invite.updateMany.mockResolvedValue({ count: 0 });
    expect((await inviteRoute.POST(req("POST", { username: "eve", password: "secret1" }), tokenCtx("t"))).status).toBe(410);
    expect(db.user.create).not.toHaveBeenCalled();
  });

  it("POST with a malformed body → 400; DELETE of an unknown token → 404", async () => {
    db.invite.findUnique.mockResolvedValue({ usedAt: null, expiresAt: future() });
    expect((await inviteRoute.POST(req("POST", "{nope"), tokenCtx("t"))).status).toBe(400);

    db.invite.delete.mockRejectedValue(prismaError("P2025"));
    expect((await inviteRoute.DELETE(req("DELETE"), tokenCtx("t"))).status).toBe(404);
  });
});

describe("setup", () => {
  it("is closed once any user exists", async () => {
    db.user.count.mockResolvedValue(1);
    expect((await setupRoute.POST(req("POST", { username: "eve", password: "secret1" }))).status).toBe(403);
    expect(db.user.create).not.toHaveBeenCalled();
  });

  it("creates the first user as admin", async () => {
    db.user.count.mockResolvedValue(0);
    db.user.create.mockImplementation(async ({ data }) => ({ id: "u1", ...data }));
    const res = await setupRoute.POST(req("POST", { username: "ada", password: "secret1" }));
    expect(res.status).toBe(201);
    expect(db.user.create.mock.calls[0][0].data.role).toBe("admin");
    // Check + insert run in one serializable transaction.
    expect((db.$transaction.mock.calls[0] as unknown[])[1]).toEqual({ isolationLevel: "Serializable" });
  });

  it("re-checks inside the transaction: a user created meanwhile closes setup", async () => {
    db.user.count.mockResolvedValueOnce(0).mockResolvedValueOnce(1);
    const res = await setupRoute.POST(req("POST", { username: "ada", password: "secret1" }));
    expect(res.status).toBe(403);
    expect(db.user.create).not.toHaveBeenCalled();
  });

  it("a parallel setup aborted by Postgres (P2034) → 403, not 500", async () => {
    db.user.count.mockResolvedValue(0);
    db.user.create.mockRejectedValue(prismaError("P2034"));
    const res = await setupRoute.POST(req("POST", { username: "ada", password: "secret1" }));
    expect(res.status).toBe(403);
  });

  it("validates the body before touching the transaction", async () => {
    db.user.count.mockResolvedValue(0);
    expect((await setupRoute.POST(req("POST", { username: "a", password: "x" }))).status).toBe(400);
    expect((await setupRoute.POST(req("POST", "{bad"))).status).toBe(400);
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});

describe("settings", () => {
  it("PATCH rejects unknown keys and non-booleans without saving", async () => {
    for (const body of [{ showComments: "no" }, { theme: "dark" }, {}, "{bad json"]) {
      expect((await settingsRoute.PATCH(req("PATCH", body))).status).toBe(400);
    }
    expect(data.updateBoardSettings).not.toHaveBeenCalled();
  });

  it("PATCH saves only the validated toggles", async () => {
    data.updateBoardSettings.mockResolvedValue({ showStoryPoints: true, showComments: false });
    const res = await settingsRoute.PATCH(req("PATCH", { showComments: false }));
    expect(res.status).toBe(200);
    expect(data.updateBoardSettings).toHaveBeenCalledWith({ showComments: false });
    expect(await res.json()).toEqual({ showStoryPoints: true, showComments: false });
  });
});

describe("sync", () => {
  const KEY = "sync-key";
  const key = { "x-api-key": KEY };
  let saved: string | undefined;
  beforeEach(() => { saved = process.env.SYNC_API_KEY; process.env.SYNC_API_KEY = KEY; });
  afterEach(() => {
    if (saved === undefined) delete process.env.SYNC_API_KEY; else process.env.SYNC_API_KEY = saved;
  });

  it("401 without configured key or with a wrong key – regardless of the session", async () => {
    expect((await syncRoute.GET(req("GET", undefined, { "x-api-key": "wrong" }))).status).toBe(401);
    expect((await syncRoute.POST(req("POST", {}, { "x-api-key": "wrong" }))).status).toBe(401);
    delete process.env.SYNC_API_KEY;
    expect((await syncRoute.GET(req("GET", undefined, { "x-api-key": "" }))).status).toBe(401);
    for (const fn of allMocks()) expect(fn).not.toHaveBeenCalled();
  });

  it("POST: malformed JSON and invalid values → 400 before any DB access", async () => {
    expect((await syncRoute.POST(req("POST", "{nope", key))).status).toBe(400);
    const res = await syncRoute.POST(req("POST", { tasks: [{ id: "t1", title: "x", status: "doing" }] }, key));
    expect(res.status).toBe(400);
    expect((await res.json()).errors[0]).toContain("tasks[0]");
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("POST: unknown epic reference → 400 and nothing written", async () => {
    db.epic.findMany.mockResolvedValue([]);
    db.sprint.findMany.mockResolvedValue([]);
    const res = await syncRoute.POST(req("POST", { tasks: [{ id: "t1", title: "x", epic: "E404" }] }, key));
    expect(res.status).toBe(400);
    expect((await res.json()).errors).toEqual(['task t1: unknown epic "E404"']);
    expect(db.task.upsert).not.toHaveBeenCalled();
  });

  it("POST upserts, logs as obsidian-sync and reports newly closed sprints", async () => {
    db.epic.findMany.mockResolvedValue([{ id: "E1" }]);
    db.sprint.findMany.mockResolvedValue([{ id: "S1", status: "active" }]);
    db.task.findMany.mockResolvedValue([{ id: "t1", title: "old" }]);
    db.task.upsert.mockImplementation(async ({ where }) => ({ id: where.id }));
    data.getSprint.mockResolvedValue({ id: "S1" });
    data.getSprintReport.mockResolvedValue(null);

    const res = await syncRoute.POST(req("POST", {
      sprints: [{ id: "S1", title: "Sprint 1", status: "closed" }],
      tasks:   [{ id: "t1", title: "new", epic: "E1", sprint: "S1" }, { id: "t2", title: "fresh" }, { title: "no id" }],
    }, key));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, synced: { tasks: 2, sprints: 1, epics: 0 }, skipped: 1 });
    expect(db.task.upsert.mock.calls[0][0].update).toMatchObject({ title: "new", epicId: "E1", sprintId: "S1" });
    expect(data.logChanges).toHaveBeenCalledWith(db, "t1", { id: "t1", title: "old" }, { id: "t1" }, "obsidian-sync");
    expect(data.logChanges).toHaveBeenCalledWith(db, "t2", null, { id: "t2" }, "obsidian-sync");
    expect(data.saveSprintReport).toHaveBeenCalledWith({ id: "S1" }, "obsidian-sync");
  });

  it("POST passes only tasks with blockedBy to syncDependencies, not to the upsert", async () => {
    db.epic.findMany.mockResolvedValue([]);
    db.sprint.findMany.mockResolvedValue([]);
    db.task.findMany.mockResolvedValue([]);
    db.task.upsert.mockImplementation(async ({ where }) => ({ id: where.id }));
    const res = await syncRoute.POST(req("POST", { tasks: [
      { id: "t1", title: "a", blockedBy: ["t2"] }, { id: "t2", title: "b" }, { id: "t3", title: "c", blockedBy: null },
    ] }, key));
    expect(res.status).toBe(200);
    expect(db.task.upsert.mock.calls[0][0].update).not.toHaveProperty("blockedBy");
    expect(data.syncDependencies).toHaveBeenCalledWith(
      db, [{ id: "t1", blockedBy: ["t2"] }, { id: "t3", blockedBy: [] }], "obsidian-sync",
    );
  });

  it("POST: invalid blockedBy (cycle, unknown id) → 400, transaction aborted, nobody notified", async () => {
    db.epic.findMany.mockResolvedValue([]);
    db.sprint.findMany.mockResolvedValue([]);
    db.task.findMany.mockResolvedValue([{ id: "t1", status: "todo" }]);
    db.task.upsert.mockImplementation(async ({ where }) => ({ id: where.id, status: "done" }));
    data.syncDependencies.mockResolvedValue({ ok: false, errors: ["blockedBy forms a cycle: t1 → t2 → t1"] });
    const res = await syncRoute.POST(req("POST", { tasks: [{ id: "t1", title: "a", status: "done", blockedBy: ["t2"] }] }, key));
    expect(res.status).toBe(400);
    expect((await res.json()).errors).toEqual(["blockedBy forms a cycle: t1 → t2 → t1"]);
    expect(data.notifyUnblocked).not.toHaveBeenCalled();
  });

  it("POST notifies unblocked tasks only for tasks the vault moved to done", async () => {
    db.epic.findMany.mockResolvedValue([]);
    db.sprint.findMany.mockResolvedValue([]);
    db.task.findMany.mockResolvedValue([
      { id: "t1", status: "review" }, { id: "t2", status: "done" }, { id: "t3", status: "todo" },
    ]);
    db.task.upsert.mockImplementation(async ({ where, update }) => ({ id: where.id, title: update.title, status: update.status }));
    const res = await syncRoute.POST(req("POST", { tasks: [
      { id: "t1", title: "a", status: "done" }, { id: "t2", title: "b", status: "done" },
      { id: "t3", title: "c", status: "review" }, { id: "t4", title: "new", status: "done" },
    ] }, key));
    expect(res.status).toBe(200);
    expect(data.notifyUnblocked).toHaveBeenCalledTimes(1);
    expect(data.notifyUnblocked).toHaveBeenCalledWith(expect.objectContaining({ id: "t1", title: "a" }), "obsidian-sync");
  });

  it("POST does not overwrite an existing sprint report", async () => {
    db.epic.findMany.mockResolvedValue([]);
    db.sprint.findMany.mockResolvedValue([{ id: "S1", status: "active" }]);
    db.task.findMany.mockResolvedValue([]);
    data.getSprint.mockResolvedValue({ id: "S1" });
    data.getSprintReport.mockResolvedValue({ sprintId: "S1" });
    await syncRoute.POST(req("POST", { sprints: [{ id: "S1", title: "S", status: "closed" }] }, key));
    expect(data.saveSprintReport).not.toHaveBeenCalled();
  });

  it("GET leaves out archived tasks and maps empty fields to undefined", async () => {
    const created = new Date("2026-12-01T10:00:00Z");
    db.task.findMany.mockResolvedValue([{
      id: "t1", title: "x", status: "todo", priority: "low", epicId: null, sprintId: "S1",
      assignee: null, tags: [], estimate: null, due: null, body: "", createdAt: created, updatedAt: created,
    }]);
    db.sprint.findMany.mockResolvedValue([]);
    db.epic.findMany.mockResolvedValue([]);
    db.taskDependency.findMany.mockResolvedValue([]);
    const res = await syncRoute.GET(req("GET", undefined, key));
    expect(db.task.findMany.mock.calls[0][0].where).toEqual({ archived: false });
    const [task] = (await res.json()).tasks;
    expect(task).toEqual({
      id: "t1", title: "x", status: "todo", priority: "low", sprint: "S1", tags: [], body: "", blockedBy: [],
      created: created.toISOString(), updated: created.toISOString(),
    });
  });

  it("GET exports blockedBy per task, archived blockers included", async () => {
    const created = new Date("2026-12-01T10:00:00Z");
    const row = (id: string) => ({
      id, title: id, status: "todo", priority: "low", epicId: null, sprintId: null,
      assignee: null, tags: [], estimate: null, due: null, body: "", createdAt: created, updatedAt: created,
    });
    db.task.findMany.mockResolvedValue([row("t1"), row("t2")]);
    db.sprint.findMany.mockResolvedValue([]);
    db.epic.findMany.mockResolvedValue([]);
    db.taskDependency.findMany.mockResolvedValue([
      { blockerId: "t2", blockedId: "t1" }, { blockerId: "old-archived", blockedId: "t1" },
    ]);
    const { tasks } = await (await syncRoute.GET(req("GET", undefined, key))).json();
    expect(db.taskDependency.findMany.mock.calls[0][0]).not.toHaveProperty("where");
    expect(tasks.map((t: { blockedBy: string[] }) => t.blockedBy)).toEqual([["old-archived", "t2"], []]);
  });
});

describe("account: change own password", () => {
  const stored = hashPassword("old-secret");
  const userRow = { passwordHash: stored.hash, passwordSalt: stored.salt };

  it("401 without session", async () => {
    auth.mockResolvedValue(null);
    const res = await passwordRoute.POST(req("POST", { current: "old-secret", next: "new-secret" }));
    expect(res.status).toBe(401);
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("400 on invalid payload, nothing read or written", async () => {
    auth.mockResolvedValue(member);
    const res = await passwordRoute.POST(req("POST", { current: "old-secret", next: "abc" }));
    expect(res.status).toBe(400);
    expect(db.user.findUnique).not.toHaveBeenCalled();
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("changes the password of the signed-in user (members too)", async () => {
    auth.mockResolvedValue(member);
    db.user.findUnique.mockResolvedValue(userRow);
    db.user.update.mockResolvedValue({});
    const res = await passwordRoute.POST(req("POST", { current: "old-secret", next: "new-secret" }));
    expect(res.status).toBe(200);
    expect(db.user.findUnique.mock.calls[0][0].where).toEqual({ id: "u-bob" });
    const { where, data: written } = db.user.update.mock.calls[0][0];
    expect(where).toEqual({ id: "u-bob" });
    expect(written.sessionVersion).toEqual({ increment: 1 });
    expect(verifyPassword("new-secret", written.passwordSalt, written.passwordHash)).toBe(true);
  });

  it("403 on wrong current password, 429 after 5 failures", async () => {
    auth.mockResolvedValue({ user: { ...member.user, id: "u-limit" } });
    db.user.findUnique.mockResolvedValue(userRow);
    for (let i = 0; i < 5; i++) {
      const res = await passwordRoute.POST(req("POST", { current: "wrong-one", next: "new-secret" }));
      expect(res.status).toBe(403);
    }
    const blocked = await passwordRoute.POST(req("POST", { current: "old-secret", next: "new-secret" }));
    expect(blocked.status).toBe(429);
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("404 when the user was deleted meanwhile", async () => {
    auth.mockResolvedValue(member);
    db.user.findUnique.mockResolvedValue(null);
    const res = await passwordRoute.POST(req("POST", { current: "old-secret", next: "new-secret" }));
    expect(res.status).toBe(404);
  });
});

describe("account: sign out everywhere", () => {
  it("401 without session", async () => {
    auth.mockResolvedValue(null);
    expect((await sessionsRoute.DELETE()).status).toBe(401);
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("bumps the session version of the signed-in user only", async () => {
    auth.mockResolvedValue(member);
    db.user.update.mockResolvedValue({});
    expect((await sessionsRoute.DELETE()).status).toBe(200);
    expect(db.user.update).toHaveBeenCalledWith({
      where: { id: "u-bob" }, data: { sessionVersion: { increment: 1 } },
    });
  });

  it("404 when the user is gone", async () => {
    auth.mockResolvedValue(member);
    db.user.update.mockRejectedValue(prismaError("P2025"));
    expect((await sessionsRoute.DELETE()).status).toBe(404);
  });
});

describe("account: notification preferences", () => {
  it("401 without session", async () => {
    auth.mockResolvedValue(null);
    expect((await prefsRoute.GET()).status).toBe(401);
    expect((await prefsRoute.PATCH(req("PATCH", { mutedNotifications: [] }))).status).toBe(401);
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("GET returns the own muted kinds, ignoring stale values", async () => {
    auth.mockResolvedValue(member);
    db.user.findUnique.mockResolvedValue({ mutedNotifications: ["due", "gone"], remindDueTomorrow: true });
    const res = await prefsRoute.GET();
    expect(await res.json()).toEqual({
      mutedNotifications: ["due"], remindDueTomorrow: true, theme: null, startPage: null,
    });
    expect(db.user.findUnique.mock.calls[0][0].where).toEqual({ id: "u-bob" });
  });

  it.each([
    [{ mutedNotifications: ["spam"] }, "Unknown notification kinds: spam"],
    [{ mutedNotifications: "due" },    "mutedNotifications must be an array"],
    [{ remindDueTomorrow: "yes" },     "remindDueTomorrow must be a boolean"],
    [{ theme: "sepia" },               "theme must be one of dark, light or null"],
    [{ startPage: "/admin" },          "startPage must be one of dashboard, board, backlog, calendar or null"],
    [{},                               "Nothing to update"],
    [[],                               "Invalid JSON body"],
  ])("PATCH %j → 400 %s", async (body, error) => {
    auth.mockResolvedValue(member);
    const res = await prefsRoute.PATCH(req("PATCH", body));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe(error);
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("PATCH writes the normalized list for the signed-in user", async () => {
    auth.mockResolvedValue(member);
    db.user.update.mockResolvedValue({ mutedNotifications: ["comment", "due"], remindDueTomorrow: false });
    const res = await prefsRoute.PATCH(req("PATCH", { mutedNotifications: ["due", "comment"] }));
    expect(res.status).toBe(200);
    expect(db.user.update.mock.calls[0][0]).toMatchObject({
      where: { id: "u-bob" }, data: { mutedNotifications: ["comment", "due"] },
    });
  });

  it("PATCH remindDueTomorrow leaves the muted list alone", async () => {
    auth.mockResolvedValue(member);
    db.user.update.mockResolvedValue({ mutedNotifications: [], remindDueTomorrow: true });
    expect((await prefsRoute.PATCH(req("PATCH", { remindDueTomorrow: true }))).status).toBe(200);
    expect(db.user.update.mock.calls[0][0].data).toEqual({ remindDueTomorrow: true });
  });

  it("PATCH theme/startPage: values set, null resets, other fields untouched", async () => {
    auth.mockResolvedValue(member);
    db.user.update.mockResolvedValue({
      mutedNotifications: [], remindDueTomorrow: false, theme: "light", startPage: null,
    });
    const res = await prefsRoute.PATCH(req("PATCH", { theme: "light", startPage: null }));
    expect(res.status).toBe(200);
    expect(db.user.update.mock.calls[0][0]).toMatchObject({
      where: { id: "u-bob" }, data: { theme: "light", startPage: null },
    });
    expect(db.user.update.mock.calls[0][0].data).not.toHaveProperty("mutedNotifications");
    expect(await res.json()).toMatchObject({ theme: "light", startPage: null });
  });
});

describe("password reset links", () => {
  const token = "ab".repeat(32);

  it("only admins create links", async () => {
    auth.mockResolvedValue(member);
    expect((await resetLinkRoute.POST(req("POST"), ctx("u-cy"))).status).toBe(403);
    auth.mockResolvedValue(null);
    expect((await resetLinkRoute.POST(req("POST"), ctx("u-cy"))).status).toBe(401);
    expect(db.passwordReset.create).not.toHaveBeenCalled();
  });

  it("404 for unknown users", async () => {
    db.user.findUnique.mockResolvedValue(null);
    expect((await resetLinkRoute.POST(req("POST"), ctx("u9"))).status).toBe(404);
    expect(db.passwordReset.create).not.toHaveBeenCalled();
  });

  it("replaces older unused links and stores only the token hash", async () => {
    db.user.findUnique.mockResolvedValue({ id: "u-cy" });
    db.passwordReset.deleteMany.mockResolvedValue({ count: 1 });
    db.passwordReset.create.mockResolvedValue({});
    const res = await resetLinkRoute.POST(req("POST"), ctx("u-cy"));
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.token).toMatch(/^[0-9a-f]{64}$/);
    expect(db.passwordReset.deleteMany).toHaveBeenCalledWith({ where: { userId: "u-cy", usedAt: null } });
    const created = db.passwordReset.create.mock.calls[0][0].data;
    expect(created).toMatchObject({ userId: "u-cy", createdBy: "ada", tokenHash: hashResetToken(json.token) });
    expect(JSON.stringify(created)).not.toContain(json.token);
  });

  it("410 for malformed tokens without touching the DB", async () => {
    const res = await resetRoute.POST(req("POST", { password: "secret1" }), tokenCtx("nope"));
    expect(res.status).toBe(410);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("400 for invalid passwords", async () => {
    const res = await resetRoute.POST(req("POST", { password: "123" }), tokenCtx(token));
    expect(res.status).toBe(400);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("410 when the link is used, expired or unknown", async () => {
    db.passwordReset.updateMany.mockResolvedValue({ count: 0 });
    const res = await resetRoute.POST(req("POST", { password: "secret1" }), tokenCtx(token));
    expect(res.status).toBe(410);
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("consumes the link, sets the password and ends all sessions", async () => {
    db.passwordReset.updateMany.mockResolvedValue({ count: 1 });
    db.passwordReset.findUnique.mockResolvedValue({ userId: "u-cy" });
    db.user.update.mockResolvedValue({ username: "cy" });
    const res = await resetRoute.POST(req("POST", { password: "secret1" }), tokenCtx(token));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ username: "cy" });
    const consume = db.passwordReset.updateMany.mock.calls[0][0];
    expect(consume.where).toMatchObject({ tokenHash: hashResetToken(token), usedAt: null });
    const { where, data: written } = db.user.update.mock.calls[0][0];
    expect(where).toEqual({ id: "u-cy" });
    expect(written.sessionVersion).toEqual({ increment: 1 });
    expect(verifyPassword("secret1", written.passwordSalt, written.passwordHash)).toBe(true);
  });
});
