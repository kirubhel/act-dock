import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, openExternal } from "@/lib/api";
import { fail } from "./common";
import type { DevPortalMember, Project } from "../../shared/contracts";

const UNASSIGNED = "__unassigned__";
export function CreateDevPortalTaskDialog({ project, onClose }: { project: Project; onClose: () => void }) {
  const [members, setMembers] = useState<DevPortalMember[]>([]);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState("High");
  const [type, setType] = useState("Task");
  const [assignee, setAssignee] = useState(UNASSIGNED);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (project.devPortalProjectId)
      void api("list_dev_portal_members", { projectId: project.id }).then(setMembers).catch((e) => setError(fail(e)));
  }, [project.id, project.devPortalProjectId]);
  async function create() {
    setBusy(true); setError("");
    try {
      const issue = await api("create_dev_portal_issue", {
        projectId: project.id, title, priority, type,
        ...(description.trim() ? { description } : {}),
        ...(assignee === UNASSIGNED ? {} : { assignedTo: assignee }),
      });
      toast.success(`Created Dev Portal task ${issue.key || issue.id}`, issue.url
        ? { action: { label: "Open", onClick: () => void openExternal(issue.url!) } } : undefined);
      onClose();
    } catch (e) { setError(fail(e)); }
    finally { setBusy(false); }
  }
  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Create Dev Portal task</DialogTitle>
        <DialogDescription>For {project.name}. The assignee must already belong to the linked Dev Portal project.</DialogDescription>
      </DialogHeader>
      {!project.devPortalProjectId ? <p className="field-help">Link this local project in Project settings → Team before creating a task.</p> : <div className="space-y-3">
        <div className="space-y-1"><Label htmlFor="portal-task-title">Title</Label>
          <Input id="portal-task-title" value={title} maxLength={255} onChange={(e) => setTitle(e.target.value)} /></div>
        <div className="space-y-1"><Label htmlFor="portal-task-description">Description (optional)</Label>
          <Textarea id="portal-task-description" value={description} onChange={(e) => setDescription(e.target.value)} /></div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1"><Label htmlFor="portal-task-priority">Priority</Label>
            <Input id="portal-task-priority" value={priority} onChange={(e) => setPriority(e.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor="portal-task-type">Type</Label>
            <Input id="portal-task-type" value={type} onChange={(e) => setType(e.target.value)} /></div>
        </div>
        <div className="space-y-1"><Label htmlFor="portal-task-assignee">Assign to</Label>
          <Select value={assignee} onValueChange={setAssignee}>
            <SelectTrigger id="portal-task-assignee"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={UNASSIGNED}>Unassigned</SelectItem>
              {members.map((m) => <SelectItem key={m.userId} value={m.userId}>{m.name}{m.email ? ` (${m.email})` : ""}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button disabled={busy || !project.devPortalProjectId || !title.trim() || !priority.trim() || !type.trim()}
          onClick={() => void create()}>{busy ? "Creating…" : "Create task"}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
