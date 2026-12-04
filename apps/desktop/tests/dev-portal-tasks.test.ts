import { expect, test } from "bun:test";
import { dueDateToInput, dueDateToPortal, filterTasks, groupByProject, isOverdue, matchingTasks, sortTasks, statusChoices, statusLabel, taskPhase } from "../src/mainview/lib/dev-portal-tasks";
import type { DevPortalTask } from "../src/shared/contracts";

const task = (id: string, projectId: string, status: string, extra: Partial<DevPortalTask> = {}): DevPortalTask => ({ id, title: `Task ${id}`, projectId, status, ...extra });

test("portal statuses fold into to do, in progress and done, whatever their spelling", () => {
  for (const s of ["ToDo", "Open", "Reopened", "Backlog", "something new"]) expect(taskPhase(s)).toBe("todo");
  for (const s of ["InProgress", "In Progress", "in_progress", "Assigned"]) expect(taskPhase(s)).toBe("progress");
  for (const s of ["Closed", "Resolved", "Verified", "Done", "WontFix"]) expect(taskPhase(s)).toBe("done");
  expect(statusLabel("InProgress")).toBe("In Progress");
});

test("pending means not finished, and can be narrowed by project and search text", () => {
  const tasks = [
    task("1", "erp", "ToDo", { assigneeName: "Sara" }), task("2", "erp", "Closed"), task("3", "hr", "InProgress", { key: "HR-7" }),
    task("4", "hr", "Resolved"), task("5", "auth", "Open"),
  ];
  expect(filterTasks(tasks, { filter: "pending" }).map((t) => t.id)).toEqual(["1", "3", "5"]);
  expect(filterTasks(tasks, { filter: "pending", projectId: "hr" }).map((t) => t.id)).toEqual(["3"]);
  expect(filterTasks(tasks, { filter: "done" }).map((t) => t.id)).toEqual(["2", "4"]);
  expect(filterTasks(tasks, { filter: "all", text: "sara" }).map((t) => t.id)).toEqual(["1"]);
  expect(filterTasks(tasks, { filter: "all", text: "hr-7" }).map((t) => t.id)).toEqual(["3"]);
  // The tab counts ignore the status filter.
  expect(matchingTasks(tasks, { projectId: "erp" })).toHaveLength(2);
});

test("tasks sort by priority then newest, and projects group with the most pending work first", () => {
  const tasks = [
    task("a", "hr", "ToDo", { priority: "Low", createdAt: "2026-12-01" }),
    task("b", "hr", "ToDo", { priority: "High", createdAt: "2026-11-01" }),
    task("c", "hr", "ToDo", { priority: "High", createdAt: "2026-12-01" }),
    task("d", "erp", "ToDo", { projectName: "ERP" }), task("e", "erp", "InProgress"), task("f", "erp", "Closed"),
    task("g", "zzz", "ToDo"),
  ];
  expect(sortTasks(tasks.slice(0, 3)).map((t) => t.id)).toEqual(["c", "b", "a"]);
  const groups = groupByProject(tasks, { hr: "HR Service" });
  expect(groups.map((g) => [g.name, g.pending, g.tasks.length])).toEqual([["HR Service", 3, 3], ["ERP", 2, 3], ["zzz", 1, 1]]);
});

test("only a pending task can be overdue", () => {
  const now = new Date("2026-12-10T12:00:00Z");
  expect(isOverdue(task("1", "p", "ToDo", { dueDate: "2026-12-09T00:00:00Z" }), now)).toBe(true);
  expect(isOverdue(task("2", "p", "Closed", { dueDate: "2026-12-09T00:00:00Z" }), now)).toBe(false);
  expect(isOverdue(task("3", "p", "ToDo", { dueDate: "2026-12-11T00:00:00Z" }), now)).toBe(false);
  expect(isOverdue(task("4", "p", "ToDo"), now)).toBe(false);
});

test("a task's own status is offered even when the workflow list lacks it", () => {
  expect(statusChoices("inprogress")).not.toContain("inprogress");
  expect(statusChoices("Blocked")[0]).toBe("Blocked");
  expect(statusChoices("Blocked")).toContain("Closed");
});

test("due dates round-trip between the date input and the portal", () => {
  expect(dueDateToPortal("2026-12-10")).toBe("2026-12-10T00:00:00Z");
  expect(dueDateToPortal("")).toBeNull();
  expect(dueDateToInput("2026-12-10T00:00:00Z")).toBe("2026-12-10");
  expect(dueDateToInput(undefined)).toBe("");
  expect(dueDateToInput("soon")).toBe("");
});
