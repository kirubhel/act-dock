import { useCallback, useEffect, useState } from "react";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/lib/api";
import { NONE, fromChoice, subGroupsOf } from "@/lib/dev-portal-groups";
import { fail } from "./common";
import type { DevPortalGroup, DevPortalSubGroup } from "../../shared/contracts";

/** Groups and subgroups of the portal. A token without group access gets an error here, never a blocked form. */
export function useDevPortalGroups() {
  const [groups, setGroups] = useState<DevPortalGroup[]>([]);
  const [subGroups, setSubGroups] = useState<DevPortalSubGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const reload = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const [g, s] = await Promise.all([api("list_dev_portal_groups"), api("list_dev_portal_subgroups")]);
      setGroups(g); setSubGroups(s);
    } catch (e) { setError(fail(e)); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  return { groups, subGroups, loading, error, reload };
}

export function PlacePicker({ idPrefix, groups, subGroups, groupId, subGroupId, disabled, onChange }: {
  idPrefix: string; groups: DevPortalGroup[]; subGroups: DevPortalSubGroup[];
  groupId?: string; subGroupId?: string; disabled?: boolean;
  onChange: (place: { groupId?: string; subGroupId?: string }) => void;
}) {
  const options = subGroupsOf(subGroups, groupId);
  return <div className="grid grid-cols-2 gap-3">
    <div className="space-y-1"><Label htmlFor={`${idPrefix}-group`}>Group</Label>
      <Select value={groupId ?? NONE} disabled={disabled} onValueChange={(value) => onChange({ groupId: fromChoice(value) })}>
        <SelectTrigger id={`${idPrefix}-group`} className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>No group</SelectItem>
          {groups.map((g) => <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>)}
        </SelectContent>
      </Select></div>
    <div className="space-y-1"><Label htmlFor={`${idPrefix}-subgroup`}>Subgroup</Label>
      <Select value={subGroupId ?? NONE} disabled={disabled || !groupId || options.length === 0}
        onValueChange={(value) => onChange({ groupId, subGroupId: fromChoice(value) })}>
        <SelectTrigger id={`${idPrefix}-subgroup`} className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>No subgroup</SelectItem>
          {options.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
        </SelectContent>
      </Select></div>
  </div>;
}
