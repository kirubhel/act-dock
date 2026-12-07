import { useState } from "react";
import { Boxes, Folder, FolderUp, Plus, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import type { DevPortalProject, Project } from "../../shared/contracts";
import { linkedLocalProjects, unlinkedLocalProjects } from "@/lib/dev-portal-projects";
import { fail } from "./common";
import { PortalTeam } from "./dev-portal-team";
import { DevPortalTasks } from "./dev-portal-tasks";
import { DevPortalAsk } from "./dev-portal-ask";
import { CreateDevPortalProjectDialog } from "./create-dev-portal-project";
import { DevPortalGroups } from "./dev-portal-groups";
import { PortalProjectSettings } from "./dev-portal-project-settings";

/** Local folders that are not in Dev Portal yet, each with a one-click "add", so Act Dock projects can be published there. */
function AddLocalProjects({ projects, onAdded }: { projects: Project[]; onAdded: (project: Project) => void }) {
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [errors, setErrors] = useState<Record<string, string>>({});
  async function add(project: Project): Promise<boolean> {
    setBusy((prev) => new Set(prev).add(project.id));
    setErrors((prev) => { const { [project.id]: _gone, ...rest } = prev; return rest; });
    try { onAdded(await api("publish_dev_portal_project", { projectId: project.id })); return true; }
    catch (e) { setErrors((prev) => ({ ...prev, [project.id]: fail(e) })); return false; }
    finally { setBusy((prev) => { const next = new Set(prev); next.delete(project.id); return next; }); }
  }
  async function addAll() {
    let added = 0;
    // One at a time: the portal checks for a duplicate name before each creation.
    for (const project of projects) if (await add(project)) added++;
    if (added) toast.success(`Added ${added} project${added === 1 ? "" : "s"} to Dev Portal`);
  }
  if (!projects.length) return null;
  return (
    <section className="border border-border rounded-lg p-4 space-y-3" aria-label="Add Act Dock projects to Dev Portal">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-medium">Not in Dev Portal yet</h2>
          <p className="field-help">Act Dock projects with no Dev Portal project. Adding one creates a portal project with the same name and links the folder to it.</p>
        </div>
        <Button size="sm" variant="outline" disabled={busy.size > 0} onClick={() => void addAll()}><FolderUp className="size-3.5" />Add all {projects.length}</Button>
      </div>
      <ul className="space-y-1">
        {projects.map((project) => (
          <li key={project.id} className="space-y-1">
            <div className="flex items-center gap-2 text-sm">
              <Folder className="size-4 text-muted-foreground shrink-0" />
              <span className="truncate">{project.name}</span>
              {project.category && <span className="field-help">{project.category}</span>}
              <Button size="sm" variant="outline" className="ml-auto h-7" disabled={busy.has(project.id)} onClick={() => void add(project)}>
                {busy.has(project.id) ? "Adding…" : "Add to Dev Portal"}
              </Button>
            </div>
            {errors[project.id] && <p className="form-error text-xs" role="alert">{errors[project.id]}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Two columns once the page itself, not the window, is wide enough; the sidebar can be resized. */
const columns = "grid items-start gap-5 @4xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]";

export function DevPortalProjectsView({ projects, selected, localProjects, baseUrl, loading, error, onSelect, onOpenLocal, onOpenSettings, onRefresh, onProjectLinked, onProjectsChanged }: {
  projects: DevPortalProject[];
  selected: string | null;
  localProjects: Project[];
  baseUrl?: string;
  loading: boolean;
  error: string;
  onSelect: (id: string | null) => void;
  onOpenLocal: (project: Project) => void;
  onOpenSettings: () => void;
  onRefresh: () => void;
  /** A local project was created in, and linked to, Dev Portal. */
  onProjectLinked: (project: Project) => void;
  /** A portal project was deleted, so local folders that were linked to it changed. */
  onProjectsChanged: () => void;
}) {
  const [reloads, setReloads] = useState(0);
  const [creating, setCreating] = useState(false);
  const project = projects.find((item) => item.id === selected);
  const linked = project ? linkedLocalProjects(localProjects, project.id, baseUrl) : [];
  const missing = baseUrl && !loading && !error ? unlinkedLocalProjects(localProjects, baseUrl, projects) : [];
  return <div className="page-content page-wide @container space-y-5">
    <header className="flex items-start justify-between gap-4">
      <div>
        <h1 className="text-xl font-semibold">{project?.name || "Projects"}</h1>
        <p className="field-help">{project ? `Dev Portal project ID: ${project.id}` : "Ask about saved local projects and connected Dev Portal projects."}</p>
      </div>
      <div className="flex gap-2">
        {baseUrl && <Button size="sm" onClick={() => setCreating(true)}><Plus className="size-3.5" /> New project</Button>}
        <Button size="sm" variant="outline" disabled={loading} onClick={() => { setReloads((n) => n + 1); onRefresh(); }}>
          <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
        </Button>
      </div>
    </header>
    {creating && <CreateDevPortalProjectDialog onClose={() => setCreating(false)} onCreated={(created) => { onRefresh(); onSelect(created.id); }} />}
    {error && <p className="form-error" role="alert">{error}</p>}
    {!baseUrl && <>
      <DevPortalAsk key="ask:local" localProjects={localProjects} portalConnected={false} onChanged={() => setReloads((n) => n + 1)} />
      <div className="border border-border rounded-lg p-4 space-y-3">
        <p className="text-sm">Connect Matrix Dev Portal to see its projects and tasks here.</p>
        <Button size="sm" onClick={onOpenSettings}>Open connection settings</Button>
      </div>
    </>}
    {baseUrl && !loading && !error && projects.length === 0 && <p className="field-help">No projects are visible to this connection.</p>}
    {baseUrl && (project
      ? <div className={columns}>
        <div className="min-w-0 space-y-5">
          <DevPortalAsk key={`ask:${project.id}`} remoteId={project.id} localProjects={localProjects}
            portalConnected={!error} onChanged={() => { setReloads((n) => n + 1); onRefresh(); }} />
          <DevPortalTasks projects={projects} selected={project.id} refreshKey={reloads} />
        </div>
        <div className="min-w-0 space-y-5">
        <section className="border border-border rounded-lg p-4 space-y-3">
          <h2 className="text-sm font-medium">Linked local folders</h2>
          {linked.length === 0 ? <p className="field-help">No local folders are linked. Open a local project’s Team & Dev Portal settings to link it.</p> :
            linked.map((local) => <Button key={local.id} size="sm" variant="outline" className="w-full justify-start" onClick={() => onOpenLocal(local)}>
              <Folder className="size-4" /> {local.name}
            </Button>)}
        </section>
        <PortalTeam key={project.id} target={{ remoteId: project.id }} />
        <PortalProjectSettings key={`settings:${project.id}:${reloads}`} remoteId={project.id} onChanged={onRefresh}
          onDeleted={() => { onSelect(null); onRefresh(); onProjectsChanged(); }} />
        </div>
      </div>
      : <div className={columns}>
        <div className="min-w-0 space-y-5">
          <DevPortalAsk key="ask:all" localProjects={localProjects} portalConnected={!error}
            onChanged={() => { setReloads((n) => n + 1); onRefresh(); }} />
          <DevPortalTasks projects={projects} selected={null} refreshKey={reloads} />
        </div>
        <div className="min-w-0 space-y-5">
        <DevPortalGroups onChanged={onRefresh} />
        <AddLocalProjects projects={missing} onAdded={(added) => { onProjectLinked(added); onRefresh(); }} />
        {projects.length > 0 && <section className="space-y-2">
          <h2 className="text-sm font-medium">Projects</h2>
          {projects.map((item) => <Button key={item.id} variant="outline" className="w-full justify-start text-left h-auto py-3" onClick={() => onSelect(item.id)}>
            <Boxes className="size-4 shrink-0" />
            <span className="min-w-0"><span className="block truncate">{item.name}</span><span className="block mono text-xs text-muted-foreground truncate">{item.id}</span></span>
          </Button>)}
        </section>}
        </div>
      </div>)}
    {baseUrl && <Button size="sm" variant="ghost" onClick={onOpenSettings}>Manage connection</Button>}
  </div>;
}
