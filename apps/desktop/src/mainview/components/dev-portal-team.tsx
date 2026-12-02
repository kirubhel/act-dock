import { useEffect, useState } from "react";
import { UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/lib/api";
import { fail } from "./common";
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
