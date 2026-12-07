import { expect, test } from "bun:test";
import { linkedLocalProjects, unlinkedLocalProjects } from "../src/mainview/lib/dev-portal-projects";
import type { DevPortalProject, Project } from "../src/shared/contracts";

test("portal project view shows only local folders linked to the current connection", () => {
  const projects = [
    { id: "backend", name: "Backend", devPortalProjectId: "17", devPortalBaseUrl: "https://portal.example.com/api/v1" },
    { id: "old", name: "Old link", devPortalProjectId: "17", devPortalBaseUrl: "https://old.example.com/api/v1" },
    { id: "frontend", name: "Frontend", devPortalProjectId: "18", devPortalBaseUrl: "https://portal.example.com/api/v1" },
  ] as Project[];

  expect(linkedLocalProjects(projects, "17", "https://portal.example.com/api/v1").map((project) => project.id))
    .toEqual(["backend"]);
});

test("projects missing from Dev Portal include never-linked folders and folders linked to an older connection", () => {
  const projects = [
    { id: "a", name: "Linked", devPortalProjectId: "1", devPortalBaseUrl: "https://portal.example.com/api/v1" },
    { id: "b", name: "Never linked" },
    { id: "c", name: "Old link", devPortalProjectId: "2", devPortalBaseUrl: "https://old.example.com/api/v1" },
  ] as Project[];
  expect(unlinkedLocalProjects(projects, "https://portal.example.com/api/v1").map((p) => p.id)).toEqual(["b", "c"]);
});

test("addable local folders exclude projects whose names already exist in Dev Portal", () => {
  const projects = [
    { id: "existing", name: " admin-service " },
    { id: "new", name: "new-service" },
    { id: "linked", name: "linked-service", devPortalProjectId: "3", devPortalBaseUrl: "https://portal.example.com/api/v1" },
  ] as Project[];
  const portalProjects = [{ id: "1", name: "Admin-Service" }] as DevPortalProject[];

  expect(unlinkedLocalProjects(projects, "https://portal.example.com/api/v1", portalProjects).map((project) => project.id))
    .toEqual(["new"]);
});
