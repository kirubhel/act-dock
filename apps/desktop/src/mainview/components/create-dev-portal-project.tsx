import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { fail } from "./common";
import { PlacePicker, useDevPortalGroups } from "./dev-portal-place";
import type { DevPortalProject } from "../../shared/contracts";

/** Creates a Dev Portal project, optionally inside a group or subgroup, with a description and repository link. */
export function CreateDevPortalProjectDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (project: DevPortalProject) => void }) {
  const { groups, subGroups, loading, error: groupError } = useDevPortalGroups();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [repositoryUrl, setRepositoryUrl] = useState("");
  const [place, setPlace] = useState<{ groupId?: string; subGroupId?: string }>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function create() {
    setBusy(true); setError("");
    try {
      const project = await api("create_dev_portal_project", {
        name, ...(description.trim() ? { description } : {}), ...(repositoryUrl.trim() ? { repositoryUrl } : {}), ...place,
      });
      toast.success(`Created Dev Portal project ${project.name}`);
      onCreated(project);
      onClose();
    } catch (e) { setError(fail(e)); }
    finally { setBusy(false); }
  }
  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>New Dev Portal project</DialogTitle>
        <DialogDescription>Link it to a local folder afterwards from that folder's Team & Dev Portal settings.</DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <div className="space-y-1"><Label htmlFor="new-portal-project-name">Name</Label>
          <Input id="new-portal-project-name" value={name} maxLength={63} autoFocus onChange={(e) => setName(e.target.value)} /></div>
        <div className="space-y-1"><Label htmlFor="new-portal-project-description">Description (optional)</Label>
          <Textarea id="new-portal-project-description" value={description} maxLength={2000} onChange={(e) => setDescription(e.target.value)} /></div>
        <div className="space-y-1"><Label htmlFor="new-portal-project-repo">Repository URL (optional)</Label>
          <Input id="new-portal-project-repo" value={repositoryUrl} placeholder="https://github.com/org/repo" spellCheck={false}
            onChange={(e) => setRepositoryUrl(e.target.value)} /></div>
        <PlacePicker idPrefix="new-portal-project" groups={groups} subGroups={subGroups} disabled={loading || !!groupError} {...place} onChange={setPlace} />
        {groupError && <p className="field-help">Groups could not be loaded, so the project will be created without one. {groupError}</p>}
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <DialogFooter>
        <Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
        <Button disabled={busy || !name.trim()} onClick={() => void create()}>{busy ? "Creating…" : "Create project"}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
