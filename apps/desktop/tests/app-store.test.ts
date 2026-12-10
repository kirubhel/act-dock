import { expect, test } from "bun:test";
import { byGroup, storeApps } from "../src/mainview/lib/app-store";
import { appNameFromFile } from "../src/runner/dev-portal-builds";
import type { DevPortalBuild } from "../src/shared/contracts";

const build = (id: string, appId: string, platform: string, groupName?: string): DevPortalBuild =>
  ({ id, appId, appName: appId, version: id, platform, groupName, external: false });

test("keeps the newest build per platform on top and filters by platform", () => {
  const builds = [build("3", "pos", "android"), build("2", "pos", "ios"), build("1", "pos", "android")];
  expect(storeApps(builds)[0]).toMatchObject({ latest: [{ id: "3" }, { id: "2" }], older: [{ id: "1" }] });
  expect(storeApps(builds, "", "ios")[0].latest.map((b) => b.id)).toEqual(["2"]);
  expect(storeApps(builds, "nothing")).toEqual([]);
});

test("puts ungrouped apps last", () => {
  expect(byGroup([{ groupName: undefined }, { groupName: "B" }, { groupName: "A" }]).map((g) => g.name)).toEqual(["A", "B", ""]);
});

test("names an app from its file when the portal gives no project", () => {
  expect(appNameFromFile("Link-Dine-v1.0.0-20201209.apk")).toBe("Link Dine");
  expect(appNameFromFile("Link-POS-V1.2.9-20261005-arm64.apk")).toBe("Link POS");
  expect(appNameFromFile("app.apk")).toBe("app");
});
