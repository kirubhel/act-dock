import { useState } from "react";
import { Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { fail } from "./common";
import { dueDateToPortal, statusLabel } from "@/lib/dev-portal-tasks";
import type { DevPortalChange } from "../../shared/contracts";

type Message = { role: "user" | "claude"; text: string };
type Proposal = { change: DevPortalChange; picked: boolean; state: "waiting" | "saving" | "saved" | "failed"; error?: string };

const describe = (c: DevPortalChange) => c.kind === "create"
  ? { title: `New task: ${c.title}`, detail: [c.projectName, c.priority, c.type, c.description] }
  : { title: `Update ${c.key ?? "task"}: ${c.taskTitle}`, detail: [c.projectName,
    c.status && `status → ${statusLabel(c.status)}`, c.title && `title → ${c.title}`,
    c.priority && `priority → ${c.priority}`, c.dueDate && `due → ${c.dueDate}`] };

async function save(c: DevPortalChange) {
  if (c.kind === "create") {
    await api("create_dev_portal_issue", { remoteId: c.projectId, title: c.title, priority: c.priority, type: c.type,
      ...(c.description ? { description: c.description } : {}) });
    return;
  }
  if (c.title || c.priority || c.dueDate) await api("update_dev_portal_task", { id: c.taskId,
    ...(c.title ? { title: c.title } : {}), ...(c.priority ? { priority: c.priority } : {}),
    ...(c.dueDate ? { dueDate: dueDateToPortal(c.dueDate) } : {}) });
  if (c.status) await api("set_dev_portal_task_status", { id: c.taskId, status: c.status });
}

/** Plain-language questions and requests about Dev Portal. Claude only proposes; Confirm is what saves. */
export function DevPortalAsk({ remoteId, onChanged }: { remoteId?: string; onChanged: () => void }) {
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [skipped, setSkipped] = useState(0);
  const [busy, setBusy] = useState<"" | "asking" | "saving">("");
  const [error, setError] = useState("");
  const pickable = proposals.filter((p) => p.picked && p.state !== "saved");

  async function ask() {
    const asked = question.trim();
    if (!asked || busy) return;
    setBusy("asking"); setError("");
    try {
      const reply = await api("ask_dev_portal", { question: asked, history: messages.slice(-10), ...(remoteId ? { remoteId } : {}) });
      setMessages((prev) => [...prev, { role: "user", text: asked }, { role: "claude", text: reply.answer.slice(0, 12000) }]);
      setProposals(reply.changes.map((change) => ({ change, picked: true, state: "waiting" })));
      setSkipped(reply.skipped);
      setQuestion("");
    } catch (e) { setError(fail(e)); }
    finally { setBusy(""); }
  }

  async function confirm() {
    setBusy("saving");
    const set = (index: number, next: Partial<Proposal>) => setProposals((prev) => prev.map((p, i) => i === index ? { ...p, ...next } : p));
    let saved = 0;
    // One at a time, so a failure is reported against the change that caused it.
    for (const [index, proposal] of proposals.entries()) {
      if (!proposal.picked || proposal.state === "saved") continue;
      set(index, { state: "saving", error: undefined });
      try { await save(proposal.change); set(index, { state: "saved" }); saved++; }
      catch (e) { set(index, { state: "failed", error: fail(e) }); }
    }
    setBusy("");
    if (saved) { toast.success(`Saved ${saved} change${saved === 1 ? "" : "s"} to Dev Portal`); onChanged(); }
  }

  return (
    <section className="border border-border rounded-lg p-4 space-y-3" aria-label="Ask about Dev Portal">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-medium flex items-center gap-2"><Sparkles className="size-4" />Ask</h2>
        {messages.length > 0 && <Button size="sm" variant="ghost" disabled={!!busy}
          onClick={() => { setMessages([]); setProposals([]); setSkipped(0); setError(""); }}>Clear</Button>}
      </div>
      <p className="field-help">Check tasks or ask for changes in your own words. Uses Claude Code on this computer, which sends your portal project and task text to Claude. Nothing is saved until you confirm.</p>
      {messages.length > 0 && <div className="space-y-2 max-h-80 overflow-y-auto" role="log">
        {messages.map((m, i) => <p key={i} className={`text-sm whitespace-pre-wrap break-words ${m.role === "user" ? "font-medium" : "text-muted-foreground"}`}>{m.text}</p>)}
      </div>}
      {proposals.length > 0 && <div className="space-y-2 border border-border/70 rounded-md p-3">
        <ul className="space-y-2">
          {proposals.map((p, i) => {
            const { title, detail } = describe(p.change);
            return <li key={i}>
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1" checked={p.picked} disabled={!!busy || p.state === "saved"}
                  onChange={(e) => setProposals((prev) => prev.map((x, j) => j === i ? { ...x, picked: e.target.checked } : x))} />
                <span className="min-w-0 flex-1 break-words">{title}
                  <span className="block text-xs text-muted-foreground whitespace-pre-wrap">{detail.filter(Boolean).join(" · ")}</span>
                  {p.error && <span className="block text-xs form-error" role="alert">{p.error}</span>}
                </span>
                {p.state !== "waiting" && <span className="field-help">{p.state === "saving" ? "Saving…" : p.state === "saved" ? "Saved" : "Failed"}</span>}
              </label>
            </li>;
          })}
        </ul>
        <Button size="sm" disabled={!!busy || pickable.length === 0} onClick={() => void confirm()}>
          {busy === "saving" ? "Saving…" : `Confirm ${pickable.length} change${pickable.length === 1 ? "" : "s"}`}
        </Button>
      </div>}
      {skipped > 0 && <p className="field-help">{skipped} suggested change{skipped === 1 ? " was" : "s were"} left out because it did not match a known project or task.</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="flex items-end gap-2">
        <Textarea aria-label="Your question or request" rows={2} maxLength={4000} value={question}
          placeholder={remoteId ? "What is still pending here? Add a task to write the docs." : "Which projects have overdue tasks? Add a task to Billing: fix login."}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void ask(); } }} />
        <Button size="sm" disabled={!!busy || !question.trim()} onClick={() => void ask()}>{busy === "asking" ? "Thinking…" : "Ask"}</Button>
      </div>
    </section>
  );
}
