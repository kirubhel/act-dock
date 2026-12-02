import type { Project } from "../../shared/contracts";

export function linkedLocalProjects(projects: Project[], portalProjectId: string, baseUrl?: string): Project[] {
  return projects.filter((project) =>
    project.devPortalProjectId === portalProjectId &&
    !!baseUrl && project.devPortalBaseUrl === baseUrl,
  );
}
