import { afterEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../src/runner/store";
import { putDevPortalConfig, createDevPortalProject, linkDevPortalProject } from "../src/runner/dev-portal";
import {
  addDevPortalTaskComment, createDevPortalGroup, createDevPortalSubGroup, deleteDevPortalProject, deleteDevPortalTask,
  getDevPortalTask, inviteDevPortalMember, listDevPortalGroups, listDevPortalSubGroups, moveDevPortalProject,
  removeDevPortalMember, setDevPortalMemberRole, setDevPortalTaskStatus, updateDevPortalGroup, updateDevPortalProject,
  updateDevPortalTask,
} from "../src/runner/dev-portal-actions";

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });
const BASE = "https://portal.example.com/api/v1";
const ok = (data: unknown, meta?: unknown) => Response.json({ status: "SUCCESS", data, ...(meta ? { meta } : {}) });

type Call = { method: string; path: string; body?: Record<string, unknown> };
/** A fake portal: answers by "METHOD /path" and records what was sent. */
function portal(routes: Record<string, unknown | ((call: Call) => unknown)>): Call[] {
  const calls: Call[] = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const call: Call = { method: init?.method || "GET", path: String(url).slice(BASE.length),
      ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) };
    calls.push(call);
    const route = routes[`${call.method} ${call.path}`];
    if (route === undefined) return new Response("{}", { status: 404 });
    return ok(typeof route === "function" ? (route as (c: Call) => unknown)(call) : route);
  }) as typeof fetch;
  return calls;
}
async function withStore(run: (store: Store) => Promise<void>) {
  const directory = await mkdtemp(join(tmpdir(), "act-dock-portal-actions-"));
  const store = new Store(directory);
  try {
    store.putProject({ id: "local", path: directory, name: "Local", category: "Group", defaults: {} });
    putDevPortalConfig(store, { baseUrl: BASE, token: "mdp_token" });
    await run(store);
  } finally { store.close(); await rm(directory, { recursive: true, force: true }); }
}

test("creating a project sends the group, subgroup, description and repository, and drops blanks", async () => {
  await withStore(async (store) => {
    const calls = portal({ "POST /projects": { id: "p1" } });
    const created = await createDevPortalProject(store, " Billing ", { description: "Invoices", groupId: "g1", subGroupId: "", repositoryUrl: undefined });
    expect(calls[0].body).toEqual({ name: "Billing", description: "Invoices", groupId: "g1" });
    expect(created).toMatchObject({ id: "p1", name: "Billing", groupId: "g1" });
  });
});

test("editing a project keeps every field the edit does not name, so a rename never clears the group", async () => {
  await withStore(async (store) => {
    const current = { id: "p1", name: "Old", description: "Keep me", repositoryUrl: "https://git.example.com/a", visibility: "Private", isActive: true, groupId: "g1", subGroupId: "s1" };
    const calls = portal({ "GET /projects/p1": current, "PUT /projects/p1": {} });
    await updateDevPortalProject(store, "p1", { name: "New" });
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({
      name: "New", description: "Keep me", repositoryUrl: "https://git.example.com/a", visibility: "Private", avatar: null,
      isActive: true, groupId: "g1", subGroupId: "s1",
    });
    await updateDevPortalProject(store, "p1", { description: "", isActive: false });
    const put = calls.filter((c) => c.method === "PUT")[1].body!;
    expect(put).toMatchObject({ name: "Old", description: null, isActive: false, groupId: "g1" });
    await expect(updateDevPortalProject(store, "p1", { name: "x".repeat(64) })).rejects.toThrow("1 to 63");
  });
});

test("deleting a project unlinks the local folders that pointed at it, and only those", async () => {
  await withStore(async (store) => {
    portal({ "GET /projects": [{ id: "p1", name: "One" }, { id: "p2", name: "Two" }], "DELETE /projects/p1": {} });
    await linkDevPortalProject(store, "local", "p1");
    store.putProject({ ...store.project("local"), id: "other", path: join(store.project("local").path, "other"), name: "Other", devPortalProjectId: "p2", devPortalBaseUrl: BASE });
    const result = await deleteDevPortalProject(store, "p1");
    expect(result).toEqual({ unlinked: ["local"] });
    expect(store.project("local").devPortalProjectId).toBeUndefined();
    expect(store.project("other").devPortalProjectId).toBe("p2");
  });
});

test("moving a project needs a destination", async () => {
  await withStore(async (store) => {
    const calls = portal({ "POST /projects/p1/move": {}, "GET /projects/p1": { id: "p1", name: "One", groupId: "g2" } });
    await expect(moveDevPortalProject(store, "p1", {})).rejects.toThrow("Choose a group");
    expect((await moveDevPortalProject(store, "p1", { groupId: "g2" })).groupId).toBe("g2");
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ targetGroupId: "g2" });
  });
});

test("removing a member and changing a role address the membership record, not the user", async () => {
  await withStore(async (store) => {
    const members = [{ id: "m-1", userId: "u1", userName: "Ada", roleName: "Developer" }, { id: "m-2", userId: "u2", userName: "Bo" }];
    const calls = portal({
      "GET /projects/p1/members": members, "DELETE /projects/p1/members/m-1": {}, "PUT /projects/p1/members/m-2/role": {}, "GET /roles": [{ id: "r9", name: "Lead" }],
    });
    await removeDevPortalMember(store, { remoteId: "p1" }, "u1");
    expect(calls.some((c) => c.method === "DELETE" && c.path === "/projects/p1/members/m-1")).toBe(true);
    await setDevPortalMemberRole(store, { remoteId: "p1" }, "u2", "r9");
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ role: "Lead", roleId: "r9" });
    await expect(removeDevPortalMember(store, { remoteId: "p1" }, "nobody")).rejects.toThrow("not a member");
  });
});

test("a member without a membership ID cannot be removed by guesswork", async () => {
  await withStore(async (store) => {
    const calls = portal({ "GET /projects/p1/members": [{ userId: "u1", userName: "Ada" }] });
    await expect(removeDevPortalMember(store, { remoteId: "p1" }, "u1")).rejects.toThrow("membership ID");
    expect(calls.every((c) => c.method === "GET")).toBe(true);
  });
});

test("inviting by email validates the address and normalises it", async () => {
  await withStore(async (store) => {
    const calls = portal({ "POST /projects/p1/invite": {} });
    await expect(inviteDevPortalMember(store, { remoteId: "p1" }, "not-an-email", "r1")).rejects.toThrow("valid email");
    expect(calls).toHaveLength(0);
    await inviteDevPortalMember(store, { remoteId: "p1" }, " New@Example.COM ", "r1");
    expect(calls[0].body).toEqual({ nodeType: "project", email: "new@example.com", roleId: "r1" });
  });
});

test("groups and subgroups list across pages, create and rename without losing the description", async () => {
  await withStore(async (store) => {
    const calls = portal({
      "GET /groups": (c: Call) => c.path === "/groups" ? [{ id: "g1", name: "Core", projectCount: 3 }] : [],
      "POST /groups": { id: "g2" },
      "GET /subgroups?groupId=g1": [{ id: "s1", name: "API", groupId: "g1" }],
      "POST /subgroups": { id: "s2" },
      "GET /groups/g1": { id: "g1", name: "Core", description: "Keep", avatar: null, isActive: true },
      "PUT /groups/g1": {},
    });
    expect(await listDevPortalGroups(store)).toEqual([{ id: "g1", name: "Core", projectCount: 3 }]);
    expect(await listDevPortalSubGroups(store, "g1")).toEqual([{ id: "s1", name: "API", groupId: "g1" }]);
    expect(await createDevPortalGroup(store, { name: " Ops " })).toEqual({ id: "g2", name: "Ops" });
    expect(calls.find((c) => c.path === "/groups" && c.method === "POST")?.body).toEqual({ name: "Ops" });
    expect(await createDevPortalSubGroup(store, { groupId: "g1", name: "Web", parentSubGroupId: "s1" })).toMatchObject({ id: "s2", groupId: "g1", parentSubGroupId: "s1" });
    await updateDevPortalGroup(store, "g1", { name: "Core platform" });
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ name: "Core platform", description: "Keep", avatar: null, isActive: true });
    await expect(createDevPortalGroup(store, { name: "  " })).rejects.toThrow("1 to 100");
  });
});

const issue = {
  id: "i1", projectId: "p1", title: "Fix login", status: "ToDo", priority: "High", type: "Bug", description: "Broken",
  assignedTo: "u1", assignedToName: "Ada", dueDate: "2026-12-10T00:00:00Z",
  comments: [{ id: "c1", userName: "Bo", content: "On it", createdAt: "2026-12-04T10:00:00Z", isEdited: true }],
  statusHistory: [{ oldStatus: "Open", newStatus: "ToDo", changedByName: "Ada", reason: "triaged", changedAt: "2026-12-03T10:00:00Z" }],
  attachments: [{ id: "a1", fileName: "log.txt" }],
};

test("task detail carries comments, status history and attachments", async () => {
  await withStore(async (store) => {
    portal({ "GET /issues/i1": issue });
    const task = await getDevPortalTask(store, "i1");
    expect(task).toMatchObject({ id: "i1", title: "Fix login", description: "Broken", assigneeName: "Ada" });
    expect(task.comments).toEqual([{ id: "c1", author: "Bo", content: "On it", createdAt: "2026-12-04T10:00:00Z", edited: true }]);
    expect(task.history[0]).toEqual({ from: "Open", to: "ToDo", by: "Ada", reason: "triaged", at: "2026-12-03T10:00:00Z" });
    expect(task.attachments).toEqual([{ id: "a1", fileName: "log.txt" }]);
  });
});

test("editing a task sends the whole record with only the requested change, and checks a new assignee belongs to the project", async () => {
  await withStore(async (store) => {
    const calls = portal({
      "GET /issues/i1": issue, "PUT /issues/i1": {},
      "GET /projects/p1/members": [{ id: "m1", userId: "u2", userName: "Bo" }],
    });
    await updateDevPortalTask(store, "i1", { priority: "Low" });
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({
      title: "Fix login", description: "Broken", priority: "Low", type: "Bug", assignedTo: "u1", dueDate: "2026-12-10T00:00:00Z",
    });
    await updateDevPortalTask(store, "i1", { assignedTo: null, dueDate: null });
    expect(calls.filter((c) => c.method === "PUT")[1].body).toMatchObject({ assignedTo: null, dueDate: null, priority: "High" });
    const puts = calls.filter((c) => c.method === "PUT").length;
    await expect(updateDevPortalTask(store, "i1", { assignedTo: "stranger" })).rejects.toThrow("current member");
    expect(calls.filter((c) => c.method === "PUT")).toHaveLength(puts);
    await updateDevPortalTask(store, "i1", { assignedTo: "u2" });
    expect(calls.filter((c) => c.method === "PUT").at(-1)?.body).toMatchObject({ assignedTo: "u2" });
  });
});

test("status changes, comments and deletes go to the task's own endpoints", async () => {
  await withStore(async (store) => {
    const calls = portal({
      "GET /issues/i1": issue, "PUT /issues/i1/status": {}, "POST /issues/i1/comments": "c2", "DELETE /issues/i1": {},
    });
    await setDevPortalTaskStatus(store, "i1", "InProgress", " started ");
    expect(calls.find((c) => c.path === "/issues/i1/status")?.body).toEqual({ status: "InProgress", reason: "started" });
    await addDevPortalTaskComment(store, "i1", " Looks good ");
    expect(calls.find((c) => c.path === "/issues/i1/comments")?.body).toEqual({ content: "Looks good" });
    await expect(addDevPortalTaskComment(store, "i1", "   ")).rejects.toThrow();
    expect(await deleteDevPortalTask(store, "i1")).toBeNull();
    expect(calls.at(-1)).toMatchObject({ method: "DELETE", path: "/issues/i1" });
  });
});

test("a 409 is reported as a conflict, not as a member problem", async () => {
  await withStore(async (store) => {
    globalThis.fetch = (async () => new Response("{}", { status: 409 })) as unknown as typeof fetch;
    await expect(createDevPortalGroup(store, { name: "Core" })).rejects.toThrow("conflict");
  });
});

test("a refused write carries the portal's own reason", async () => {
  await withStore(async (store) => {
    globalThis.fetch = (async () => Response.json({ title: "Not Found", detail: "Role not found." }, { status: 404 })) as unknown as typeof fetch;
    await expect(inviteDevPortalMember(store, { remoteId: "p1" }, "a@example.com", "r1")).rejects.toThrow("HTTP 404: Role not found.");
  });
});
