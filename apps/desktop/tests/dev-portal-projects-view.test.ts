import { expect, test } from "bun:test";
import { linkedLocalProjects } from "../src/mainview/lib/dev-portal-projects";
import type { Project } from "../src/shared/contracts";

test("portal project view shows only local folders linked to the current connection", () => {
  const projects = [
    { id: "backend", name: "Backend", devPortalProjectId: "17", devPortalBaseUrl: "https://portal.example.com/api/v1" },
    { id: "old", name: "Old link", devPortalProjectId: "17", devPortalBaseUrl: "https://old.example.com/api/v1" },
    { id: "frontend", name: "Frontend", devPortalProjectId: "18", devPortalBaseUrl: "https://portal.example.com/api/v1" },
  ] as Project[];

  expect(linkedLocalProjects(projects, "17", "https://portal.example.com/api/v1").map((project) => project.id))
    .toEqual(["backend"]);
});
