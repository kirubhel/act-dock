import { useEffect, useState } from "react";
import { Trash2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { fail } from "./common";
import { PortalTeam } from "./dev-portal-team";
import type { Member, MemberList } from "../../shared/contracts";

type Scope = { category: string; projectId?: never } | { projectId: string; category?: never };

export function TeamSettings({ scope, remoteProjectId, remoteBaseUrl }: { scope: Scope; remoteProjectId?: string; remoteBaseUrl?: string }) {
  const [list, setList] = useState<MemberList>({ members: [] });
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [login, setLogin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const target = scope.projectId ? { projectId: scope.projectId } : { category: scope.category! };
  const reloadLocal = () => void api("list_members", target).then(setList).catch((e) => setError(fail(e)));
  useEffect(() => {
    reloadLocal();
  }, [scope.projectId, scope.category, remoteProjectId]);
  async function run(call: () => Promise<MemberList>, reset = false) {
    setBusy(true); setError("");
    try { setList(await call()); if (reset) { setName(""); setEmail(""); setLogin(""); } }
    catch (e) { setError(fail(e)); }
    finally { setBusy(false); }
  }
  const canAdd = name.trim() && email.trim() && !busy;
  const add = () => void run(() => api("add_member", { ...target, name, email, ...(login.trim() ? { login } : {}) }), true);
  return <div className="tab-stack">
    {scope.projectId && remoteProjectId && <PortalTeam key={`${scope.projectId}:${remoteBaseUrl}:${remoteProjectId}`} target={{ projectId: scope.projectId }} onAdded={reloadLocal} />}
    <p className="field-help">
      {scope.projectId
        ? `Local report identities for this project. ${list.category ? `Members of ${list.category} are included automatically.` : ""}`
        : "Local identities for every project in this group. A project can add its own identities on top."}
      {" "}The Git username matches pull request authors and reviewers. These local identities do not grant Dev Portal access.
    </p>
    <div className="border border-border rounded-lg p-4 space-y-3">
      <Label htmlFor="member-name">Local Team</Label>
      {list.members.length === 0 && <p className="field-help">No local identities yet.</p>}
      {list.members.map((member: Member) => <div key={`${member.scope}:${member.email}`} className="flex items-center justify-between gap-2 text-sm">
        <span className="truncate">
          {member.name} <span className="mono text-muted-foreground">{member.email}</span>
          {member.login && <span className="field-help"> · @{member.login}</span>}
          {scope.projectId && member.scope === "category" && <span className="field-help"> · from {list.category}</span>}
        </span>
        {(!scope.projectId || member.scope === "project") && (
          <Button size="sm" variant="outline" disabled={busy} aria-label={`Remove ${member.name}`}
            onClick={() => void run(() => api("remove_member", { ...target, email: member.email }))}>
            <Trash2 className="size-3.5" />
          </Button>
        )}
      </div>)}
      <div className="flex gap-2">
        <Input id="member-name" value={name} placeholder="Name" autoComplete="off" onChange={(event) => setName(event.target.value)} />
        <Input aria-label="Member email" type="email" value={email} placeholder="name@company.com" autoComplete="off" spellCheck={false}
          onChange={(event) => setEmail(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter" && canAdd) add(); }} />
        <Input aria-label="GitHub or GitLab username (optional)" value={login} placeholder="Git username" autoComplete="off" spellCheck={false}
          onChange={(event) => setLogin(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter" && canAdd) add(); }} />
        <Button size="sm" disabled={!canAdd} onClick={add}><UserPlus className="size-3.5" />{remoteProjectId ? "Add local" : "Add"}</Button>
      </div>
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>;
}
