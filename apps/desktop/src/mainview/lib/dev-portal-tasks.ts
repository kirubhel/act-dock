import type { DevPortalTask } from "../../shared/contracts";

/** The three stages a person cares about. The portal has more statuses, so they are folded into these. */
export type TaskPhase = "todo" | "progress" | "done";
export type TaskFilter = "pending" | TaskPhase | "all";

const DONE = new Set(["resolved", "verified", "closed", "done", "completed", "complete", "cancelled", "canceled", "wontfix", "rejected"]);
const PROGRESS = new Set(["inprogress", "assigned", "review", "inreview", "testing", "intesting", "qa", "started", "doing"]);

/** "In Progress", "in_progress" and "InProgress" are the same status. Anything unrecognised counts as still to do, never as finished. */
export function taskPhase(status: string): TaskPhase {
  const key = status.toLowerCase().replace(/[^a-z]/g, "");
  return DONE.has(key) ? "done" : PROGRESS.has(key) ? "progress" : "todo";
}
export const isPending = (task: DevPortalTask) => taskPhase(task.status) !== "done";

/** Spaces out a status like "InProgress" for display. */
export const statusLabel = (status: string) => status.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ");

const PRIORITY = ["critical", "urgent", "blocker", "high", "medium", "normal", "low", "trivial"];
const priorityRank = (priority?: string) => {
  const at = PRIORITY.indexOf((priority ?? "").toLowerCase());
  return at === -1 ? PRIORITY.length : at;
};

export type TaskQuery = { filter: TaskFilter; projectId?: string; text?: string };

/** Everything but the status filter, so the filter tabs can show how many tasks each would list. */
export function matchingTasks(tasks: DevPortalTask[], { projectId, text }: Pick<TaskQuery, "projectId" | "text">): DevPortalTask[] {
  const needle = text?.trim().toLowerCase();
  return tasks.filter((task) =>
    (!projectId || task.projectId === projectId) &&
    (!needle || `${task.key ?? ""} ${task.title} ${task.assigneeName ?? ""} ${task.status}`.toLowerCase().includes(needle)));
}

export function filterTasks(tasks: DevPortalTask[], query: TaskQuery): DevPortalTask[] {
  return matchingTasks(tasks, query).filter((task) =>
    query.filter === "all" || (query.filter === "pending" ? isPending(task) : taskPhase(task.status) === query.filter));
}

/** Most urgent first; among equals the newest. */
export function sortTasks(tasks: DevPortalTask[]): DevPortalTask[] {
  return [...tasks].sort((a, b) =>
    priorityRank(a.priority) - priorityRank(b.priority) || (b.createdAt ?? "").localeCompare(a.createdAt ?? "") || a.title.localeCompare(b.title));
}

export type TaskGroup = { projectId: string; name: string; tasks: DevPortalTask[]; pending: number };

/** One group per project, the projects with the most unfinished work first. `names` fills in projects the tasks do not name. */
export function groupByProject(tasks: DevPortalTask[], names: Record<string, string> = {}): TaskGroup[] {
  const groups = new Map<string, TaskGroup>();
  for (const task of sortTasks(tasks)) {
    const group = groups.get(task.projectId) ?? { projectId: task.projectId, name: task.projectName || names[task.projectId] || task.projectId, tasks: [], pending: 0 };
    group.tasks.push(task);
    if (isPending(task)) group.pending++;
    groups.set(task.projectId, group);
  }
  return [...groups.values()].sort((a, b) => b.pending - a.pending || a.name.localeCompare(b.name));
}

/** A pending task past its due date. Dates without a time are compared by day. */
export function isOverdue(task: DevPortalTask, now = new Date()): boolean {
  if (!task.dueDate || !isPending(task)) return false;
  const due = new Date(task.dueDate);
  return !Number.isNaN(due.getTime()) && due.getTime() < now.getTime();
}

/** The statuses the portal's workflow uses. A task can hold another word, so that one is offered too and never silently replaced. */
export const TASK_STATUSES = ["ToDo", "Open", "Assigned", "InProgress", "Resolved", "Verified", "Closed", "Reopened"];
export const statusChoices = (current: string) =>
  TASK_STATUSES.some((s) => s.toLowerCase() === current.toLowerCase()) ? TASK_STATUSES : [current, ...TASK_STATUSES];

/** A date input holds YYYY-MM-DD; the portal wants a date-time. The reverse trims a stored date-time back to its day. */
export const dueDateToPortal = (day: string) => (day ? `${day}T00:00:00Z` : null);
export const dueDateToInput = (due?: string) => (due && /^\d{4}-\d{2}-\d{2}/.test(due) ? due.slice(0, 10) : "");
