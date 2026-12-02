import { createHash } from "node:crypto";
import { AppError, type Member, type MemberList } from "../shared/contracts";
import { Store } from "./store";

export type Person = { name: string; email: string; accountId?: string; jiraName?: string; login?: string };
export type Scope = { projectId?: string; category?: string };
export const kv = (store: Store, key: string) =>
  (store.db.query("SELECT value FROM installation WHERE key=?").get(key) as { value: string } | null)?.value;
export const putKv = (store: Store, key: string, value: string) =>
  store.db.query("INSERT INTO installation (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
    .run(key, value);
export function memberKey({ projectId, category }: Scope) {
  return projectId ? `members:project:${projectId}`
    : `members:category:${createHash("sha256").update(category!.trim()).digest("hex")}`;
}
export function readPeople(store: Store, scope: Scope): Person[] {
  try {
    const parsed = JSON.parse(kv(store, memberKey(scope)) || "[]");
    return Array.isArray(parsed)
      ? parsed.filter((p) => p && typeof p.name === "string" && typeof p.email === "string") : [];
  } catch { return []; }
}
export function listMembers(store: Store, scope: Scope): MemberList {
  const own = (s: Scope, tag: Member["scope"]): Member[] =>
    readPeople(store, s).map((p) => ({ ...p, scope: tag }));
  if (!scope.projectId) return { members: own(scope, "category"), category: scope.category };
  const project = store.project(scope.projectId);
  const members = own({ projectId: project.id }, "project");
  if (project.category) {
    const seen = new Set(members.map((m) => m.email));
    members.push(...own({ category: project.category }, "category").filter((m) => !seen.has(m.email)));
  }
  return { members, ...(project.category ? { category: project.category } : {}) };
}
export function normalizeLogin(input: string): string | undefined {
  const login = input.trim().replace(/^@/, "");
  if (!login) return undefined;
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(login))
    throw new AppError("MEMBER_LOGIN_INVALID", "Use the GitHub or GitLab username only, without spaces or an email address.");
  return login;
}
export function addMember(store: Store, scope: Scope, name: string, email: string, login?: string): MemberList {
  if (scope.projectId) store.project(scope.projectId);
  const people = readPeople(store, scope);
  const previous = people.find((p) => p.email === email);
  const { login: previousLogin, ...rest } = previous ?? {};
  const nextLogin = login === undefined ? previousLogin : normalizeLogin(login);
  const next = [...people.filter((p) => p.email !== email), { ...rest, name, email, ...(nextLogin ? { login: nextLogin } : {}) }]
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  putKv(store, memberKey(scope), JSON.stringify(next));
  return listMembers(store, scope);
}
export function removeMember(store: Store, scope: Scope, email: string): MemberList {
  if (scope.projectId) store.project(scope.projectId);
  putKv(store, memberKey(scope), JSON.stringify(readPeople(store, scope).filter((p) => p.email !== email)));
  return listMembers(store, scope);
}
