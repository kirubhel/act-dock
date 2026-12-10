import { createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { extname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { AppError } from "../shared/contracts";
import {
  hasNext, listDevPortalProjects, optionalString, portalAuth, portalRequest, portalResponse, records, requiredString,
} from "./dev-portal";
import type { Store } from "./store";

export type PortalBuild = {
  id: string; appId: string; appName: string; groupName?: string; version: string; platform: string;
  notes?: string; fileName?: string; fileSize?: number; uploadedBy?: string; releasedAt?: string; external: boolean;
};

/** Builds point at nodes this token may not be able to read as projects, so the file name is the fallback app name. */
export function appNameFromFile(fileName: string): string {
  const stem = fileName.slice(0, fileName.length - extname(fileName).length);
  return stem.replace(/[-_ .]+(v(er(sion)?)?[-_ .]?)?\d.*$/i, "").replace(/[-_]+/g, " ").trim() || stem;
}
const plainText = (html: string) => html.replace(/<\/(p|li|h\d)>|<br\s*\/?>/gi, "\n").replace(/<[^>]*>/g, "")
  .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/\n{2,}/g, "\n").trim();

export async function listDevPortalBuilds(store: Store): Promise<PortalBuild[]> {
  const rows: Record<string, unknown>[] = [];
  for (let page = 1; page <= 100; page++) {
    const response = await portalResponse(store, `/builds?page=${page}&pageSize=20`, { maxBytes: 4 * 1_048_576 });
    rows.push(...records(response.data));
    if (!hasNext(response.meta)) break;
  }
  const projects = new Map((await listDevPortalProjects(store)).map((p) => [p.id, p]));
  const builds = rows.map((b) => {
    const appId = requiredString(b.nodeId, "build node ID");
    const fileName = optionalString(b.fileName), project = projects.get(appId);
    const notes = optionalString(b.notes), releasedAt = optionalString(b.releaseDate ?? b.createdAt);
    return {
      id: requiredString(b.id, "build ID"), appId,
      appName: project?.name ?? (fileName ? appNameFromFile(fileName) : "Unnamed app"),
      ...(project?.groupName ? { groupName: project.groupName } : {}),
      version: optionalString(b.version) ?? "unversioned", platform: optionalString(b.platform) ?? "other",
      ...(notes ? { notes: plainText(notes).slice(0, 4000) } : {}),
      ...(fileName ? { fileName } : {}),
      ...(typeof b.fileSize === "number" && b.fileSize > 0 ? { fileSize: b.fileSize } : {}),
      ...(optionalString(b.uploadedByName) ? { uploadedBy: optionalString(b.uploadedByName) } : {}),
      ...(releasedAt ? { releasedAt } : {}),
      external: !optionalString(b.fileKey),
    };
  });
  return builds.sort((a, b) => (b.releasedAt ?? "").localeCompare(a.releasedAt ?? ""));
}

async function freePath(folder: string, name: string) {
  const ext = extname(name), stem = name.slice(0, name.length - ext.length);
  for (let n = 0; ; n++) {
    const path = join(folder, n ? `${stem} (${n})${ext}` : name);
    if (!(await stat(path).catch(() => null))) return path;
  }
}

/** Saves an uploaded build to the Downloads folder; a build registered as a link is returned for the browser to open. */
export async function downloadDevPortalBuild(store: Store, id: string, folder = join(homedir(), "Downloads")): Promise<{ path?: string; url?: string }> {
  const build = await portalRequest(store, `/builds/${encodeURIComponent(id)}`) as Record<string, unknown> | null;
  if (!build) throw new AppError("PORTAL_RESPONSE_INVALID", "Dev Portal did not return that build.");
  const key = optionalString(build.fileKey);
  if (!key) {
    const url = optionalString(build.artifactUrl);
    if (!url?.startsWith("https://")) throw new AppError("PORTAL_BUILD_UNAVAILABLE", "This build has no file or HTTPS link to download.");
    return { url };
  }
  const segments = key.split("/").filter(Boolean);
  if (segments.some((s) => s === "." || s === "..")) throw new AppError("PORTAL_RESPONSE_INVALID", "Dev Portal returned an unsafe file key.");
  const name = (optionalString(build.fileName) ?? segments.at(-1) ?? "build").split(/[/\\]/).at(-1)!.replace(/^\.+/, "") || "build";
  const { baseUrl, token } = portalAuth(store);
  const response = await fetch(`${baseUrl}/storage/file/${segments.map(encodeURIComponent).join("/")}`, {
    headers: { Authorization: `Bearer ${token}` }, redirect: "manual", signal: AbortSignal.timeout(290_000),
  }).catch(() => null);
  if (!response?.ok || !response.body)
    throw new AppError("PORTAL_REQUEST_FAILED", `Dev Portal did not send the file${response ? ` (HTTP ${response.status})` : ""}.`);
  await mkdir(folder, { recursive: true });
  const partial = join(folder, `.${crypto.randomUUID()}.part`);
  try {
    await pipeline(Readable.fromWeb(response.body as never), createWriteStream(partial, { flags: "wx" }));
    const path = await freePath(folder, name);
    await rename(partial, path);
    return { path };
  } catch {
    throw new AppError("PORTAL_DOWNLOAD_FAILED", "The download was interrupted. Try again.");
  } finally { await rm(partial, { force: true }); }
}
