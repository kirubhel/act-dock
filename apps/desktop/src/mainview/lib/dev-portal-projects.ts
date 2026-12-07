import type { DevPortalProject, Project } from "../../shared/contracts";

export function linkedLocalProjects(projects: Project[], portalProjectId: string, baseUrl?: string): Project[] {
  return projects.filter((project) =>
    project.devPortalProjectId === portalProjectId &&
    !!baseUrl && project.devPortalBaseUrl === baseUrl,
  );
}

/** Local folders that can be published without creating a duplicate portal project. */
export function unlinkedLocalProjects(projects: Project[], baseUrl: string, portalProjects: DevPortalProject[] = []): Project[] {
  const portalNames = new Set(portalProjects.map((project) => project.name.trim().toLowerCase()));
  return projects.filter((project) =>
    !(project.devPortalProjectId && project.devPortalBaseUrl === baseUrl) &&
    !portalNames.has(project.name.trim().slice(0, 63).toLowerCase()),
  );
}
