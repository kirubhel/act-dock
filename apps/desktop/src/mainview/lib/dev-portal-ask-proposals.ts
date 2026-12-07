import type { DevPortalChange } from "../../shared/contracts";
import { statusLabel } from "./dev-portal-tasks";

export function describeAskChange(change: DevPortalChange): { title: string; detail: string[] } {
  if (change.kind === "project") return {
    title: `Update ${change.projectName} from ${change.localProjectName}`,
    detail: [
      `Linked local folder: ${change.localProjectName}`,
      `Dev Portal ID: ${change.projectId}`,
      ...(change.description ? [`Description: ${change.description}`] : []),
      ...(change.repositoryUrl ? [`Repository: ${change.repositoryUrl}`] : []),
    ],
  };
  if (change.kind === "create") return {
    title: `New task: ${change.title}`,
    detail: [`${change.projectName} (${change.projectId})`, change.priority, change.type, change.description || ""],
  };
  return {
    title: `Update ${change.key ?? "task"}: ${change.taskTitle}`,
    detail: [`${change.projectName} · task ${change.taskId}`, change.status ? `status → ${statusLabel(change.status)}` : "",
      change.title ? `title → ${change.title}` : "", change.priority ? `priority → ${change.priority}` : "",
      change.dueDate ? `due → ${change.dueDate}` : ""],
  };
}

export function projectChangeRequest(change: Extract<DevPortalChange, { kind: "project" }>) {
  return { remoteId: change.projectId,
    ...(change.description ? { description: change.description } : {}),
    ...(change.repositoryUrl ? { repositoryUrl: change.repositoryUrl } : {}) };
}
