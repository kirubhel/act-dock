import type { DevPortalGroup, DevPortalSubGroup } from "../../shared/contracts";

/** Radix selects cannot hold an empty value, so "no group" is this placeholder. */
export const NONE = "__none__";
export const fromChoice = (value: string) => (value === NONE ? undefined : value);

export const subGroupsOf = (subGroups: DevPortalSubGroup[], groupId?: string) =>
  groupId ? subGroups.filter((s) => s.groupId === groupId) : [];

/** "Core / API" for a project's place in the portal's hierarchy; empty when it has none or the names are unknown. */
export function placeLabel(groups: DevPortalGroup[], subGroups: DevPortalSubGroup[], place: { groupId?: string; subGroupId?: string }): string {
  const group = groups.find((g) => g.id === place.groupId)?.name;
  const sub = subGroups.find((s) => s.id === place.subGroupId)?.name;
  return [group, sub].filter(Boolean).join(" / ");
}
