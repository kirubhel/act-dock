import { afterEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../src/runner/store";
import {
  normalizePortalUrl, getDevPortalConfig, putDevPortalConfig, checkDevPortalConnection,
  listDevPortalProjects, createDevPortalProject, linkDevPortalProject, unlinkDevPortalProject,
  listDevPortalUsers, listDevPortalRoles, listDevPortalMembers, addDevPortalMember,
  createDevPortalIssue, listDevPortalTasks, publishDevPortalProject,
} from "../src/runner/dev-portal";
import { listMembers } from "../src/runner/team-members";

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

async function withStore(run: (store: Store) => Promise<void>) {
  const directory = await mkdtemp(join(tmpdir(), "act-dock-portal-"));
  const store = new Store(directory);
  try {
    store.putProject({ id: "local", path: directory, name: "Local", category: "Group", defaults: {} });
    await run(store);
  } finally {
    store.close();
    await rm(directory, { recursive: true, force: true });
  }
}

const ok = (data: unknown, meta?: unknown) => Response.json({ status: "SUCCESS", data, ...(meta ? { meta } : {}) });

test("portal URL accepts HTTPS and loopback only, with a fixed API path", () => {
  expect(normalizePortalUrl("https://portal.example.com/api/v1/")).toBe("https://portal.example.com/api/v1");
  expect(normalizePortalUrl("http://localhost:3000/api/v1")).toBe("http://localhost:3000/api/v1");
  for (const input of ["http://portal.example.com/api/v1", "https://user:pass@portal.example.com/api/v1", "https://portal.example.com/other", "https://portal.example.com/api/v1?x=1", "https://portal.example.com/api/v1#x"])
    expect(() => normalizePortalUrl(input)).toThrow();
});

test("connection stores PAT privately and checks projects without forwarding redirects", async () => {
  await withStore(async (store) => {
    putDevPortalConfig(store, { baseUrl: "https://portal.example.com/api/v1", token: "mdp_secret-canary" });
    expect(getDevPortalConfig(store)).toEqual({ baseUrl: "https://portal.example.com/api/v1", tokenConfigured: true });
    expect(JSON.stringify(store.db.query("SELECT value FROM installation").all())).not.toContain("mdp_secret-canary");
    const calls: { url: string; init?: RequestInit }[] = [];
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return ok([{ id: "remote", name: "Remote" }]);
    }) as typeof fetch;
    expect(await checkDevPortalConnection(store)).toEqual({ connected: true, projectCount: 1 });
    expect(calls[0].url).toBe("https://portal.example.com/api/v1/projects");
    expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe("Bearer mdp_secret-canary");
    expect(calls[0].init?.redirect).toBe("manual");
    globalThis.fetch = (async () => new Response(null, { status: 302, headers: { Location: "https://evil.example/steal" } })) as unknown as typeof fetch;
    await expect(checkDevPortalConnection(store)).rejects.toThrow("redirect");
  });
});

test("changing the API origin requires a replacement PAT", async () => {
  await withStore(async (store) => {
    putDevPortalConfig(store, { baseUrl: "https://one.example.com/api/v1", token: "mdp_first" });
    expect(() => putDevPortalConfig(store, { baseUrl: "https://two.example.com/api/v1" })).toThrow("token");
    expect(getDevPortalConfig(store).baseUrl).toBe("https://one.example.com/api/v1");
  });
});

test("oversized responses stop reading before the whole body is buffered", async () => {
  await withStore(async (store) => {
    putDevPortalConfig(store, { baseUrl: "https://portal.example.com/api/v1", token: "mdp_test" });
    let pulls = 0;
    globalThis.fetch = (async () => new Response(new ReadableStream({
      pull(controller) {
        pulls++;
        if (pulls > 100) controller.close();
        else controller.enqueue(new Uint8Array(600_000));
      },
    }))) as unknown as typeof fetch;
    await expect(checkDevPortalConnection(store)).rejects.toThrow("too much data");
    expect(pulls).toBeLessThan(10);
  });
});

test("project linking uses a selected remote ID and never changes remote data on unlink", async () => {
  await withStore(async (store) => {
    putDevPortalConfig(store, { baseUrl: "https://portal.example.com/api/v1", token: "mdp_test" });
    globalThis.fetch = (async () => ok([{ id: "remote-1", name: "Same" }, { id: "remote-2", name: "Same" }])) as unknown as typeof fetch;
    expect(await listDevPortalProjects(store)).toHaveLength(2);
    expect((await linkDevPortalProject(store, "local", "remote-2")).devPortalProjectId).toBe("remote-2");
    expect(store.project("local").devPortalBaseUrl).toBe("https://portal.example.com/api/v1");
    expect((await unlinkDevPortalProject(store, "local")).devPortalProjectId).toBeUndefined();
    await expect(linkDevPortalProject(store, "local", "missing")).rejects.toThrow();
  });
});

test("project creation sends a name and returns the portal project for linking", async () => {
  await withStore(async (store) => {
    putDevPortalConfig(store, { baseUrl: "https://portal.example.com/api/v1", token: "mdp_test" });
    const calls: { url: string; init?: RequestInit }[] = [];
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return Response.json({ success: true, data: "remote-created" }, { status: 201 });
    }) as typeof fetch;
    expect(await createDevPortalProject(store, "New Project")).toEqual({ id: "remote-created", name: "New Project" });
    expect(calls[0].url).toBe("https://portal.example.com/api/v1/projects");
    expect(calls[0].init?.method).toBe("POST");
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ name: "New Project" });
    await expect(createDevPortalProject(store, " ")).rejects.toThrow("name");
  });
});

test("a link cannot follow a changed Dev Portal origin", async () => {
  await withStore(async (store) => {
    putDevPortalConfig(store, { baseUrl: "https://one.example.com/api/v1", token: "mdp_one" });
    globalThis.fetch = (async () => ok([{ id: "shared-id", name: "Project" }])) as unknown as typeof fetch;
    await linkDevPortalProject(store, "local", "shared-id");
    putDevPortalConfig(store, { baseUrl: "https://two.example.com/api/v1", token: "mdp_two" });
    await expect(listDevPortalMembers(store, "local")).rejects.toThrow("relink");
  });
});

test("a delayed link does not restore stale local project metadata", async () => {
  await withStore(async (store) => {
    putDevPortalConfig(store, { baseUrl: "https://portal.example.com/api/v1", token: "mdp_test" });
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    globalThis.fetch = (async () => { await held; return ok([{ id: "remote", name: "Remote" }]); }) as unknown as typeof fetch;
    const linking = linkDevPortalProject(store, "local", "remote");
    store.putProject({ ...store.project("local"), name: "Renamed during fetch" });
    release();
    expect((await linking).name).toBe("Renamed during fetch");
  });
});

test("project listing follows pagination metadata without relying on duplicate names", async () => {
  await withStore(async (store) => {
    putDevPortalConfig(store, { baseUrl: "https://portal.example.com/api/v1", token: "mdp_test" });
    const urls: string[] = [];
    globalThis.fetch = (async (url: string | URL | Request) => {
      urls.push(String(url));
      return Response.json({ data: [{ id: urls.length === 1 ? "one" : "two", name: "Same" }],
        meta: { page: urls.length, hasNextPage: urls.length === 1 } });
    }) as typeof fetch;
    expect(await listDevPortalProjects(store)).toEqual([{ id: "one", name: "Same" }, { id: "two", name: "Same" }]);
    expect(urls).toEqual([
      "https://portal.example.com/api/v1/projects",
      "https://portal.example.com/api/v1/projects?page=2&pageSize=20",
    ]);
  });
});

test("member add sends selected user and role IDs and mirrors an email to local Team", async () => {
  await withStore(async (store) => {
    putDevPortalConfig(store, { baseUrl: "https://portal.example.com/api/v1", token: "mdp_test" });
    store.putProject({ ...store.project("local"), devPortalProjectId: "remote", devPortalBaseUrl: "https://portal.example.com/api/v1" });
    const requests: { url: string; init?: RequestInit }[] = [];
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      requests.push({ url: String(url), init });
      if (String(url).includes("/users")) return ok([{ id: "u1", name: "Ann", email: "ann@example.com" }]);
      if (String(url).includes("/roles")) return ok([{ id: "r1", name: "Member", isActive: true }]);
      if (init?.method === "POST") return ok({ userId: "u1", userName: "Ann", userEmail: "ann@example.com", roleId: "r1" });
      return ok([]);
    }) as typeof fetch;
    expect(await listDevPortalUsers(store)).toEqual([{ id: "u1", name: "Ann", email: "ann@example.com" }]);
    expect(await listDevPortalRoles(store)).toEqual([{ id: "r1", name: "Member" }]);
    await addDevPortalMember(store, "local", "u1", "r1");
    const post = requests.find((r) => r.init?.method === "POST")!;
    expect(post.url).toBe("https://portal.example.com/api/v1/projects/remote/members");
    expect(JSON.parse(String(post.init?.body))).toEqual({ userId: "u1", role: "Member" });
    expect(listMembers(store, { projectId: "local" }).members).toMatchObject([{ name: "Ann", email: "ann@example.com", scope: "project" }]);
    expect(await listDevPortalMembers(store, "local")).toEqual([]);
  });
});

test("issue creation resolves linked project and rejects an assignee outside its members", async () => {
  await withStore(async (store) => {
    putDevPortalConfig(store, { baseUrl: "https://portal.example.com/api/v1", token: "mdp_test" });
    store.putProject({ ...store.project("local"), devPortalProjectId: "remote", devPortalBaseUrl: "https://portal.example.com/api/v1" });
    const requests: { url: string; init?: RequestInit }[] = [];
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      requests.push({ url: String(url), init });
      if (String(url).includes("/members")) return ok([{ userId: "u1", userName: "Ann", userEmail: "ann@example.com" }]);
      return ok({ id: "issue-1" });
    }) as typeof fetch;
    await expect(createDevPortalIssue(store, "local", { title: "Deploy", priority: "High", type: "Task", assignedTo: "stranger" })).rejects.toThrow("member");
    expect(requests.some((r) => r.init?.method === "POST")).toBe(false);
    expect(await createDevPortalIssue(store, "local", { title: "Deploy", priority: "High", type: "Task", assignedTo: "u1" })).toEqual({ id: "issue-1" });
    const post = requests.find((r) => r.init?.method === "POST")!;
    expect(JSON.parse(String(post.init?.body))).toEqual({ projectId: "remote", title: "Deploy", priority: "High", type: "Task", assignedTo: "u1" });
  });
});

test("a successful member write stays successful when the refresh fails", async () => {
  await withStore(async (store) => {
    putDevPortalConfig(store, { baseUrl: "https://portal.example.com/api/v1", token: "mdp_test" });
    store.putProject({ ...store.project("local"), devPortalProjectId: "remote", devPortalBaseUrl: "https://portal.example.com/api/v1" });
    let memberReads = 0;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).includes("/users")) return ok([{ id: "u1", name: "Ann", email: "ann@example.com" }]);
      if (String(url).includes("/roles")) return ok([{ id: "r1", name: "Member" }]);
      if (init?.method === "POST") return ok({ id: "membership-1" });
      memberReads++;
      return memberReads === 1 ? ok([{ userId: "u2", userName: "Bob", userEmail: "bob@example.com" }]) : new Response(null, { status: 503 });
    }) as typeof fetch;
    expect(await addDevPortalMember(store, "local", "u1", "r1")).toEqual([
      { userId: "u2", name: "Bob", email: "bob@example.com" },
      { userId: "u1", name: "Ann", email: "ann@example.com", roleName: "Member" },
    ]);
    expect(memberReads).toBe(2);
  });
});

test("paged project members remain valid task assignees", async () => {
  await withStore(async (store) => {
    putDevPortalConfig(store, { baseUrl: "https://portal.example.com/api/v1", token: "mdp_test" });
    store.putProject({ ...store.project("local"), devPortalProjectId: "remote", devPortalBaseUrl: "https://portal.example.com/api/v1" });
    const urls: string[] = [];
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      urls.push(String(url));
      if (String(url).includes("/members")) return Response.json({ data: [{ userId: urls.length === 1 ? "u1" : "u2", userName: urls.length === 1 ? "Ann" : "Bob" }],
        meta: { hasNextPage: urls.length === 1 } });
      if (init?.method === "POST") return ok({ id: "issue-2", url: "https://evil.example/issue-2" });
      return ok({ id: "issue-2" });
    }) as typeof fetch;
    expect((await listDevPortalMembers(store, "local")).map((m) => m.userId)).toEqual(["u1", "u2"]);
    expect(await createDevPortalIssue(store, "local", { title: "Deploy", priority: "High", type: "Task", assignedTo: "u2" })).toEqual({ id: "issue-2" });
  });
});

test("role lookup includes later pages", async () => {
  await withStore(async (store) => {
    putDevPortalConfig(store, { baseUrl: "https://portal.example.com/api/v1", token: "mdp_test" });
    let page = 0;
    globalThis.fetch = (async () => {
      page++;
      return Response.json({ data: [{ id: `role-${page}`, name: `Role ${page}` }], meta: { hasNextPage: page === 1 } });
    }) as unknown as typeof fetch;
    expect(await listDevPortalRoles(store)).toEqual([{ id: "role-1", name: "Role 1" }, { id: "role-2", name: "Role 2" }]);
  });
});

test("user lookup follows portal pagination even when the server returns fewer than requested", async () => {
  await withStore(async (store) => {
    putDevPortalConfig(store, { baseUrl: "https://portal.example.com/api/v1", token: "mdp_test" });
    let page = 0;
    globalThis.fetch = (async () => {
      page++;
      return Response.json({ data: [{ id: `user-${page}`, name: `User ${page}` }], meta: { hasNextPage: page === 1 } });
    }) as unknown as typeof fetch;
    expect(await listDevPortalUsers(store)).toHaveLength(2);
  });
});

test("an unavailable roles endpoint explains why member assignment is blocked", async () => {
  await withStore(async (store) => {
    putDevPortalConfig(store, { baseUrl: "https://portal.example.com/api/v1", token: "mdp_test" });
    globalThis.fetch = (async () => new Response(null, { status: 404 })) as unknown as typeof fetch;
    await expect(listDevPortalRoles(store)).rejects.toThrow("roles endpoint");
  });
});

test("tasks come from the portal's issue list, for every project or one", async () => {
  await withStore(async (store) => {
    putDevPortalConfig(store, { baseUrl: "https://portal.example.com/api/v1", token: "mdp_test" });
    const urls: string[] = [];
    globalThis.fetch = (async (url: string | URL | Request) => {
      urls.push(String(url));
      return ok([
        { id: "t1", issueKey: "ERP-1", projectId: "p1", projectName: "ERP", title: "Fix login", status: "InProgress", priority: "High", type: "Bug",
          assignedTo: "u1", assignedToName: "Sara", assignedToEmail: "sara@example.com", dueDate: "2026-12-10T00:00:00Z", createdAt: "2026-12-01T00:00:00Z", commentCount: 2 },
        { id: "t2", projectId: "p2", title: "Write docs", status: "Closed" },
      ]);
    }) as unknown as typeof fetch;
    const all = await listDevPortalTasks(store);
    expect(urls[0]).toBe("https://portal.example.com/api/v1/issues");
    expect(all[0]).toMatchObject({ id: "t1", key: "ERP-1", projectId: "p1", projectName: "ERP", status: "InProgress", assigneeName: "Sara", commentCount: 2 });
    expect(all[1]).toEqual({ id: "t2", title: "Write docs", status: "Closed", projectId: "p2" });
    await listDevPortalTasks(store, "p 1");
    expect(urls[1]).toBe("https://portal.example.com/api/v1/issues?projectId=p%201");
    globalThis.fetch = (async () => ok([{ id: "t3", title: "No project", status: "ToDo" }])) as unknown as typeof fetch;
    await expect(listDevPortalTasks(store)).rejects.toThrow("project ID");
  });
});

test("a local project is created in the portal under its own name and linked in one step", async () => {
  await withStore(async (store) => {
    putDevPortalConfig(store, { baseUrl: "https://portal.example.com/api/v1", token: "mdp_test" });
    const created: unknown[] = [];
    let projects = [{ id: "other", name: "Other" }];
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === "POST") { created.push(JSON.parse(String(init.body))); projects = [...projects, { id: "new-id", name: "Local" }]; return Response.json({ success: true, data: "new-id" }, { status: 201 }); }
      return ok(projects);
    }) as unknown as typeof fetch;
    const linked = await publishDevPortalProject(store, "local");
    expect(created).toEqual([{ name: "Local" }]);
    expect(linked).toMatchObject({ id: "local", devPortalProjectId: "new-id", devPortalBaseUrl: "https://portal.example.com/api/v1" });
    await expect(publishDevPortalProject(store, "local")).rejects.toThrow("already linked");
  });
});

test("publishing refuses a name the portal already has, so no duplicate project is created", async () => {
  await withStore(async (store) => {
    putDevPortalConfig(store, { baseUrl: "https://portal.example.com/api/v1", token: "mdp_test" });
    let posted = false;
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === "POST") posted = true;
      return ok([{ id: "x", name: "local" }]);
    }) as unknown as typeof fetch;
    await expect(publishDevPortalProject(store, "local")).rejects.toThrow("Link this folder");
    expect(posted).toBe(false);
  });
});

test("members can be listed and added by portal project ID without a local link", async () => {
  await withStore(async (store) => {
    putDevPortalConfig(store, { baseUrl: "https://portal.example.com/api/v1", token: "mdp_test" });
    const calls: { url: string; method?: string; body?: unknown }[] = [];
    let members: unknown[] = [];
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      calls.push({ url: u, method: init?.method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (init?.method === "POST") { members = [{ userId: "u1", userName: "Sara", roleName: "Developer" }]; return ok(true); }
      if (u.includes("/users")) return ok([{ id: "u1", name: "Sara", email: "sara@example.com" }], { hasNextPage: false });
      if (u.includes("/roles")) return ok([{ id: "r1", name: "Developer" }]);
      return ok(members);
    }) as unknown as typeof fetch;
    const after = await addDevPortalMember(store, { remoteId: "remote-9" }, "u1", "r1");
    expect(after).toEqual([{ userId: "u1", name: "Sara", roleName: "Developer" }]);
    expect(calls.find((c) => c.method === "POST")).toMatchObject({ url: "https://portal.example.com/api/v1/projects/remote-9/members", body: { userId: "u1", role: "Developer" } });
    expect(listMembers(store, { projectId: "local" }).members).toEqual([]);
  });
});
