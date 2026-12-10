import { useEffect, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { fail } from "./common";
import { isCleanupCandidate, isPermanentBranch } from "../../shared/branches";
import type { BranchPipelines, Project, Results } from "../../shared/contracts";

export function BranchCleanup({ project, data, onClose, onDeleted }: {
  project: Project; data: BranchPipelines; onClose: () => void; onDeleted: (branches: string[]) => void;
}) {
  /** Null until the open merge requests are known, so nothing with one is ticked by accident. */
  const [open, setOpen] = useState<Set<string> | null>(null);
  const [warning, setWarning] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<Results["delete_branches"]["failed"]>([]);
  const noun = data.provider === "github" ? "pull request" : "merge request";

  useEffect(() => {
    let live = true;
    const start = (branches: Set<string>) => {
      if (!live) return;
      setOpen(branches);
      setPicked(new Set(data.branches.filter((b) => isCleanupCandidate(b) && !branches.has(b.branch)).map((b) => b.branch)));
    };
    api("list_pull_requests", { projectId: project.id })
      .then((result) => start(new Set(result.pullRequests.map((pr) => pr.branch))))
      .catch((e) => { if (live) setWarning(`Open ${noun}s could not be checked: ${fail(e)}`); start(new Set()); });
    return () => { live = false; };
  }, []);

  const deletable = data.branches.filter((b) => !b.locked && !isPermanentBranch(b.branch))
    .sort((a, b) => Number(isCleanupCandidate(b)) - Number(isCleanupCandidate(a)));
  const shown = deletable.filter((b) => b.branch.toLowerCase().includes(search.trim().toLowerCase()));
  const selected = deletable.filter((b) => picked.has(b.branch)).map((b) => b.branch);
  const toggle = (branch: string, on: boolean) => setPicked((previous) => {
    const next = new Set(previous);
    if (on) next.add(branch); else next.delete(branch);
    return next;
  });

  async function remove() {
    setBusy(true); setFailed([]);
    try {
      const result = await api("delete_branches", { projectId: project.id, branches: selected });
      if (result.deleted.length) {
        toast.success(`Deleted ${result.deleted.length} ${result.deleted.length === 1 ? "branch" : "branches"}`);
        onDeleted(result.deleted);
      }
      if (result.failed.length) setFailed(result.failed);
      else onClose();
    } catch (e) {
      toast.error(fail(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(next) => { if (!next && !busy) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Clean up branches</DialogTitle>
          <DialogDescription>
            Feature and bug fix branches are ticked. Untick any you still need, or tick others to add them. Deleting removes them
            from {data.repository} and cannot be undone. Local branches are kept.
          </DialogDescription>
        </DialogHeader>
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Filter branches by name..." aria-label="Filter branches" />
        {warning && <p className="form-error" role="alert">{warning}</p>}
        <div className="max-h-72 overflow-auto space-y-1 pr-1">
          {!open ? <p className="field-help flex items-center gap-2"><LoaderCircle className="size-3.5 animate-spin" /> Checking open {noun}s…</p>
            : shown.map((b) => (
              <label key={b.branch} className="flex items-center gap-2 text-xs py-1 px-1 rounded hover:bg-muted/50">
                <Checkbox checked={picked.has(b.branch)} disabled={busy} onCheckedChange={(on) => toggle(b.branch, on === true)} />
                <span className="mono truncate flex-1" title={b.branch}>{b.branch}</span>
                {open.has(b.branch) && <span className="shrink-0 text-amber-500">open {noun}</span>}
                {b.merged && <span className="shrink-0 text-muted-foreground">merged</span>}
              </label>
            ))}
          {open && !shown.length && <p className="field-help text-center py-2">No branches can be deleted{search.trim() ? " with that name" : ""}.</p>}
        </div>
        {failed.length > 0 && (
          <div className="form-error max-h-24 overflow-auto" role="alert">
            {failed.map((f) => <p key={f.branch}><span className="mono">{f.branch}</span>: {f.message}</p>)}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button variant="destructive" disabled={busy || !open || !selected.length} onClick={() => void remove()}>
            {busy ? "Deleting..." : `Delete ${selected.length} ${selected.length === 1 ? "branch" : "branches"}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
