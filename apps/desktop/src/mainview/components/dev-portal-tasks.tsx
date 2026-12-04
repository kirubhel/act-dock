import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, ListTodo, MessageSquare, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/lib/api";
import { Empty, fail } from "./common";
import { DevPortalTaskDialog } from "./dev-portal-task-dialog";
import {
  filterTasks, groupByProject, isOverdue, isPending, matchingTasks, sortTasks, statusLabel, taskPhase, type TaskFilter,
} from "@/lib/dev-portal-tasks";
import type { DevPortalProject, DevPortalTask } from "../../shared/contracts";

const ALL = "__all__";
const FILTERS: { id: TaskFilter; label: string }[] = [
  { id: "pending", label: "Pending" }, { id: "todo", label: "To do" }, { id: "progress", label: "In progress" },
  { id: "done", label: "Done" }, { id: "all", label: "All" },
];
const phaseTone = { todo: "outline", progress: "secondary", done: "outline" } as const;
const dayLabel = (iso?: string) => {
  const date = iso ? new Date(iso) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "";
};

function TaskRow({ task, onOpen }: { task: DevPortalTask; onOpen: (task: DevPortalTask) => void }) {
  const phase = taskPhase(task.status), overdue = isOverdue(task), due = dayLabel(task.dueDate);
  return (
    <li className="flex items-start gap-3 py-2 border-t border-border/60 first:border-t-0">
      <button type="button" className="min-w-0 flex-1 space-y-0.5 text-left rounded-sm hover:bg-muted/50 focus-visible:outline focus-visible:outline-2 -mx-1 px-1"
        aria-label={`Open task ${task.key ?? ""} ${task.title}`.replace(/\s+/g, " ")} onClick={() => onOpen(task)}>
        <p className={`text-sm ${phase === "done" ? "text-muted-foreground line-through" : ""}`}>
          {task.key && <span className="mono text-xs text-muted-foreground mr-2">{task.key}</span>}{task.title}
        </p>
        <p className="text-xs text-muted-foreground flex flex-wrap items-center gap-x-3">
          <span>{task.assigneeName || "Unassigned"}</span>
          {task.type && <span>{task.type}</span>}
          {due && <span className={overdue ? "text-destructive font-medium" : ""}>{overdue ? "Overdue · " : "Due "}{due}</span>}
          {!!task.commentCount && <span className="inline-flex items-center gap-1"><MessageSquare className="size-3" />{task.commentCount}</span>}
        </p>
      </button>
      {task.priority && <Badge variant="outline">{task.priority}</Badge>}
      <Badge variant={phaseTone[phase]}>{statusLabel(task.status)}</Badge>
    </li>
  );
}

/**
 * Tasks from Dev Portal. On a project's page it lists that project; on the all-projects page it groups every
 * project's tasks, shows unfinished ones first, and can be narrowed to one project.
 */
export function DevPortalTasks({ projects, selected, refreshKey }: { projects: DevPortalProject[]; selected: string | null; refreshKey: number }) {
  const [tasks, setTasks] = useState<DevPortalTask[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<TaskFilter>("pending");
  const [project, setProject] = useState(ALL);
  const [text, setText] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [opened, setOpened] = useState<DevPortalTask | null>(null);
  const [changes, setChanges] = useState(0);

  useEffect(() => {
    let current = true;
    setLoading(true); setError("");
    api("list_dev_portal_tasks", selected ? { remoteId: selected } : {})
      .then((next) => { if (current) setTasks(next); })
      .catch((e) => { if (current) { setTasks(null); setError(fail(e)); } })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [selected, refreshKey, changes]);
  // Switching project page starts from a clean filter, so one page's search never hides another's tasks.
  useEffect(() => { setProject(ALL); setText(""); setCollapsed(new Set()); }, [selected]);

  const names = useMemo(() => Object.fromEntries(projects.map((p) => [p.id, p.name])), [projects]);
  const scope = { projectId: selected ?? (project === ALL ? undefined : project), text };
  const inScope = useMemo(() => matchingTasks(tasks ?? [], scope), [tasks, selected, project, text]);
  const shown = useMemo(() => filterTasks(tasks ?? [], { ...scope, filter }), [tasks, selected, project, text, filter]);
  const groups = useMemo(() => groupByProject(shown, names), [shown, names]);
  const count = (id: TaskFilter) => id === "all" ? inScope.length : id === "pending" ? inScope.filter(isPending).length : inScope.filter((t) => taskPhase(t.status) === id).length;
  const toggle = (id: string) => setCollapsed((prev) => { const next = new Set(prev); if (!next.delete(id)) next.add(id); return next; });

  return (
    <section className="border border-border rounded-lg p-4 space-y-3" aria-label="Dev Portal tasks">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-medium flex items-center gap-2"><ListTodo className="size-4" />Tasks{selected ? "" : " across all projects"}</h2>
        {loading && <span className="field-help" role="status">{tasks ? "Updating…" : "Loading tasks…"}</span>}
      </div>
      <div className="flex flex-wrap gap-1" role="group" aria-label="Task status">
        {FILTERS.map((f) => (
          <Button key={f.id} size="sm" variant={filter === f.id ? "secondary" : "ghost"} className="h-7 px-2.5 text-xs" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
            {f.label} <span className="text-muted-foreground">{count(f.id)}</span>
          </Button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-48">
          <Search className="absolute left-2 top-2.5 size-3.5 text-muted-foreground pointer-events-none" />
          <Input aria-label="Search tasks" className="pl-7" placeholder="Search by title, key or person…" value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        {!selected && projects.length > 1 && (
          <Select value={project} onValueChange={setProject}>
            <SelectTrigger aria-label="Filter by project" className="w-56"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All projects</SelectItem>
              {projects.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {tasks && shown.length === 0 && !error && (
        <Empty title={filter === "pending" && !text.trim() ? "Nothing pending" : "No tasks match"}
          description={tasks.length === 0 ? "Dev Portal returned no tasks for this connection." : "Try another status, project or search."} icon={<ListTodo className="size-6" />} />
      )}
      {selected
        ? shown.length > 0 && <ul>{sortTasks(shown).map((t) => <TaskRow key={t.id} task={t} onOpen={setOpened} />)}</ul>
        : groups.map((g) => {
          const closed = collapsed.has(g.projectId);
          return (
            <div key={g.projectId} className="border border-border/70 rounded-md">
              <button type="button" className="w-full flex items-center gap-2 px-3 py-2 text-left text-sm font-medium" aria-expanded={!closed} onClick={() => toggle(g.projectId)}>
                {closed ? <ChevronRight className="size-4" /> : <ChevronDown className="size-4" />}
                <span className="truncate">{g.name}</span>
                <span className="ml-auto field-help font-normal">{g.pending} pending · {g.tasks.length} shown</span>
              </button>
              {!closed && <ul className="px-3 pb-1">{g.tasks.map((t) => <TaskRow key={t.id} task={t} onOpen={setOpened} />)}</ul>}
            </div>
          );
        })}
      {opened && <DevPortalTaskDialog task={opened} onClose={() => setOpened(null)} onChanged={() => setChanges((n) => n + 1)} />}
    </section>
  );
}
