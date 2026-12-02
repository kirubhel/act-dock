import { Boxes, Folder, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { DevPortalProject, Project } from "../../shared/contracts";
import { linkedLocalProjects } from "@/lib/dev-portal-projects";

export function DevPortalProjectsView({ projects, selected, localProjects, baseUrl, loading, error, onSelect, onOpenLocal, onOpenSettings, onRefresh }: {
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
}) {
  const project = projects.find((item) => item.id === selected);
  const linked = project ? linkedLocalProjects(localProjects, project.id, baseUrl) : [];
  return <div className="page-content space-y-5">
    <header className="flex items-start justify-between gap-4">
      <div>
        <h1 className="text-xl font-semibold">{project?.name || "Dev Portal projects"}</h1>
        <p className="field-help">{project ? `Dev Portal project ID: ${project.id}` : "Projects available through your Dev Portal connection."}</p>
      </div>
      <Button size="sm" variant="outline" disabled={loading} onClick={onRefresh}>
        <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
      </Button>
    </header>
    {error && <p className="form-error" role="alert">{error}</p>}
    {!baseUrl && <div className="border border-border rounded-lg p-4 space-y-3">
      <p className="text-sm">Connect Matrix Dev Portal to see its projects here.</p>
      <Button size="sm" onClick={onOpenSettings}>Open connection settings</Button>
    </div>}
    {baseUrl && !loading && !error && projects.length === 0 && <p className="field-help">No projects are visible to this connection.</p>}
    {project ? <section className="border border-border rounded-lg p-4 space-y-3">
      <h2 className="text-sm font-medium">Linked local folders</h2>
      {linked.length === 0 ? <p className="field-help">No local folders are linked. Open a local project’s Team & Dev Portal settings to link it.</p> :
        linked.map((local) => <Button key={local.id} size="sm" variant="outline" className="w-full justify-start" onClick={() => onOpenLocal(local)}>
          <Folder className="size-4" /> {local.name}
        </Button>)}
    </section> : projects.length > 0 && <section className="space-y-2">
      {projects.map((item) => <Button key={item.id} variant="outline" className="w-full justify-start text-left h-auto py-3" onClick={() => onSelect(item.id)}>
        <Boxes className="size-4 shrink-0" />
        <span className="min-w-0"><span className="block truncate">{item.name}</span><span className="block mono text-xs text-muted-foreground truncate">{item.id}</span></span>
      </Button>)}
    </section>}
    {baseUrl && <Button size="sm" variant="ghost" onClick={onOpenSettings}>Manage connection and create projects</Button>}
  </div>;
}
