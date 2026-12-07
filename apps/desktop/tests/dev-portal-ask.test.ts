import { expect, test } from "bun:test";
import { parseAnswer } from "../src/runner/dev-portal-ask";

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
