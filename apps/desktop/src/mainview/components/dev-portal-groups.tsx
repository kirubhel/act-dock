import { useState } from "react";
import { FolderTree, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { subGroupsOf } from "@/lib/dev-portal-groups";
import { fail } from "./common";
import { ConfirmDelete } from "./dev-portal-confirm";
import { useDevPortalGroups } from "./dev-portal-place";

type Edit =
  | { kind: "group"; mode: "create" }
  | { kind: "subgroup"; mode: "create"; groupId: string; groupName: string }
  | { kind: "group" | "subgroup"; mode: "rename"; id: string; name: string };
type Removal = { kind: "group" | "subgroup"; id: string; name: string };

/** One dialog serves creating a group, creating a subgroup under a group, and renaming either. */
function NameDialog({ edit, onClose, onSaved }: { edit: Edit; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(edit.mode === "rename" ? edit.name : "");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const title = edit.mode === "rename" ? `Rename ${edit.kind}` : edit.kind === "group" ? "New group" : `New subgroup in ${edit.groupName}`;
  async function save() {
    setBusy(true); setError("");
    try {
      if (edit.mode === "rename") {
        await api(edit.kind === "group" ? "update_dev_portal_group" : "update_dev_portal_subgroup", { id: edit.id, name });
      } else if (edit.kind === "group") {
        await api("create_dev_portal_group", { name, ...(description.trim() ? { description } : {}) });
      } else {
        await api("create_dev_portal_subgroup", { groupId: edit.groupId, name, ...(description.trim() ? { description } : {}) });
      }
      toast.success(edit.mode === "rename" ? "Renamed" : `Created ${name.trim()}`);
      onSaved(); onClose();
    } catch (e) { setError(fail(e)); }
    finally { setBusy(false); }
  }
  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
    <DialogContent>
      <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>Shown in Dev Portal to everyone who can see this {edit.kind}.</DialogDescription></DialogHeader>
      <div className="space-y-3">
        <div className="space-y-1"><Label htmlFor="portal-group-name">Name</Label>
          <Input id="portal-group-name" value={name} maxLength={100} autoFocus onChange={(e) => setName(e.target.value)} /></div>
        {edit.mode === "create" && <div className="space-y-1"><Label htmlFor="portal-group-description">Description (optional)</Label>
          <Input id="portal-group-description" value={description} maxLength={2000} onChange={(e) => setDescription(e.target.value)} /></div>}
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <DialogFooter>
        <Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
        <Button disabled={busy || !name.trim()} onClick={() => void save()}>{busy ? "Saving…" : edit.mode === "rename" ? "Rename" : "Create"}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

/** The portal's groups and the subgroups inside them: create, rename and delete. */
export function DevPortalGroups({ onChanged }: { onChanged?: () => void }) {
  const { groups, subGroups, loading, error, reload } = useDevPortalGroups();
  const [edit, setEdit] = useState<Edit | null>(null);
  const [removal, setRemoval] = useState<Removal | null>(null);
  const [busy, setBusy] = useState(false);
  const [removeError, setRemoveError] = useState("");
  const changed = () => { void reload(); onChanged?.(); };
  async function remove() {
    if (!removal) return;
    setBusy(true); setRemoveError("");
    try {
      await api(removal.kind === "group" ? "delete_dev_portal_group" : "delete_dev_portal_subgroup", { id: removal.id });
      toast.success(`Deleted ${removal.name}`);
      setRemoval(null); changed();
    } catch (e) { setRemoveError(fail(e)); }
    finally { setBusy(false); }
  }
  return <section className="border border-border rounded-lg p-4 space-y-3" aria-label="Dev Portal groups">
    <div className="flex items-center justify-between gap-2">
      <h2 className="text-sm font-medium flex items-center gap-2"><FolderTree className="size-4" />Groups</h2>
      <Button size="sm" variant="outline" onClick={() => setEdit({ kind: "group", mode: "create" })}><Plus className="size-3.5" />New group</Button>
    </div>
    {loading && <p className="field-help" role="status">Loading groups…</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {!loading && !error && groups.length === 0 && <p className="field-help">No groups yet. Groups organise projects in Dev Portal.</p>}
    <ul className="space-y-2">
      {groups.map((group) => <li key={group.id} className="border border-border/70 rounded-md p-2 space-y-1">
        <div className="flex items-center gap-1 text-sm">
          <span className="font-medium truncate">{group.name}</span>
          {group.projectCount !== undefined && <span className="field-help ml-2">{group.projectCount} project{group.projectCount === 1 ? "" : "s"}</span>}
          <span className="ml-auto flex gap-1">
            <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => setEdit({ kind: "subgroup", mode: "create", groupId: group.id, groupName: group.name })}><Plus className="size-3.5" />Subgroup</Button>
            <Button size="sm" variant="ghost" className="h-7 px-2" aria-label={`Rename ${group.name}`} onClick={() => setEdit({ kind: "group", mode: "rename", id: group.id, name: group.name })}><Pencil className="size-3.5" /></Button>
            <Button size="sm" variant="ghost" className="h-7 px-2 text-destructive" aria-label={`Delete ${group.name}`} onClick={() => { setRemoveError(""); setRemoval({ kind: "group", id: group.id, name: group.name }); }}><Trash2 className="size-3.5" /></Button>
          </span>
        </div>
        {subGroupsOf(subGroups, group.id).map((sub) => <div key={sub.id} className="flex items-center gap-1 text-sm pl-5">
          <span className="truncate text-muted-foreground">{sub.name}</span>
          <span className="ml-auto flex gap-1">
            <Button size="sm" variant="ghost" className="h-7 px-2" aria-label={`Rename ${sub.name}`} onClick={() => setEdit({ kind: "subgroup", mode: "rename", id: sub.id, name: sub.name })}><Pencil className="size-3.5" /></Button>
            <Button size="sm" variant="ghost" className="h-7 px-2 text-destructive" aria-label={`Delete ${sub.name}`} onClick={() => { setRemoveError(""); setRemoval({ kind: "subgroup", id: sub.id, name: sub.name }); }}><Trash2 className="size-3.5" /></Button>
          </span>
        </div>)}
      </li>)}
    </ul>
    {edit && <NameDialog edit={edit} onClose={() => setEdit(null)} onSaved={changed} />}
    {removal && <ConfirmDelete title={`Delete ${removal.kind} “${removal.name}”?`} confirmLabel={`Delete ${removal.kind}`} busy={busy} error={removeError}
      description={`This removes the ${removal.kind} from Dev Portal for everyone. Check that nothing you still need is inside it first.`}
      onConfirm={() => void remove()} onClose={() => setRemoval(null)} />}
  </section>;
}
