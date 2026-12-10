import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/lib/api";
import { fail } from "./common";
import type { DevPortalProject, Project } from "../../shared/contracts";

export function DevPortalProjectLink({ project, onSaved }: { project: Project; onSaved: (project: Project) => void }) {
  const [projects, setProjects] = useState<DevPortalProject[]>([]);
  const [taken, setTaken] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState(project.devPortalProjectId || "");
  const [baseUrl, setBaseUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { setSelected(project.devPortalProjectId || ""); }, [project.id, project.devPortalProjectId]);
  useEffect(() => {
    void Promise.all([api("get_dev_portal_config"), api("list_dev_portal_projects"), api("list_projects")])
      .then(([config, nextProjects, localProjects]) => {
        setBaseUrl(config.baseUrl || "");
        setProjects(nextProjects);
        setTaken(new Set(localProjects.flatMap((p) => p.id !== project.id && p.devPortalProjectId && p.devPortalBaseUrl === config.baseUrl ? [p.devPortalProjectId] : [])));
      })
      .catch((e) => setError(fail(e)));
  }, [project.id]);
  const available = projects.filter((p) => !taken.has(p.id));
  const needsRelink = !!project.devPortalProjectId && !!baseUrl && project.devPortalBaseUrl !== baseUrl;
  async function run(action: () => Promise<Project>, message: string) {
    setBusy(true); setError("");
    try { onSaved(await action()); toast.success(message); }
    catch (e) { setError(fail(e)); }
    finally { setBusy(false); }
  }
  return <div className="border border-border rounded-lg p-4 space-y-3">
    <div>
      <h3 className="text-sm font-medium">Dev Portal project</h3>
      <p className="field-help">Choose the portal project that belongs to this local folder. Linking does not change the remote project.</p>
    </div>
    {project.devPortalProjectId && !needsRelink && <p className="field-help">Linked to {projects.find((p) => p.id === project.devPortalProjectId)?.name || project.devPortalProjectId}</p>}
    {needsRelink && <p className="form-error">The Dev Portal connection changed. Choose and link this project again before managing members or tasks.</p>}
    {projects.length > 0 && available.length === 0 && <p className="field-help">Every Dev Portal project is already linked to another folder.</p>}
    {available.length > 0 && <Select value={selected} onValueChange={setSelected}>
      <SelectTrigger aria-label="Dev Portal project"><SelectValue placeholder="Choose a Dev Portal project" /></SelectTrigger>
      <SelectContent>{available.map((p) => <SelectItem key={p.id} value={p.id}>{p.name} ({p.id})</SelectItem>)}</SelectContent>
    </Select>}
    <div className="flex gap-2">
      <Button size="sm" disabled={busy || !selected || (selected === project.devPortalProjectId && !needsRelink)}
        onClick={() => void run(() => api("link_dev_portal_project", { projectId: project.id, remoteId: selected }), "Dev Portal project linked")}>
        {project.devPortalProjectId ? "Change link" : "Link project"}
      </Button>
      {!project.devPortalProjectId && baseUrl && <Button size="sm" variant="outline" disabled={busy}
        title={`Creates a Dev Portal project named "${project.name}" and links this folder to it`}
        onClick={() => void run(() => api("publish_dev_portal_project", { projectId: project.id }), "Created in Dev Portal and linked")}>Create in Dev Portal</Button>}
      {project.devPortalProjectId && <Button size="sm" variant="outline" disabled={busy}
        onClick={() => void run(() => api("unlink_dev_portal_project", { projectId: project.id }), "Dev Portal project unlinked")}>Unlink</Button>}
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>;
}
