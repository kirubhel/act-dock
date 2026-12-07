import { afterEach, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { askDevPortal, parseAnswer } from "../src/runner/dev-portal-ask";
import { Store } from "../src/runner/store";

const projects = [{ id: "p1", name: "Billing" }];
const tasks = [{ id: "t1", key: "BIL-1", title: "Fix login", status: "ToDo", projectId: "p1" }];
const reply = (changes: unknown[]) => JSON.stringify({ answer: "Here you go", changes });

test("proposed changes are named for the person and given safe defaults", () => {
  const out = parseAnswer(reply([
    { kind: "create", projectId: "p1", title: " Write docs ", priority: "nonsense" },
    { kind: "update", taskId: "t1", status: "inprogress" },
  ]), projects, tasks);
  expect(out.changes).toEqual([
    { kind: "create", projectId: "p1", projectName: "Billing", title: "Write docs", priority: "Medium", type: "Task" },
    { kind: "update", taskId: "t1", projectName: "Billing", taskTitle: "Fix login", key: "BIL-1", status: "InProgress" },
  ]);
  expect(out.skipped).toBe(0);
});

test("unknown ids, deletes and empty updates are dropped and counted", () => {
  const out = parseAnswer(reply([
    { kind: "create", projectId: "other", title: "x" },
    { kind: "update", taskId: "missing", status: "Closed" },
    { kind: "delete", taskId: "t1" },
    { kind: "update", taskId: "t1" },
    null,
  ]), projects, tasks);
  expect(out.changes).toEqual([]);
  expect(out.skipped).toBe(5);
});

test("a prose reply is shown with nothing to confirm", () => {
  expect(parseAnswer("Nothing is overdue.", projects, tasks)).toEqual({ answer: "Nothing is overdue.", changes: [], skipped: 0 });
});

const temporary: string[] = [];
afterEach(async () => { for (const path of temporary.splice(0)) await rm(path, { recursive: true, force: true }); });

test("Ask can inspect a saved local project without a portal connection", async () => {
  const path = await mkdtemp(join(tmpdir(), "act-dock-ask-"));
  temporary.push(path);
  await writeFile(join(path, "README.md"), "This is the billing service.");
  const store = new Store(path);
  store.putProject({ id: "local", name: "Billing local", path, defaults: {} });
  const inputs: string[] = [];
  const run = async (_prompt: string, stdin: string) => {
    inputs.push(stdin);
    return inputs.length === 1
      ? JSON.stringify({ lookup: { projectId: "local", kind: "file", path: "README.md" } })
      : JSON.stringify({ answer: "Billing service, from README.md", changes: [] });
  };
  try {
    const answer = await askDevPortal(store, { question: "What does Billing do?", localProjectId: "local" }, run);
    expect(answer.answer).toContain("Billing service");
    expect(inputs[1]).toContain("This is the billing service.");
  } finally { store.close(); }
});

test("metadata proposals require a linked local project and observed origin", () => {
  const locals = [{ id: "local", name: "Billing local", devPortalProjectId: "p1", devPortalBaseUrl: "https://portal.example.com/api/v1" }];
  const metadata = { locals, baseUrl: "https://portal.example.com/api/v1", origins: new Map([["local", "https://git.example.com/team/billing.git"]]) };
  const change = { kind: "project", localProjectId: "local", projectId: "p1", description: "Billing API", repositoryUrl: "https://git.example.com/team/billing.git" };
  expect(parseAnswer(reply([change]), projects, tasks, metadata).changes).toHaveLength(1);
  expect(parseAnswer(reply([{ ...change, repositoryUrl: "https://evil.example/repo" }]), projects, tasks, metadata).changes).toHaveLength(0);
  expect(parseAnswer(reply([change]), projects, tasks, { ...metadata, locals: [] }).changes).toHaveLength(0);
});

test("Ask stops repeated repository lookups at a fixed limit", async () => {
  const path = await mkdtemp(join(tmpdir(), "act-dock-ask-limit-"));
  temporary.push(path);
  const store = new Store(path);
  store.putProject({ id: "local", name: "Local", path, defaults: {} });
  let calls = 0;
  try {
    await expect(askDevPortal(store, { question: "Inspect forever" }, async () => {
      calls++;
      return JSON.stringify({ lookup: { projectId: "local", kind: "tree" } });
    })).rejects.toThrow("Too many project lookups");
    expect(calls).toBe(9);
  } finally { store.close(); }
});

test("a selected local project can propose tasks only for its linked portal project", () => {
  const metadata = { localProjectId: "local", baseUrl: "https://portal.example.com/api/v1",
    locals: [{ id: "local", name: "Billing local", devPortalProjectId: "p1", devPortalBaseUrl: "https://portal.example.com/api/v1" }],
    origins: new Map<string, string>() };
  const other = { id: "p2", name: "Other" };
  const changes = [{ kind: "create", projectId: "p2", title: "Wrong target" },
    { kind: "create", projectId: "p1", title: "Right target" }];
  const answer = parseAnswer(reply(changes), [...projects, other], tasks, metadata);
  expect(answer.changes).toHaveLength(1);
  expect(answer.changes[0]?.kind === "create" && answer.changes[0].projectId).toBe("p1");
});
