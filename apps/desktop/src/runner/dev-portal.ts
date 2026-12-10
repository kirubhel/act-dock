import { AppError, type Project } from "../shared/contracts";
import { decryptToken, encryptToken, type Credential } from "./branch-pipelines";
import { addMember, listMembers } from "./team-members";
import { Store } from "./store";

type StoredConfig = { baseUrl: string } & Credential;
export type PortalConfig = { baseUrl?: string; tokenConfigured: boolean };
export type PortalProject = {
  id: string; name: string; description?: string; groupId?: string; subGroupId?: string; repositoryUrl?: string; isActive?: boolean;
  groupName?: string; subGroupName?: string;
};
export type PortalUser = { id: string; name: string; email?: string };
export type PortalRole = { id: string; name: string };
/** `memberId` is the portal's own membership record, which removing a member or changing a role is addressed by. */
export type PortalMember = { userId: string; name: string; email?: string; roleName?: string; memberId?: string };
export type PortalIssue = { id: string; key?: string; url?: string };
/** One task as the portal lists it. `status` is the portal's own word (ToDo, InProgress, Closed…), kept as it came. */
export type PortalTask = {
  id: string; key?: string; title: string; status: string; priority?: string; type?: string;
  projectId: string; projectName?: string; assigneeId?: string; assigneeName?: string; assigneeEmail?: string;
  dueDate?: string; createdAt?: string; updatedAt?: string; commentCount?: number;
};
/** Which Dev Portal project a member call is about: a linked local folder, or the portal project itself. */
export type MemberTarget = string | { remoteId: string };
const CONFIG_KEY = "dev-portal-config";

export function normalizePortalUrl(input: string): string {
  let url: URL;
  try { url = new URL(input.trim()); }
  catch { throw new AppError("PORTAL_URL_INVALID", "Enter a Dev Portal API URL ending in /api/v1."); }
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if ((url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) ||
    url.username || url.password || url.search || url.hash || url.pathname.replace(/\/$/, "") !== "/api/v1")
    throw new AppError("PORTAL_URL_INVALID", "Use an HTTPS API URL ending in /api/v1 (HTTP is allowed only for localhost).");
  return url.origin + "/api/v1";
}

function stored(store: Store): StoredConfig | null {
  const row = store.db.query("SELECT value FROM installation WHERE key=?").get(CONFIG_KEY) as { value: string } | null;
  if (!row) return null;
  try { return JSON.parse(row.value) as StoredConfig; } catch { return null; }
}
export function getDevPortalConfig(store: Store): PortalConfig {
  const c = stored(store);
  return c ? { baseUrl: c.baseUrl, tokenConfigured: !!c.encrypted } : { tokenConfigured: false };
}
export function putDevPortalConfig(store: Store, input: { baseUrl: string; token?: string }): PortalConfig {
  const baseUrl = normalizePortalUrl(input.baseUrl);
  const old = stored(store);
  if (old && old.baseUrl !== baseUrl && !input.token?.trim())
    throw new AppError("PORTAL_TOKEN_REQUIRED", "Enter a replacement token when changing the Dev Portal API URL.");
  const credential = input.token?.trim()
    ? { id: crypto.randomUUID(), updatedAt: new Date().toISOString(), ...encryptToken(store, input.token.trim()) }
    : old;
  if (!credential?.encrypted) throw new AppError("PORTAL_TOKEN_REQUIRED", "Paste a Dev Portal personal access token.");
  store.db.query("INSERT INTO installation (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
    .run(CONFIG_KEY, JSON.stringify({ ...credential, baseUrl }));
  return getDevPortalConfig(store);
}
export function deleteDevPortalConfig(store: Store): null {
  store.db.query("DELETE FROM installation WHERE key=?").run(CONFIG_KEY);
  return null;
}

/** For requests that cannot go through the JSON envelope, such as downloading a build file. */
export function portalAuth(store: Store): { baseUrl: string; token: string } {
  const c = stored(store), token = c && decryptToken(store, c);
  if (!c || !token) throw new AppError("PORTAL_NOT_CONFIGURED", "Connect Dev Portal in General settings first.");
  return { baseUrl: c.baseUrl, token };
}

export type PortalMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
export async function portalResponse(store: Store, path: string, init: { method?: PortalMethod; body?: unknown; maxBytes?: number } = {}): Promise<{ data: unknown; meta?: unknown }> {
  const { baseUrl, token } = portalAuth(store);
  let response: Response;
  try {
    response = await fetch(baseUrl + path, {
      method: init.method || "GET", redirect: "manual", signal: AbortSignal.timeout(20_000),
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json",
        ...(init.body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch { throw new AppError("PORTAL_UNREACHABLE", "Could not reach Dev Portal. Check its API URL and your connection."); }
  if (response.status >= 300 && response.status < 400)
    throw new AppError("PORTAL_REDIRECT", "Dev Portal redirected the request. Check the API URL.");
  if (response.status === 401) throw new AppError("PORTAL_UNAUTHORIZED", "Dev Portal rejected the access token.");
  if (response.status === 403) throw new AppError("PORTAL_FORBIDDEN", "The access token lacks permission for this Dev Portal action.");
  if (response.status === 409) throw new AppError("PORTAL_CONFLICT", "Dev Portal reports a conflict: the item may already exist. Refresh and try again.");
  if (response.status === 429) throw new AppError("PORTAL_RATE_LIMITED", "Dev Portal is rate limiting requests. Try again later.");
  if (!response.ok) {
    // The portal explains refusals as problem+json; "404" alone does not say what it could not find.
    const problem = await response.json().catch(() => null) as { detail?: unknown; title?: unknown; message?: unknown } | null;
    const reason = optionalString(problem?.detail) ?? optionalString(problem?.message) ?? optionalString(problem?.title);
    throw new AppError("PORTAL_REQUEST_FAILED", `Dev Portal returned HTTP ${response.status}${reason ? `: ${reason.slice(0, 300)}` : "."}`);
  }
  const reader = response.body?.getReader();
  const decoder = new TextDecoder();
  let raw = "", bytes = 0;
  if (reader) {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > (init.maxBytes ?? 1_048_576)) {
        await reader.cancel().catch(() => {});
        throw new AppError("PORTAL_RESPONSE_TOO_LARGE", "Dev Portal returned too much data.");
      }
      raw += decoder.decode(value, { stream: true });
    }
    raw += decoder.decode();
  }
  if (!raw) return { data: null };
  let parsed: unknown;
  try { parsed = JSON.parse(raw); }
  catch { throw new AppError("PORTAL_RESPONSE_INVALID", "Dev Portal returned invalid JSON."); }
  if (!parsed || typeof parsed !== "object") throw new AppError("PORTAL_RESPONSE_INVALID", "Dev Portal returned an invalid response.");
  const envelope = parsed as Record<string, unknown>;
  if (envelope.status === "ERROR" || envelope.success === false)
    throw new AppError("PORTAL_REQUEST_FAILED", "Dev Portal reported an error.");
  return { data: Object.hasOwn(envelope, "data") ? envelope.data : parsed, meta: envelope.meta };
}
export const portalRequest = async (store: Store, path: string, init: { method?: PortalMethod; body?: unknown } = {}) =>
  (await portalResponse(store, path, init)).data;
export function records(value: unknown): Record<string, unknown>[] {
  const list = Array.isArray(value) ? value
    : value && typeof value === "object" && Array.isArray((value as { items?: unknown }).items)
      ? (value as { items: unknown[] }).items : null;
  if (!list || !list.every((v) => v && typeof v === "object" && !Array.isArray(v)))
    throw new AppError("PORTAL_RESPONSE_INVALID", "Dev Portal returned an unexpected list format.");
  return list as Record<string, unknown>[];
}
export function requiredString(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim())
    throw new AppError("PORTAL_RESPONSE_INVALID", `Dev Portal returned a record without ${label}.`);
  return value;
}
export const optionalString = (value: unknown) => typeof value === "string" && value ? value : undefined;
export const hasNext = (meta: unknown) => !!meta && typeof meta === "object" && (meta as { hasNextPage?: unknown }).hasNextPage === true;

export const portalProject = (p: Record<string, unknown>): PortalProject => ({
  id: requiredString(p.id, "project ID"), name: requiredString(p.name, "project name"),
  ...(optionalString(p.description) ? { description: optionalString(p.description) } : {}),
  ...(optionalString(p.groupId) ? { groupId: optionalString(p.groupId) } : {}),
  ...(optionalString(p.subGroupId) ? { subGroupId: optionalString(p.subGroupId) } : {}),
  ...(optionalString(p.repositoryUrl) ? { repositoryUrl: optionalString(p.repositoryUrl) } : {}),
  ...(optionalString(p.groupName) ? { groupName: optionalString(p.groupName) } : {}),
  ...(optionalString(p.subGroupName) ? { subGroupName: optionalString(p.subGroupName) } : {}),
  ...(typeof p.isActive === "boolean" ? { isActive: p.isActive } : {}),
});
export async function listDevPortalProjects(store: Store): Promise<PortalProject[]> {
  const projects: PortalProject[] = [];
  for (let page = 1; page <= 100; page++) {
    const response = await portalResponse(store, page === 1 ? "/projects" : `/projects?page=${page}&pageSize=20`);
    projects.push(...records(response.data).map(portalProject));
    if (!hasNext(response.meta)) break;
  }
  return projects;
}
export async function checkDevPortalConnection(store: Store) {
  return { connected: true as const, projectCount: (await listDevPortalProjects(store)).length };
}
export type NewPortalProject = { description?: string; groupId?: string; subGroupId?: string; repositoryUrl?: string; visibility?: "Private" | "Public" };
export async function createDevPortalProject(store: Store, name: string, extra: NewPortalProject = {}): Promise<PortalProject> {
  const cleanName = name.trim();
  if (!cleanName || cleanName.length > 63)
    throw new AppError("PORTAL_PROJECT_NAME_INVALID", "Enter a project name of 1 to 63 characters.");
  const data = await portalRequest(store, "/projects", { method: "POST", body: {
    name: cleanName,
    ...Object.fromEntries(Object.entries(extra).filter(([, v]) => v !== undefined && v !== "")),
  } });
  const id = typeof data === "string" ? data : data && typeof data === "object" ? (data as { id?: unknown }).id : undefined;
  return { id: requiredString(id, "project ID"), name: cleanName,
    ...(extra.description ? { description: extra.description } : {}),
    ...(extra.groupId ? { groupId: extra.groupId } : {}),
    ...(extra.subGroupId ? { subGroupId: extra.subGroupId } : {}),
    ...(extra.repositoryUrl ? { repositoryUrl: extra.repositoryUrl } : {}) };
}
export async function linkDevPortalProject(store: Store, projectId: string, remoteId: string): Promise<Project> {
  store.project(projectId);
  const baseUrl = stored(store)?.baseUrl;
  if (!(await listDevPortalProjects(store)).some((p) => p.id === remoteId))
    throw new AppError("PORTAL_PROJECT_MISSING", "The selected Dev Portal project is not available to this token.");
  if (!baseUrl || stored(store)?.baseUrl !== baseUrl)
    throw new AppError("PORTAL_CONNECTION_CHANGED", "The Dev Portal connection changed. Choose the project again.");
  return store.putProject({ ...store.project(projectId), devPortalProjectId: remoteId, devPortalBaseUrl: baseUrl });
}
export function unlinkDevPortalProject(store: Store, projectId: string): Project {
  const { devPortalProjectId: _linked, devPortalBaseUrl: _baseUrl, ...project } = store.project(projectId);
  return store.putProject(project);
}
function linkedProject(store: Store, projectId: string): Project & { devPortalProjectId: string } {
  const project = store.project(projectId);
  if (!project.devPortalProjectId) throw new AppError("PORTAL_PROJECT_UNLINKED", "Link this local project to a Dev Portal project first.");
  if (project.devPortalBaseUrl !== stored(store)?.baseUrl)
    throw new AppError("PORTAL_PROJECT_RELINK_REQUIRED", "The Dev Portal connection changed. Please relink this local project.");
  return project as Project & { devPortalProjectId: string };
}
function assertLinkUnchanged(store: Store, project: Project & { devPortalProjectId: string }) {
  const current = linkedProject(store, project.id);
  if (current.devPortalProjectId !== project.devPortalProjectId || current.devPortalBaseUrl !== project.devPortalBaseUrl)
    throw new AppError("PORTAL_PROJECT_RELINK_REQUIRED", "The project link changed. Please try again.");
}
export async function listDevPortalUsers(store: Store): Promise<PortalUser[]> {
  const users: PortalUser[] = [];
  for (let page = 1; page <= 100; page++) {
    const response = await portalResponse(store, `/users?page=${page}&pageSize=20`);
    const batch = records(response.data).map((u) => ({
      id: requiredString(u.id, "user ID"), name: requiredString(u.name ?? u.displayName, "user name"),
      ...(optionalString(u.email) ? { email: optionalString(u.email) } : {}),
    }));
    users.push(...batch);
    if (response.meta && typeof response.meta === "object" && Object.hasOwn(response.meta, "hasNextPage")) {
      if (!hasNext(response.meta)) break;
    } else if (batch.length < 20) break;
  }
  return users;
}
export async function listDevPortalRoles(store: Store): Promise<PortalRole[]> {
  const roles: PortalRole[] = [];
  for (let page = 1; page <= 100; page++) {
    let response: Awaited<ReturnType<typeof portalResponse>>;
    try { response = await portalResponse(store, page === 1 ? "/roles" : `/roles?page=${page}&pageSize=20`); }
    catch (error) {
      if (error instanceof AppError && error.message.startsWith("Dev Portal returned HTTP 404"))
        throw new AppError("PORTAL_ROLES_UNAVAILABLE", "The Dev Portal roles endpoint is unavailable. Member assignment requires a supported roles API.");
      throw error;
    }
    roles.push(...records(response.data).filter((r) => r.isActive !== false).map((r) => ({
      id: requiredString(r.id, "role ID"), name: requiredString(r.name, "role name"),
    })));
    if (!hasNext(response.meta)) break;
  }
  return roles;
}
/** Resolves a member call to a portal project ID. A local folder must still be linked to the connection in use; a portal ID is used as given. */
export function resolveTarget(store: Store, target: MemberTarget): { remoteId: string; local?: Project & { devPortalProjectId: string }; verify: () => void } {
  if (typeof target !== "string") {
    if (!stored(store)) throw new AppError("PORTAL_NOT_CONFIGURED", "Connect Dev Portal in General settings first.");
    return { remoteId: target.remoteId, verify: () => {} };
  }
  const local = linkedProject(store, target);
  return { remoteId: local.devPortalProjectId, local, verify: () => assertLinkUnchanged(store, local) };
}
export async function listDevPortalMembers(store: Store, target: MemberTarget): Promise<PortalMember[]> {
  const { remoteId } = resolveTarget(store, target);
  const path = `/projects/${encodeURIComponent(remoteId)}/members`;
  const members: PortalMember[] = [];
  for (let page = 1; page <= 100; page++) {
    const response = await portalResponse(store, page === 1 ? path : `${path}?page=${page}&pageSize=20`);
    members.push(...records(response.data).map((m) => ({
      userId: requiredString(m.userId, "member user ID"),
      name: requiredString(m.userName ?? m.name, "member name"),
      ...(optionalString(m.userEmail ?? m.email) ? { email: optionalString(m.userEmail ?? m.email) } : {}),
      ...(optionalString(m.roleName) ? { roleName: optionalString(m.roleName) } : {}),
      ...(optionalString(m.id) ? { memberId: optionalString(m.id) } : {}),
    })));
    if (!hasNext(response.meta)) break;
  }
  return members;
}
export async function addDevPortalMember(store: Store, target: MemberTarget, userId: string, roleId: string): Promise<PortalMember[]> {
  const { remoteId, local, verify } = resolveTarget(store, target);
  const [users, roles] = await Promise.all([listDevPortalUsers(store), listDevPortalRoles(store)]);
  const user = users.find((u) => u.id === userId);
  if (!user) throw new AppError("PORTAL_USER_MISSING", "Select a Dev Portal user from the list.");
  const role = roles.find((r) => r.id === roleId);
  if (!role) throw new AppError("PORTAL_ROLE_MISSING", "Select a Dev Portal role from the list.");
  const before = await listDevPortalMembers(store, target);
  if (before.some((m) => m.userId === userId)) throw new AppError("PORTAL_CONFLICT", "This user is already a project member.");
  verify();
  await portalRequest(store, `/projects/${encodeURIComponent(remoteId)}/members`, {
    // The portal looks the role up by name when adding a member (but by ID when inviting).
    method: "POST", body: { userId, role: role.name },
  });
  // The local report identity is only kept for a linked folder; a portal-only project has no local team.
  if (local && user.email && !listMembers(store, { projectId: local.id }).members.some((m) => m.email === user.email))
    addMember(store, { projectId: local.id }, user.name, user.email);
  return listDevPortalMembers(store, target).catch(() => [...before, {
    userId: user.id, name: user.name, ...(user.email ? { email: user.email } : {}), roleName: role.name,
  }]);
}
export const portalTask = (i: Record<string, unknown>): PortalTask => ({
    id: requiredString(i.id, "task ID"),
    title: requiredString(i.title, "task title"),
    status: requiredString(i.status, "task status"),
    projectId: requiredString(i.projectId, "task project ID"),
    ...(optionalString(i.issueKey ?? i.key) ? { key: optionalString(i.issueKey ?? i.key) } : {}),
    ...(optionalString(i.priority) ? { priority: optionalString(i.priority) } : {}),
    ...(optionalString(i.type) ? { type: optionalString(i.type) } : {}),
    ...(optionalString(i.projectName) ? { projectName: optionalString(i.projectName) } : {}),
    ...(optionalString(i.assignedTo) ? { assigneeId: optionalString(i.assignedTo) } : {}),
    ...(optionalString(i.assignedToName) ? { assigneeName: optionalString(i.assignedToName) } : {}),
    ...(optionalString(i.assignedToEmail) ? { assigneeEmail: optionalString(i.assignedToEmail) } : {}),
    ...(optionalString(i.dueDate) ? { dueDate: optionalString(i.dueDate) } : {}),
    ...(optionalString(i.createdAt) ? { createdAt: optionalString(i.createdAt) } : {}),
    ...(optionalString(i.updatedAt) ? { updatedAt: optionalString(i.updatedAt) } : {}),
    ...(typeof i.commentCount === "number" ? { commentCount: i.commentCount } : {}),
});
/**
 * Tasks across every project this token can see, or one portal project. The portal returns them unpaged, so a
 * generous size cap is allowed. Statuses are not interpreted here: the portal's own words reach the caller.
 */
export async function listDevPortalTasks(store: Store, remoteId?: string): Promise<PortalTask[]> {
  const query = remoteId ? `?projectId=${encodeURIComponent(remoteId)}` : "";
  const response = await portalResponse(store, `/issues${query}`, { maxBytes: 16 * 1024 * 1024 });
  return records(response.data).map(portalTask);
}
/** Creates a portal project named after a local folder and links the folder to it, so the two stay together. */
export async function publishDevPortalProject(store: Store, projectId: string): Promise<Project> {
  const local = store.project(projectId);
  if (local.devPortalProjectId && local.devPortalBaseUrl === stored(store)?.baseUrl)
    throw new AppError("PORTAL_ALREADY_LINKED", `${local.name} is already linked to a Dev Portal project.`);
  const name = local.name.trim().slice(0, 63);
  const existing = (await listDevPortalProjects(store)).find((p) => p.name.trim().toLowerCase() === name.toLowerCase());
  if (existing)
    throw new AppError("PORTAL_PROJECT_EXISTS", `Dev Portal already has a project named "${existing.name}". Link this folder to it instead of creating another.`);
  const created = await createDevPortalProject(store, name);
  return linkDevPortalProject(store, projectId, created.id);
}
export async function createDevPortalIssue(store: Store, target: MemberTarget, input: {
  title: string; description?: string; priority: string; type: string; assignedTo?: string;
}): Promise<PortalIssue> {
  const { remoteId, verify } = resolveTarget(store, target);
  if (input.assignedTo && !(await listDevPortalMembers(store, target)).some((m) => m.userId === input.assignedTo))
    throw new AppError("PORTAL_ASSIGNEE_NOT_MEMBER", "Assign the task to a current member of the linked Dev Portal project.");
  verify();
  const data = await portalRequest(store, "/issues", { method: "POST", body: {
    projectId: remoteId, title: input.title,
    ...(input.description ? { description: input.description } : {}),
    priority: input.priority, type: input.type,
    ...(input.assignedTo ? { assignedTo: input.assignedTo } : {}),
  } });
  const result = typeof data === "string" ? { id: data } : data as Record<string, unknown>;
  if (!result || typeof result !== "object") throw new AppError("PORTAL_RESPONSE_INVALID", "Dev Portal did not return an issue ID.");
  const candidate = optionalString(result.url);
  let url: string | undefined;
  try { if (candidate && new URL(candidate).protocol === "https:" && new URL(candidate).origin === new URL(stored(store)!.baseUrl).origin) url = candidate; } catch {}
  return { id: requiredString(result.id, "issue ID"),
    ...(optionalString(result.key) ? { key: optionalString(result.key) } : {}),
    ...(url ? { url } : {}),
  };
}
