import { AppError } from "../shared/contracts";
import {
  getDevPortalConfig, hasNext, listDevPortalMembers, listDevPortalRoles, optionalString, portalProject, portalRequest, portalResponse, portalTask,
  records, requiredString, resolveTarget, type MemberTarget, type PortalMember, type PortalProject, type PortalTask,
} from "./dev-portal";
import { Store } from "./store";

/**
 * The rest of the Dev Portal API that Act Dock uses: editing and removing projects, managing who is in them,
 * groups and subgroups, and working a task after it exists. Every call goes through the same connection, token
 * and error handling as dev-portal.ts.
 *
 * The portal's update endpoints replace the whole record, so an edit reads the current record first and sends it
 * back with only the requested fields changed. Otherwise editing a name would clear the description and group.
 */

const enc = encodeURIComponent;
const idOf = (data: unknown, label: string) =>
  requiredString(typeof data === "string" ? data : data && typeof data === "object" ? (data as { id?: unknown }).id : undefined, label);
const cleaned = (body: Record<string, unknown>) => Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined));
function requireText(value: string, label: string, max: number): string {
  const text = value.trim();
  if (!text || text.length > max) throw new AppError("PORTAL_INPUT_INVALID", `Enter ${label} of 1 to ${max} characters.`);
  return text;
}
async function record(store: Store, path: string): Promise<Record<string, unknown>> {
  const data = await portalRequest(store, path);
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw new AppError("PORTAL_RESPONSE_INVALID", "Dev Portal returned an unexpected record.");
  return data as Record<string, unknown>;
}

// ── Projects ────────────────────────────────────────────────────────────────

export type PortalProjectEdit = {
  name?: string; description?: string | null; repositoryUrl?: string | null; isActive?: boolean;
  groupId?: string | null; subGroupId?: string | null;
};
export type PortalProjectDetail = PortalProject & { visibility?: string; memberCount?: number };

export async function getDevPortalProject(store: Store, remoteId: string): Promise<PortalProjectDetail> {
  const p = await record(store, `/projects/${enc(remoteId)}`);
  return { ...portalProject(p),
    ...(optionalString(p.visibility) ? { visibility: optionalString(p.visibility) } : {}),
    ...(typeof p.memberCount === "number" ? { memberCount: p.memberCount } : {}) };
}
export async function updateDevPortalProject(store: Store, remoteId: string, edit: PortalProjectEdit): Promise<PortalProjectDetail> {
  const current = await record(store, `/projects/${enc(remoteId)}`);
  const name = edit.name === undefined ? requiredString(current.name, "project name") : requireText(edit.name, "a project name", 63);
  // null clears a field, undefined keeps what the portal has.
  const pick = (next: string | null | undefined, key: string) => next === undefined ? current[key] ?? null : next === "" ? null : next;
  await portalRequest(store, `/projects/${enc(remoteId)}`, { method: "PUT", body: cleaned({
    name,
    description: pick(edit.description, "description"),
    repositoryUrl: pick(edit.repositoryUrl, "repositoryUrl"),
    visibility: current.visibility,
    avatar: current.avatar ?? null,
    isActive: edit.isActive ?? (typeof current.isActive === "boolean" ? current.isActive : true),
    groupId: pick(edit.groupId, "groupId"),
    subGroupId: pick(edit.subGroupId, "subGroupId"),
  }) });
  return getDevPortalProject(store, remoteId);
}
/** Soft-deletes the portal project, and unlinks every local folder that pointed at it so none is left dangling. */
export async function deleteDevPortalProject(store: Store, remoteId: string): Promise<{ unlinked: string[] }> {
  await portalRequest(store, `/projects/${enc(remoteId)}`, { method: "DELETE" });
  const baseUrl = getDevPortalConfig(store).baseUrl;
  const unlinked: string[] = [];
  for (const local of store.projects()) {
    if (local.devPortalProjectId !== remoteId || local.devPortalBaseUrl !== baseUrl) continue;
    const { devPortalProjectId: _id, devPortalBaseUrl: _url, ...rest } = local;
    store.putProject(rest);
    unlinked.push(local.id);
  }
  return { unlinked };
}
export async function moveDevPortalProject(store: Store, remoteId: string, to: { groupId?: string; subGroupId?: string }): Promise<PortalProjectDetail> {
  if (!to.groupId && !to.subGroupId) throw new AppError("PORTAL_INPUT_INVALID", "Choose a group or subgroup to move the project to.");
  await portalRequest(store, `/projects/${enc(remoteId)}/move`, { method: "POST", body: cleaned({ targetGroupId: to.groupId, targetSubGroupId: to.subGroupId }) });
  return getDevPortalProject(store, remoteId);
}

// ── Project members ─────────────────────────────────────────────────────────

/** The portal addresses a member by its membership record, so find it from the person's user ID. */
async function membership(store: Store, target: MemberTarget, userId: string): Promise<{ remoteId: string; member: PortalMember & { memberId: string } }> {
  const { remoteId, verify } = resolveTarget(store, target);
  const member = (await listDevPortalMembers(store, target)).find((m) => m.userId === userId);
  if (!member) throw new AppError("PORTAL_USER_MISSING", "That person is not a member of this project. Refresh the member list.");
  if (!member.memberId) throw new AppError("PORTAL_RESPONSE_INVALID", "Dev Portal did not return a membership ID for this member.");
  verify();
  return { remoteId, member: member as PortalMember & { memberId: string } };
}
export async function removeDevPortalMember(store: Store, target: MemberTarget, userId: string): Promise<PortalMember[]> {
  const { remoteId, member } = await membership(store, target, userId);
  await portalRequest(store, `/projects/${enc(remoteId)}/members/${enc(member.memberId)}`, { method: "DELETE" });
  return listDevPortalMembers(store, target);
}
export async function setDevPortalMemberRole(store: Store, target: MemberTarget, userId: string, roleId: string): Promise<PortalMember[]> {
  const { remoteId, member } = await membership(store, target, userId);
  const role = (await listDevPortalRoles(store)).find((r) => r.id === roleId);
  if (!role) throw new AppError("PORTAL_ROLE_MISSING", "Select a Dev Portal role from the list.");
  // shortcut: sends both spellings because this body is unverified, keep only the one the portal reads once confirmed
  await portalRequest(store, `/projects/${enc(remoteId)}/members/${enc(member.memberId)}/role`, { method: "PUT", body: { role: role.name, roleId } });
  return listDevPortalMembers(store, target);
}
/** Invites someone who has no portal account yet (or whom the user list does not show) by email. */
export async function inviteDevPortalMember(store: Store, target: MemberTarget, email: string, roleId: string): Promise<null> {
  const { remoteId } = resolveTarget(store, target);
  const address = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) || address.length > 254)
    throw new AppError("PORTAL_INPUT_INVALID", "Enter a valid email address.");
  await portalRequest(store, `/projects/${enc(remoteId)}/invite`, { method: "POST", body: { nodeType: "project", email: address, roleId } });
  return null;
}

// ── Groups and subgroups ────────────────────────────────────────────────────

export type PortalGroup = { id: string; name: string; description?: string; isActive?: boolean; projectCount?: number; subGroupCount?: number };
export type PortalSubGroup = PortalGroup & { groupId?: string; parentSubGroupId?: string };
export type PortalGroupInput = { name: string; description?: string };

const portalGroup = (g: Record<string, unknown>): PortalGroup => ({
  id: requiredString(g.id, "group ID"), name: requiredString(g.name, "group name"),
  ...(optionalString(g.description) ? { description: optionalString(g.description) } : {}),
  ...(typeof g.isActive === "boolean" ? { isActive: g.isActive } : {}),
  ...(typeof g.projectCount === "number" ? { projectCount: g.projectCount } : {}),
  ...(typeof g.subGroupCount === "number" ? { subGroupCount: g.subGroupCount } : {}),
});
const portalSubGroup = (g: Record<string, unknown>): PortalSubGroup => ({
  ...portalGroup(g),
  ...(optionalString(g.groupId) ? { groupId: optionalString(g.groupId) } : {}),
  ...(optionalString(g.parentSubGroupId) ? { parentSubGroupId: optionalString(g.parentSubGroupId) } : {}),
});
async function pages<T>(store: Store, path: string, map: (r: Record<string, unknown>) => T): Promise<T[]> {
  const out: T[] = [], joiner = path.includes("?") ? "&" : "?";
  for (let page = 1; page <= 100; page++) {
    const response = await portalResponse(store, page === 1 ? path : `${path}${joiner}page=${page}&pageSize=20`);
    out.push(...records(response.data).map(map));
    if (!hasNext(response.meta)) break;
  }
  return out;
}
export const listDevPortalGroups = (store: Store) => pages(store, "/groups", portalGroup);
export const listDevPortalSubGroups = (store: Store, groupId?: string) =>
  pages(store, groupId ? `/subgroups?groupId=${enc(groupId)}` : "/subgroups", portalSubGroup);
export async function createDevPortalGroup(store: Store, input: PortalGroupInput): Promise<PortalGroup> {
  const name = requireText(input.name, "a group name", 100);
  const id = idOf(await portalRequest(store, "/groups", { method: "POST", body: cleaned({ name, description: input.description?.trim() || undefined }) }), "group ID");
  return { id, name, ...(input.description?.trim() ? { description: input.description.trim() } : {}) };
}
export async function createDevPortalSubGroup(store: Store, input: PortalGroupInput & { groupId: string; parentSubGroupId?: string }): Promise<PortalSubGroup> {
  const name = requireText(input.name, "a subgroup name", 100);
  const id = idOf(await portalRequest(store, "/subgroups", { method: "POST", body: cleaned({
    groupId: input.groupId, name, description: input.description?.trim() || undefined, parentSubGroupId: input.parentSubGroupId,
  }) }), "subgroup ID");
  return { id, name, groupId: input.groupId, ...(input.parentSubGroupId ? { parentSubGroupId: input.parentSubGroupId } : {}),
    ...(input.description?.trim() ? { description: input.description.trim() } : {}) };
}
async function editGroup(store: Store, base: "/groups" | "/subgroups", id: string, edit: Partial<PortalGroupInput>): Promise<void> {
  const current = await record(store, `${base}/${enc(id)}`);
  await portalRequest(store, `${base}/${enc(id)}`, { method: "PUT", body: cleaned({
    name: edit.name === undefined ? requiredString(current.name, "name") : requireText(edit.name, "a name", 100),
    description: edit.description === undefined ? current.description ?? null : edit.description.trim() || null,
    avatar: current.avatar ?? null,
    isActive: typeof current.isActive === "boolean" ? current.isActive : true,
  }) });
}
export async function updateDevPortalGroup(store: Store, id: string, edit: Partial<PortalGroupInput>): Promise<PortalGroup[]> {
  await editGroup(store, "/groups", id, edit);
  return listDevPortalGroups(store);
}
export async function updateDevPortalSubGroup(store: Store, id: string, edit: Partial<PortalGroupInput>): Promise<PortalSubGroup[]> {
  await editGroup(store, "/subgroups", id, edit);
  return listDevPortalSubGroups(store);
}
export async function deleteDevPortalGroup(store: Store, id: string): Promise<PortalGroup[]> {
  await portalRequest(store, `/groups/${enc(id)}`, { method: "DELETE" });
  return listDevPortalGroups(store);
}
export async function deleteDevPortalSubGroup(store: Store, id: string): Promise<PortalSubGroup[]> {
  await portalRequest(store, `/subgroups/${enc(id)}`, { method: "DELETE" });
  return listDevPortalSubGroups(store);
}

// ── Tasks ───────────────────────────────────────────────────────────────────

export type PortalTaskComment = { id: string; author: string; email?: string; content: string; createdAt?: string; edited?: boolean };
export type PortalStatusChange = { from: string; to: string; by?: string; reason?: string; at?: string };
export type PortalTaskDetail = PortalTask & {
  description?: string; resolutionNotes?: string;
  comments: PortalTaskComment[]; history: PortalStatusChange[]; attachments: { id: string; fileName: string }[];
};
export type PortalTaskEdit = {
  title?: string; description?: string | null; priority?: string; type?: string;
  /** A user ID to assign, or null to unassign. */
  assignedTo?: string | null; dueDate?: string | null;
};

function list(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter((v): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v)) : [];
}
export async function getDevPortalTask(store: Store, id: string): Promise<PortalTaskDetail> {
  const i = await record(store, `/issues/${enc(id)}`);
  return { ...portalTask(i),
    ...(optionalString(i.description) ? { description: optionalString(i.description) } : {}),
    ...(optionalString(i.resolutionNotes) ? { resolutionNotes: optionalString(i.resolutionNotes) } : {}),
    comments: list(i.comments).map((c) => ({
      id: requiredString(c.id, "comment ID"), author: optionalString(c.userName) ?? "Unknown", content: requiredString(c.content, "comment text"),
      ...(optionalString(c.userEmail) ? { email: optionalString(c.userEmail) } : {}),
      ...(optionalString(c.createdAt) ? { createdAt: optionalString(c.createdAt) } : {}),
      ...(c.isEdited === true ? { edited: true } : {}),
    })),
    history: list(i.statusHistory).map((h) => ({
      from: optionalString(h.oldStatus) ?? "", to: requiredString(h.newStatus, "new status"),
      ...(optionalString(h.changedByName) ? { by: optionalString(h.changedByName) } : {}),
      ...(optionalString(h.reason) ? { reason: optionalString(h.reason) } : {}),
      ...(optionalString(h.changedAt) ? { at: optionalString(h.changedAt) } : {}),
    })),
    attachments: list(i.attachments).map((a) => ({ id: requiredString(a.id, "attachment ID"), fileName: optionalString(a.fileName) ?? "file" })),
  };
}
export async function updateDevPortalTask(store: Store, id: string, edit: PortalTaskEdit): Promise<PortalTaskDetail> {
  const current = await record(store, `/issues/${enc(id)}`);
  if (edit.assignedTo) {
    const projectId = requiredString(current.projectId, "task project ID");
    if (!(await listDevPortalMembers(store, { remoteId: projectId })).some((m) => m.userId === edit.assignedTo))
      throw new AppError("PORTAL_ASSIGNEE_NOT_MEMBER", "Assign the task to a current member of its Dev Portal project.");
  }
  await portalRequest(store, `/issues/${enc(id)}`, { method: "PUT", body: {
    title: edit.title === undefined ? requiredString(current.title, "task title") : requireText(edit.title, "a title", 255),
    description: edit.description === undefined ? current.description ?? null : edit.description?.trim() || null,
    priority: edit.priority?.trim() || requiredString(current.priority, "task priority"),
    type: edit.type?.trim() || requiredString(current.type, "task type"),
    assignedTo: edit.assignedTo === undefined ? current.assignedTo ?? null : edit.assignedTo || null,
    dueDate: edit.dueDate === undefined ? current.dueDate ?? null : edit.dueDate || null,
  } });
  return getDevPortalTask(store, id);
}
export async function setDevPortalTaskStatus(store: Store, id: string, status: string, reason?: string): Promise<PortalTaskDetail> {
  await portalRequest(store, `/issues/${enc(id)}/status`, { method: "PUT", body: cleaned({
    status: requireText(status, "a status", 50), reason: reason?.trim() || undefined,
  }) });
  return getDevPortalTask(store, id);
}
export async function addDevPortalTaskComment(store: Store, id: string, content: string): Promise<PortalTaskDetail> {
  await portalRequest(store, `/issues/${enc(id)}/comments`, { method: "POST", body: { content: requireText(content, "a comment", 10_000) } });
  return getDevPortalTask(store, id);
}
export async function deleteDevPortalTask(store: Store, id: string): Promise<null> {
  await portalRequest(store, `/issues/${enc(id)}`, { method: "DELETE" });
  return null;
}
