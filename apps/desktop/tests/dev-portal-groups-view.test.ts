import { expect, test } from "bun:test";
import { fromChoice, NONE, placeLabel, subGroupsOf } from "../src/mainview/lib/dev-portal-groups";

const groups = [{ id: "g1", name: "Core" }, { id: "g2", name: "Ops" }];
const subs = [{ id: "s1", name: "API", groupId: "g1" }, { id: "s2", name: "Infra", groupId: "g2" }, { id: "s3", name: "Loose" }];

test("a subgroup list is limited to the chosen group", () => {
  expect(subGroupsOf(subs, "g1").map((s) => s.id)).toEqual(["s1"]);
  expect(subGroupsOf(subs, undefined)).toEqual([]);
});
test("the placeholder choice means no group", () => {
  expect(fromChoice(NONE)).toBeUndefined();
  expect(fromChoice("g1")).toBe("g1");
});
test("a project's place reads as group / subgroup, skipping names that are unknown", () => {
  expect(placeLabel(groups, subs, { groupId: "g1", subGroupId: "s1" })).toBe("Core / API");
  expect(placeLabel(groups, subs, { groupId: "g2" })).toBe("Ops");
  expect(placeLabel(groups, subs, { groupId: "gone" })).toBe("");
  expect(placeLabel(groups, subs, {})).toBe("");
});
