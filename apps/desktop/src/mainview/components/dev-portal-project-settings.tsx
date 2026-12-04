import { useEffect, useState } from "react";
import { MoveRight, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { fail } from "./common";
import { ConfirmDelete } from "./dev-portal-confirm";
import { PlacePicker, useDevPortalGroups } from "./dev-portal-place";
import type { DevPortalProjectDetail } from "../../shared/contracts";

/** Edit, move and delete one Dev Portal project. Only fields that changed are sent, and a delete asks first. */
export function PortalProjectSettings({ remoteId, onChanged, onDeleted }: {
  remoteId: string;
  /** The project's own details changed, so lists that show its name should reload. */
  onChanged: (project: DevPortalProjectDetail) => void;
  /** The portal project is gone; local folders that pointed at it have been unlinked. */
  onDeleted: () => void;
}) {
  const { groups, subGroups, error: groupError } = useDevPortalGroups();
  const [project, setProject] = useState<DevPortalProjectDetail | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [repositoryUrl, setRepositoryUrl] = useState("");
  const [active, setActive] = useState(true);
  const [place, setPlace] = useState<{ groupId?: string; subGroupId?: string }>({});
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  const load = (next: DevPortalProjectDetail) => {
    setProject(next); setName(next.name); setDescription(next.description ?? ""); setRepositoryUrl(next.repositoryUrl ?? "");
    setActive(next.isActive !== false); setPlace({ groupId: next.groupId, subGroupId: next.subGroupId });
  };
  useEffect(() => {
    let current = true;
    setProject(null); setError("");
    api("get_dev_portal_project", { remoteId }).then((next) => { if (current) load(next); }).catch((e) => { if (current) setError(fail(e)); });
    return () => { current = false; };
  }, [remoteId]);
  async function run(action: () => Promise<void>) {
    setBusy(true); setError("");
    try { await action(); } catch (e) { setError(fail(e)); } finally { setBusy(false); }
  }
  const dirty = !!project && (name.trim() !== project.name || description.trim() !== (project.description ?? "") ||
    repositoryUrl.trim() !== (project.repositoryUrl ?? "") || active !== (project.isActive !== false));
  const moved = !!project && (place.groupId !== project.groupId || place.subGroupId !== project.subGroupId);
  const save = () => run(async () => {
    const next = await api("update_dev_portal_project", {
      remoteId, name, description: description.trim() || null, repositoryUrl: repositoryUrl.trim() || null, isActive: active,
    });
    load(next); onChanged(next);
    toast.success("Dev Portal project saved");
  });
  const move = () => run(async () => {
    if (!place.groupId && !place.subGroupId) throw new Error("Choose a group to move the project to.");
    const next = await api("move_dev_portal_project", { remoteId, ...place });
    load(next); onChanged(next);
    toast.success("Dev Portal project moved");
  });
  const remove = () => run(async () => {
    const { unlinked } = await api("delete_dev_portal_project", { remoteId });
    setConfirming(false);
    toast.success(unlinked.length ? `Deleted from Dev Portal; unlinked ${unlinked.length} local folder${unlinked.length === 1 ? "" : "s"}` : "Deleted from Dev Portal");
    onDeleted();
  });
  return <section className="border border-border rounded-lg p-4 space-y-4" aria-label="Dev Portal project settings">
    <h2 className="text-sm font-medium">Project settings</h2>
    {!project && !error && <p className="field-help" role="status">Loading project…</p>}
    {project && <>
      <div className="space-y-3">
        <div className="space-y-1"><Label htmlFor="portal-project-name">Name</Label>
          <Input id="portal-project-name" value={name} maxLength={63} onChange={(e) => setName(e.target.value)} /></div>
        <div className="space-y-1"><Label htmlFor="portal-project-description">Description</Label>
          <Textarea id="portal-project-description" value={description} maxLength={2000} onChange={(e) => setDescription(e.target.value)} /></div>
        <div className="space-y-1"><Label htmlFor="portal-project-repo">Repository URL</Label>
          <Input id="portal-project-repo" value={repositoryUrl} spellCheck={false} onChange={(e) => setRepositoryUrl(e.target.value)} /></div>
        <div className="flex items-center gap-2">
          <Switch id="portal-project-active" checked={active} onCheckedChange={setActive} />
          <Label htmlFor="portal-project-active">Active</Label>
        </div>
        <Button size="sm" disabled={busy || !dirty || !name.trim()} onClick={() => void save()}><Save className="size-3.5" />Save changes</Button>
      </div>
      <div className="space-y-3 border-t border-border pt-3">
        <div><h3 className="text-sm font-medium">Location</h3><p className="field-help">Move the project into another group or subgroup.</p></div>
        <PlacePicker idPrefix="portal-project" groups={groups} subGroups={subGroups} disabled={busy || !!groupError} {...place} onChange={setPlace} />
        {groupError && <p className="field-help">Groups could not be loaded. {groupError}</p>}
        <Button size="sm" variant="outline" disabled={busy || !moved || !place.groupId} onClick={() => void move()}><MoveRight className="size-3.5" />Move project</Button>
      </div>
      <div className="border-t border-border pt-3">
        <Button size="sm" variant="outline" className="text-destructive" disabled={busy} onClick={() => setConfirming(true)}><Trash2 className="size-3.5" />Delete project</Button>
      </div>
    </>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {confirming && project && <ConfirmDelete title="Delete this Dev Portal project?" confirmLabel="Delete project" busy={busy} error={error}
      description={<>This removes <strong className="text-foreground">{project.name}</strong> from Dev Portal for everyone who uses it. Local folders linked to it are unlinked, and their files are not touched.</>}
      onConfirm={() => void remove()} onClose={() => setConfirming(false)} />}
  </section>;
}
