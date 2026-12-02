import type { Project } from "../../shared/contracts";

export function linkedLocalProjects(projects: Project[], portalProjectId: string, baseUrl?: string): Project[] {
  return projects.filter((project) =>
    project.devPortalProjectId === portalProjectId &&
    !!baseUrl && project.devPortalBaseUrl === baseUrl,
  );
}

/** Local projects with no link to the connection in use (never linked, or linked to an older connection). */
export function unlinkedLocalProjects(projects: Project[], baseUrl: string): Project[] {
  return projects.filter((project) => !(project.devPortalProjectId && project.devPortalBaseUrl === baseUrl));
}
