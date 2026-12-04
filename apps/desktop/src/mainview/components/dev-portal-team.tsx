import { useEffect, useState } from "react";
import { Mail, UserMinus, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/lib/api";
import { fail } from "./common";
import { ConfirmDelete } from "./dev-portal-confirm";
import type { DevPortalMember, DevPortalRole, DevPortalUser } from "../../shared/contracts";

/** A linked local folder, or a Dev Portal project by its own ID (which has no local team to update). */
export type PortalTeamTarget = { projectId: string; remoteId?: never } | { remoteId: string; projectId?: never };

export function PortalTeam({ target, onAdded }: { target: PortalTeamTarget; onAdded?: () => void }) {
  const [members, setMembers] = useState<DevPortalMember[]>([]);
  const [users, setUsers] = useState<DevPortalUser[]>([]);
  const [roles, setRoles] = useState<DevPortalRole[]>([]);
  const [userId, setUserId] = useState("");
  const [roleId, setRoleId] = useState("");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadingMembers, setLoadingMembers] = useState(true);
  const [error, setError] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("");
  const [removing, setRemoving] = useState<DevPortalMember | null>(null);
  const [removeError, setRemoveError] = useState("");
  useEffect(() => {
    setError("");
    setLoadingMembers(true);
    void api("list_dev_portal_members", target).then(setMembers)
      .catch((e) => setError(fail(e))).finally(() => setLoadingMembers(false));
    void api("list_dev_portal_users").then(setUsers).catch((e) => setError(fail(e)));
    void api("list_dev_portal_roles").then(setRoles).catch((e) => setError(fail(e)));
  }, [target.projectId, target.remoteId]);
  async function add() {
    setBusy(true); setError("");
    try {
      setMembers(await api("add_dev_portal_member", { ...target, userId, roleId }));
      onAdded?.();
      setUserId(""); setRoleId("");
      toast.success("Member added to Dev Portal project");
    } catch (e) { setError(fail(e)); }
    finally { setBusy(false); }
  }
  async function changeRole(member: DevPortalMember, newRoleId: string) {
    setBusy(true); setError("");
    try {
      setMembers(await api("set_dev_portal_member_role", { ...target, userId: member.userId, roleId: newRoleId }));
      toast.success(`Updated ${member.name}'s role`);
    } catch (e) { setError(fail(e)); }
    finally { setBusy(false); }
  }
  async function remove() {
    if (!removing) return;
    setBusy(true); setRemoveError("");
    try {
      setMembers(await api("remove_dev_portal_member", { ...target, userId: removing.userId }));
      toast.success(`Removed ${removing.name} from the Dev Portal project`);
      setRemoving(null);
    } catch (e) { setRemoveError(fail(e)); }
    finally { setBusy(false); }
  }
  async function invite() {
    setBusy(true); setError("");
    try {
      await api("invite_dev_portal_member", { ...target, email: inviteEmail, roleId: inviteRole });
      toast.success(`Invited ${inviteEmail.trim()}`);
      setInviteEmail(""); setInviteRole("");
    } catch (e) { setError(fail(e)); }
    finally { setBusy(false); }
  }
  const available = users.filter((user) =>
    !members.some((member) => member.userId === user.id) &&
    (!query.trim() || `${user.name} ${user.email || ""}`.toLowerCase().includes(query.trim().toLowerCase())));
  return <div className="border border-border rounded-lg p-4 space-y-3">
    <div>
      <h3 className="text-sm font-medium">Dev Portal members</h3>
      <p className="field-help">Membership and roles come from the Dev Portal project. Adding a member grants them access there.</p>
    </div>
    {loadingMembers && <p className="field-help" role="status">Loading project members…</p>}
    {!loadingMembers && members.length === 0 && <p className="field-help">No members returned for this project.</p>}
    {members.map((member) => <div key={member.userId} className="text-sm flex items-center justify-between gap-2">
      <span className="truncate">{member.name} {member.email && <span className="mono text-muted-foreground">{member.email}</span>}</span>
      <span className="flex items-center gap-1 shrink-0">
        {member.memberId && roles.length > 0
          ? <Select value={roles.find((role) => role.name === member.roleName)?.id ?? ""} disabled={busy} onValueChange={(value) => void changeRole(member, value)}>
            <SelectTrigger size="sm" aria-label={`Role of ${member.name}`} className="h-7 w-36"><SelectValue placeholder={member.roleName || "No role"} /></SelectTrigger>
            <SelectContent>{roles.map((role) => <SelectItem key={role.id} value={role.id}>{role.name}</SelectItem>)}</SelectContent>
          </Select>
          : member.roleName && <span className="field-help">{member.roleName}</span>}
        {member.memberId && <Button size="sm" variant="ghost" className="h-7 px-2 text-destructive" disabled={busy} aria-label={`Remove ${member.name}`}
          onClick={() => { setRemoveError(""); setRemoving(member); }}><UserMinus className="size-3.5" /></Button>}
      </span>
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
    <div className="space-y-2 border-t border-border pt-3">
      <h4 className="text-xs font-medium">Invite by email</h4>
      <p className="field-help">For someone who is not in the list above. They get an invitation to join this project.</p>
      <div className="grid grid-cols-2 gap-2">
        <Input aria-label="Invite email" type="email" placeholder="name@example.com" value={inviteEmail} onChange={(event) => setInviteEmail(event.target.value)} />
        <Select value={inviteRole} onValueChange={setInviteRole}>
          <SelectTrigger aria-label="Invite role"><SelectValue placeholder="Choose a role" /></SelectTrigger>
          <SelectContent>{roles.map((role) => <SelectItem key={role.id} value={role.id}>{role.name}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <Button size="sm" variant="outline" disabled={busy || !inviteEmail.trim() || !inviteRole} onClick={() => void invite()}><Mail className="size-3.5" />Send invitation</Button>
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {removing && <ConfirmDelete title={`Remove ${removing.name}?`} confirmLabel="Remove member" busy={busy} error={removeError}
      description={`${removing.name} loses access to this project in Dev Portal. You can add them again later.`}
      onConfirm={() => void remove()} onClose={() => setRemoving(null)} />}
  </div>;
}
