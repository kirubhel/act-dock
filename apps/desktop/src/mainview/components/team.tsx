import { useEffect, useState } from "react";
import { Trash2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/lib/api";
import { fail } from "./common";
import type { DevPortalMember, DevPortalRole, DevPortalUser, Member, MemberList } from "../../shared/contracts";

type Scope = { category: string; projectId?: never } | { projectId: string; category?: never };

function PortalTeam({ projectId, onAdded }: { projectId: string; onAdded: () => void }) {
  const [members, setMembers] = useState<DevPortalMember[]>([]);
  const [users, setUsers] = useState<DevPortalUser[]>([]);
  const [roles, setRoles] = useState<DevPortalRole[]>([]);
  const [userId, setUserId] = useState("");
  const [roleId, setRoleId] = useState("");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadingMembers, setLoadingMembers] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    setError("");
    setLoadingMembers(true);
    void api("list_dev_portal_members", { projectId }).then(setMembers)
      .catch((e) => setError(fail(e))).finally(() => setLoadingMembers(false));
    void api("list_dev_portal_users").then(setUsers).catch((e) => setError(fail(e)));
    void api("list_dev_portal_roles").then(setRoles).catch((e) => setError(fail(e)));
  }, [projectId]);
  async function add() {
    setBusy(true); setError("");
    try {
      setMembers(await api("add_dev_portal_member", { projectId, userId, roleId }));
      onAdded();
      setUserId(""); setRoleId("");
      toast.success("Member added to Dev Portal project");
    } catch (e) { setError(fail(e)); }
    finally { setBusy(false); }
  }
  const available = users.filter((user) =>
    !members.some((member) => member.userId === user.id) &&
    (!query.trim() || `${user.name} ${user.email || ""}`.toLowerCase().includes(query.trim().toLowerCase())));
  return <div className="border border-border rounded-lg p-4 space-y-3">
    <div>
      <h3 className="text-sm font-medium">Dev Portal members</h3>
      <p className="field-help">Membership and roles come from the linked Dev Portal project. Adding a member grants access there.</p>
    </div>
    {loadingMembers && <p className="field-help" role="status">Loading project members…</p>}
    {!loadingMembers && members.length === 0 && <p className="field-help">No members returned for this project.</p>}
    {members.map((member) => <div key={member.userId} className="text-sm flex justify-between gap-2">
      <span className="truncate">{member.name} {member.email && <span className="mono text-muted-foreground">{member.email}</span>}</span>
      {member.roleName && <span className="field-help">{member.roleName}</span>}
    </div>)}
    <Input aria-label="Find Dev Portal user" placeholder="Find a user by name or email" value={query}
      onChange={(event) => setQuery(event.target.value)} />
    <div className="grid grid-cols-2 gap-2">
      <Select value={userId} onValueChange={setUserId}>
        <SelectTrigger aria-label="Dev Portal user"><SelectValue placeholder="Choose a user" /></SelectTrigger>
        <SelectContent>{available.map((user) => <SelectItem key={user.id} value={user.id}>{user.name}{user.email ? ` (${user.email})` : ""}</SelectItem>)}</SelectContent>
      </Select>
      <Select value={roleId} onValueChange={setRoleId}>
        <SelectTrigger aria-label="Dev Portal role"><SelectValue placeholder="Choose a role" /></SelectTrigger>
        <SelectContent>{roles.map((role) => <SelectItem key={role.id} value={role.id}>{role.name}</SelectItem>)}</SelectContent>
      </Select>
    </div>
    <Button size="sm" disabled={busy || !userId || !roleId} onClick={() => void add()}><UserPlus className="size-3.5" />Add member</Button>
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>;
}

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
    {scope.projectId && remoteProjectId && <PortalTeam key={`${scope.projectId}:${remoteBaseUrl}:${remoteProjectId}`} projectId={scope.projectId} onAdded={reloadLocal} />}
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
