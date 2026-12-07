import { expect, test } from "bun:test";
import { describeAskChange, projectChangeRequest } from "../src/mainview/lib/dev-portal-ask-proposals";

const project = { kind: "project" as const, localProjectId: "local", localProjectName: "Billing local",
  projectId: "remote", projectName: "Billing portal", description: "Billing API",
  repositoryUrl: "https://git.example.com/team/billing.git" };

test("project proposal names both sides and all fields before confirmation", () => {
  const display = describeAskChange(project);
  expect(display.title).toContain("Billing local");
  expect(display.detail.join(" ")).toContain("Billing API");
  expect(display.detail.join(" ")).toContain("https://git.example.com/team/billing.git");
  expect(display.detail.join(" ")).toContain("remote");
});

test("confirmed project proposal routes to the existing portal update method", () => {
  expect(projectChangeRequest(project)).toEqual({ remoteId: "remote", description: "Billing API",
    repositoryUrl: "https://git.example.com/team/billing.git" });
});
