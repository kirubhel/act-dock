import type { DevPortalBuild } from "../../shared/contracts";

export type StoreApp = { id: string; name: string; groupName?: string; latest: DevPortalBuild[]; older: DevPortalBuild[] };

/** One entry per app: the newest build for each platform, with the rest as history. `builds` arrive newest first. */
export function storeApps(builds: DevPortalBuild[], query = "", platform = ""): StoreApp[] {
  const apps = new Map<string, StoreApp>();
  const needle = query.trim().toLowerCase();
  for (const build of builds) {
    if (platform && build.platform !== platform) continue;
    if (needle && !`${build.appName} ${build.fileName ?? ""} ${build.version}`.toLowerCase().includes(needle)) continue;
    let app = apps.get(build.appId);
    if (!app) apps.set(build.appId, app = { id: build.appId, name: build.appName, groupName: build.groupName, latest: [], older: [] });
    (app.latest.some((b) => b.platform === build.platform) ? app.older : app.latest).push(build);
  }
  return [...apps.values()];
}

/** Named groups in alphabetical order, then everything with no group. */
export function byGroup<T extends { groupName?: string }>(items: T[]): { name: string; items: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const name = item.groupName ?? "";
    groups.set(name, [...(groups.get(name) ?? []), item]);
  }
  return [...groups].sort(([a], [b]) => (!a ? 1 : !b ? -1 : a.localeCompare(b))).map(([name, list]) => ({ name, items: list }));
}
