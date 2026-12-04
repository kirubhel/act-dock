import { useEffect, useState } from "react";
import { MessageSquare, Save, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/lib/api";
import { dueDateToInput, dueDateToPortal, statusChoices, statusLabel } from "@/lib/dev-portal-tasks";
import { fail } from "./common";
import { ConfirmDelete } from "./dev-portal-confirm";
import type { DevPortalMember, DevPortalTask, DevPortalTaskDetail } from "../../shared/contracts";

const UNASSIGNED = "__unassigned__";
const when = (iso?: string) => {
  const date = iso ? new Date(iso) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
};

/** One task in full: edit it, move it through its statuses, discuss it, or delete it. Every change reloads the list behind. */
export function DevPortalTaskDialog({ task, onClose, onChanged }: { task: DevPortalTask; onClose: () => void; onChanged: () => void }) {
  const [detail, setDetail] = useState<DevPortalTaskDetail | null>(null);
  const [members, setMembers] = useState<DevPortalMember[]>([]);
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState(task.priority ?? "");
  const [type, setType] = useState(task.type ?? "");
  const [assignee, setAssignee] = useState(task.assigneeId ?? UNASSIGNED);
  const [due, setDue] = useState(dueDateToInput(task.dueDate));
  const [status, setStatus] = useState(task.status);
  const [reason, setReason] = useState("");
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  const load = (next: DevPortalTaskDetail) => {
    setDetail(next); setTitle(next.title); setDescription(next.description ?? ""); setPriority(next.priority ?? ""); setType(next.type ?? "");
    setAssignee(next.assigneeId ?? UNASSIGNED); setDue(dueDateToInput(next.dueDate)); setStatus(next.status);
  };
  useEffect(() => {
    let current = true;
    api("get_dev_portal_task", { id: task.id }).then((next) => { if (current) load(next); }).catch((e) => { if (current) setError(fail(e)); });
    api("list_dev_portal_members", { remoteId: task.projectId }).then((next) => { if (current) setMembers(next); }).catch(() => {});
    return () => { current = false; };
  }, [task.id, task.projectId]);
  async function run(action: () => Promise<void>) {
    setBusy(true); setError("");
    try { await action(); } catch (e) { setError(fail(e)); } finally { setBusy(false); }
  }
  const dirty = !!detail && (title.trim() !== detail.title || description.trim() !== (detail.description ?? "") ||
    priority.trim() !== (detail.priority ?? "") || type.trim() !== (detail.type ?? "") ||
    assignee !== (detail.assigneeId ?? UNASSIGNED) || due !== dueDateToInput(detail.dueDate));
  const save = () => run(async () => {
    load(await api("update_dev_portal_task", {
      id: task.id, title, description: description.trim() || null, priority, type,
      assignedTo: assignee === UNASSIGNED ? null : assignee, dueDate: dueDateToPortal(due),
    }));
    onChanged(); toast.success("Task saved");
  });
  const changeStatus = () => run(async () => {
    load(await api("set_dev_portal_task_status", { id: task.id, status, ...(reason.trim() ? { reason } : {}) }));
    setReason(""); onChanged(); toast.success(`Status is now ${statusLabel(status)}`);
  });
  const addComment = () => run(async () => {
    load(await api("add_dev_portal_task_comment", { id: task.id, content: comment }));
    setComment(""); onChanged();
  });
  const remove = () => run(async () => {
    await api("delete_dev_portal_task", { id: task.id });
    toast.success("Task deleted"); onChanged(); onClose();
  });
  const assigneeKnown = assignee === UNASSIGNED || members.some((m) => m.userId === assignee);
  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>{task.key && <span className="mono text-sm text-muted-foreground mr-2">{task.key}</span>}{detail?.title ?? task.title}</DialogTitle>
        <DialogDescription>{task.projectName ?? "Dev Portal task"}</DialogDescription>
      </DialogHeader>
      {!detail && !error && <p className="field-help" role="status">Loading task…</p>}
      {detail && <div className="space-y-5">
        <section className="space-y-3" aria-label="Task details">
          <div className="space-y-1"><Label htmlFor="portal-task-edit-title">Title</Label>
            <Input id="portal-task-edit-title" value={title} maxLength={255} onChange={(e) => setTitle(e.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor="portal-task-edit-description">Description</Label>
            <Textarea id="portal-task-edit-description" value={description} maxLength={10000} onChange={(e) => setDescription(e.target.value)} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1"><Label htmlFor="portal-task-edit-priority">Priority</Label>
              <Input id="portal-task-edit-priority" value={priority} onChange={(e) => setPriority(e.target.value)} /></div>
            <div className="space-y-1"><Label htmlFor="portal-task-edit-type">Type</Label>
              <Input id="portal-task-edit-type" value={type} onChange={(e) => setType(e.target.value)} /></div>
            <div className="space-y-1"><Label htmlFor="portal-task-edit-assignee">Assigned to</Label>
              <Select value={assignee} onValueChange={setAssignee}>
                <SelectTrigger id="portal-task-edit-assignee" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={UNASSIGNED}>Unassigned</SelectItem>
                  {!assigneeKnown && <SelectItem value={assignee}>{detail.assigneeName ?? assignee}</SelectItem>}
                  {members.map((m) => <SelectItem key={m.userId} value={m.userId}>{m.name}</SelectItem>)}
                </SelectContent>
              </Select></div>
            <div className="space-y-1"><Label htmlFor="portal-task-edit-due">Due date</Label>
              <Input id="portal-task-edit-due" type="date" value={due} onChange={(e) => setDue(e.target.value)} /></div>
          </div>
          <Button size="sm" disabled={busy || !dirty || !title.trim() || !priority.trim() || !type.trim()} onClick={() => void save()}><Save className="size-3.5" />Save changes</Button>
        </section>

        <section className="space-y-2 border-t border-border pt-4" aria-label="Task status">
          <h3 className="text-sm font-medium">Status</h3>
          <div className="flex flex-wrap gap-2">
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger aria-label="Task status" className="w-44"><SelectValue /></SelectTrigger>
              <SelectContent>{statusChoices(detail.status).map((s) => <SelectItem key={s} value={s}>{statusLabel(s)}</SelectItem>)}</SelectContent>
            </Select>
            <Input aria-label="Reason for the status change" className="flex-1 min-w-40" placeholder="Reason (optional)" value={reason} maxLength={2000} onChange={(e) => setReason(e.target.value)} />
            <Button size="sm" variant="outline" disabled={busy || status === detail.status} onClick={() => void changeStatus()}>Update status</Button>
          </div>
          {detail.history.length > 0 && <ul className="text-xs text-muted-foreground space-y-0.5">
            {detail.history.map((h, i) => <li key={i}>
              {h.from ? `${statusLabel(h.from)} → ` : ""}<span className="text-foreground">{statusLabel(h.to)}</span>
              {h.by && ` · ${h.by}`}{h.at && ` · ${when(h.at)}`}{h.reason && ` · “${h.reason}”`}
            </li>)}
          </ul>}
        </section>

        <section className="space-y-2 border-t border-border pt-4" aria-label="Task comments">
          <h3 className="text-sm font-medium flex items-center gap-2"><MessageSquare className="size-4" />Comments<Badge variant="outline">{detail.comments.length}</Badge></h3>
          {detail.comments.length === 0 && <p className="field-help">No comments yet.</p>}
          <ul className="space-y-2">
            {detail.comments.map((c) => <li key={c.id} className="text-sm">
              <p className="text-xs text-muted-foreground">{c.author}{c.createdAt && ` · ${when(c.createdAt)}`}{c.edited && " · edited"}</p>
              <p className="whitespace-pre-wrap">{c.content}</p>
            </li>)}
          </ul>
          <Textarea aria-label="New comment" placeholder="Write a comment…" value={comment} maxLength={10000} onChange={(e) => setComment(e.target.value)} />
          <Button size="sm" variant="outline" disabled={busy || !comment.trim()} onClick={() => void addComment()}><Send className="size-3.5" />Add comment</Button>
        </section>

        {detail.attachments.length > 0 && <p className="field-help">Attachments in Dev Portal: {detail.attachments.map((a) => a.fileName).join(", ")}</p>}
        <div className="border-t border-border pt-4">
          <Button size="sm" variant="outline" className="text-destructive" disabled={busy} onClick={() => setConfirming(true)}><Trash2 className="size-3.5" />Delete task</Button>
        </div>
      </div>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {confirming && <ConfirmDelete title="Delete this task?" confirmLabel="Delete task" busy={busy} error={error}
        description={<>This removes <strong className="text-foreground">{detail?.title ?? task.title}</strong> from Dev Portal for everyone.</>}
        onConfirm={() => void remove()} onClose={() => setConfirming(false)} />}
    </DialogContent>
  </Dialog>;
}
