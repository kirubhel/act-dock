import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { fail } from "./common";
import type { DevPortalConfig, DevPortalProject } from "../../shared/contracts";

export function DevPortalConnection({ onChanged }: { onChanged: () => void }) {
  const [config, setConfig] = useState<DevPortalConfig>({ tokenConfigured: false });
  const [baseUrl, setBaseUrl] = useState("");
  const [token, setToken] = useState("");
  const [projects, setProjects] = useState<DevPortalProject[]>([]);
  const [projectName, setProjectName] = useState("");
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    void api("get_dev_portal_config").then((next) => {
      setConfig(next); setBaseUrl(next.baseUrl || "");
      if (next.tokenConfigured) void refreshProjects();
    }).catch((e) => setError(fail(e)));
  }, []);
  async function refreshProjects() {
    setLoadingProjects(true);
    try { setProjects(await api("list_dev_portal_projects")); }
    catch (e) { setError(fail(e)); }
    finally { setLoadingProjects(false); }
  }
  async function run(action: () => Promise<void>) {
    setBusy(true); setError(""); setStatus("");
    try { await action(); } catch (e) { setError(fail(e)); }
    finally { setBusy(false); }
  }
  const save = () => void run(async () => {
    const next = await api("put_dev_portal_config", { baseUrl, ...(token ? { token } : {}) });
    setConfig(next); setBaseUrl(next.baseUrl || ""); setToken("");
    await refreshProjects();
    onChanged();
    toast.success("Dev Portal connection saved");
  });
  const check = () => void run(async () => {
    const next = await api("list_dev_portal_projects");
    setProjects(next);
    setStatus(`Connected · ${next.length} project${next.length === 1 ? "" : "s"} available`);
  });
  const createProject = () => void run(async () => {
    const created = await api("create_dev_portal_project", { name: projectName });
    setProjectName("");
    setStatus(`Created ${created.name}. Link it from a local project's Team & Dev Portal settings.`);
    await refreshProjects();
    onChanged();
    toast.success("Dev Portal project created");
  });
  const disconnect = () => void run(async () => {
    await api("delete_dev_portal_config");
    setConfig({ tokenConfigured: false }); setBaseUrl(""); setToken(""); setProjects([]);
    onChanged();
    setStatus("Disconnected. Existing local project links are preserved.");
  });
  return <div className="border border-border rounded-lg p-4 space-y-3">
    <div>
      <Label htmlFor="portal-api-url">Matrix Dev Portal {config.tokenConfigured ? "· configured" : ""}</Label>
      <p className="field-help">One connection for all projects. Enter the API base URL ending in /api/v1 and a personal access token. The token stays on this machine.</p>
    </div>
    <Input id="portal-api-url" value={baseUrl} autoComplete="off" spellCheck={false}
      placeholder="https://portal.example.com/api/v1" onChange={(e) => setBaseUrl(e.target.value)} />
    <Input aria-label="Dev Portal access token" type="password" value={token} autoComplete="off" spellCheck={false}
      placeholder={config.tokenConfigured ? "Replacement token (optional)" : "Paste mdp_ token"}
      onChange={(e) => setToken(e.target.value)} />
    <div className="flex flex-wrap gap-2">
      <Button size="sm" disabled={busy || !baseUrl.trim() || (!token && !config.tokenConfigured)} onClick={save}>
        {config.tokenConfigured ? "Update connection" : "Save connection"}
      </Button>
      <Button size="sm" variant="outline" disabled={busy || !config.tokenConfigured} onClick={check}>Check connection</Button>
      {config.tokenConfigured && <Button size="sm" variant="outline" disabled={busy} onClick={disconnect}>Disconnect</Button>}
    </div>
    {status && <p className="field-help" role="status">{status}</p>}
    {config.tokenConfigured && <div className="space-y-3 border-t border-border pt-3">
      <div>
        <h3 className="text-sm font-medium">Dev Portal projects</h3>
        <p className="field-help">Create a portal project here, then link it to a local folder in that project's Team & Dev Portal settings.</p>
      </div>
      {loadingProjects && <p className="field-help" role="status">Loading projects…</p>}
      {!loadingProjects && projects.length === 0 && <p className="field-help">No projects are visible to this token.</p>}
      {projects.map((project) => <div key={project.id} className="text-sm flex justify-between gap-3">
        <span>{project.name}</span><span className="mono text-muted-foreground truncate">{project.id}</span>
      </div>)}
      <div className="flex gap-2">
        <Input aria-label="New Dev Portal project name" value={projectName} maxLength={63} placeholder="New project name"
          onChange={(event) => setProjectName(event.target.value)} />
        <Button size="sm" disabled={busy || !projectName.trim()} onClick={createProject}>Create project</Button>
      </div>
    </div>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>;
}
