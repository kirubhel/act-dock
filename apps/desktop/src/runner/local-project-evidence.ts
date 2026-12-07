import { execFile } from "node:child_process";
import { lstat, opendir, readFile, realpath, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { AppError, type Project } from "../shared/contracts";

const exec = promisify(execFile);
const MAX_PATHS = 300;
const MAX_FILE_BYTES = 24_000;
const MAX_OUTPUT = 28_000;
const BLOCKED = /(^|\/)(?:\.git|\.ssh|\.aws|\.kube|\.netrc|\.git-credentials|node_modules|vendor|dist|build|\.next|\.cache|\.env(?:\..*)?|\.npmrc|\.pypirc|id_(?:rsa|ed25519)|[^/]*\.(?:pem|key|p12|pfx)|(?:credentials?|secrets?|tokens?)(?:\..*)?)(?:\/|$)/i;
const CREDENTIAL_CONTENT = /\b(?:api[_-]?key|access[_-]?token|client[_-]?secret|password|private[_-]?key)\b\s*[:=]\s*["'`]?[^\s"'`]{4,}/i;
const BINARY = /\.(?:png|jpe?g|gif|webp|ico|pdf|zip|gz|sqlite|db|wasm|exe|dmg|mp4|mov)$/i;
const NULL_DEVICE = process.platform === "win32" ? "NUL" : "/dev/null";
const GIT_ENV = { ...process.env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never", LC_ALL: "C",
  GIT_OPTIONAL_LOCKS: "0", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: NULL_DEVICE };

export type EvidenceRequest =
  | { kind: "tree" }
  | { kind: "file"; path: string }
  | { kind: "git_status" }
  | { kind: "git_commits" }
  | { kind: "origin" };
export type EvidenceResult = { projectId: string; request: EvidenceRequest; output: string; truncated: boolean };

async function run(cwd: string, bin: string, args: string[]): Promise<string> {
  try {
    const safeArgs = bin === "git" ? ["-c", "core.fsmonitor=false", "-c", `core.hooksPath=${NULL_DEVICE}`,
      "-c", "protocol.ext.allow=never", "-c", "core.quotepath=off", ...args] : args;
    const result = await exec(bin, safeArgs, { cwd, timeout: 6000, maxBuffer: 2_000_000, env: GIT_ENV });
    return result.stdout;
  } catch (error) {
    const code = (error as { code?: number }).code;
    if (code === 1) return "";
    throw new AppError("LOCAL_READ_FAILED", `Could not read ${bin === "git" ? "Git data" : "project files"}.`);
  }
}

function safePath(path: string): boolean {
  return !!path && !isAbsolute(path) && !path.split(/[\\/]/).includes("..") &&
    !/^\.docker\/config\.json$/i.test(path) &&
    !BLOCKED.test(path.replaceAll("\\", "/")) && !BINARY.test(path) &&
    !CREDENTIAL_CONTENT.test(path) && !/[\0\n\r]/.test(path);
}

async function visiblePaths(root: string): Promise<{ paths: string[]; truncated: boolean }> {
  try {
    const output = await run(root, "git", ["ls-files", "--cached", "--others", "--exclude-standard"]);
    const candidates = output.split("\n").filter(safePath).sort().slice(0, MAX_PATHS + 1);
    if (!candidates.length) return { paths: [], truncated: false };
    const ignored = await run(root, "git", ["check-ignore", "--no-index", "--", ...candidates]);
    const hidden = new Set(ignored.split("\n"));
    const visible = candidates.filter((path) => !hidden.has(path));
    return { paths: visible.slice(0, MAX_PATHS), truncated: candidates.length > MAX_PATHS };
  } catch {
    if ((await run(root, "git", ["rev-parse", "--is-inside-work-tree"]).catch(() => "")).trim() === "true")
      throw new AppError("LOCAL_READ_FAILED", "This repository has too many files to inspect safely.");
    if (existsSync(join(root, ".gitignore")))
      throw new AppError("LOCAL_READ_FAILED", "Ignore rules cannot be checked for this folder.");
    const paths: string[] = [];
    let visited = 0, truncated = false;
    async function walk(dir: string, prefix: string, depth: number): Promise<void> {
      if (depth > 6 || visited > 1200 || paths.length > MAX_PATHS) { truncated = true; return; }
      for await (const entry of await opendir(dir)) {
        if (++visited > 1200) { truncated = true; break; }
        const path = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (!safePath(path) || entry.isSymbolicLink()) continue;
        if (entry.isDirectory()) await walk(join(dir, entry.name), path, depth + 1);
        else if (entry.isFile()) paths.push(path);
        if (paths.length > MAX_PATHS) { truncated = true; break; }
      }
    }
    await walk(root, "", 0);
    return { paths: paths.sort().slice(0, MAX_PATHS), truncated };
  }
}

async function ensureGitRoot(root: string): Promise<void> {
  const gitRoot = (await run(root, "git", ["rev-parse", "--show-toplevel"])).trim();
  if (gitRoot !== root) throw new AppError("LOCAL_GIT_SCOPE", "Git data belongs to a folder outside this saved project.");
}

async function ensureNoSymlink(root: string, path: string): Promise<void> {
  let current = root;
  for (const part of path.split(/[\\/]/)) {
    current = join(current, part);
    if ((await lstat(current)).isSymbolicLink())
      throw new AppError("LOCAL_PATH_INVALID", "Symlink files are not available to Ask.");
  }
}

function bounded(projectId: string, request: EvidenceRequest, output: string, truncated = false): EvidenceResult {
  return { projectId, request, output: output.slice(0, MAX_OUTPUT), truncated: truncated || output.length > MAX_OUTPUT };
}

function browserOrigin(origin: string): string {
  const ssh = /^(?:ssh:\/\/)?git@([a-z0-9.-]+)[:/]([a-z0-9._~/-]+)$/i.exec(origin);
  const candidate = ssh ? `https://${ssh[1]}/${ssh[2]}` : origin;
  try {
    const url = new URL(candidate);
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
      !/^[a-z0-9.-]+$/i.test(url.hostname) || url.pathname.split("/").includes("..")) return "";
    return url.toString();
  } catch { return ""; }
}

/** Reads only bounded evidence from a saved project; the model never supplies a root path or command. */
export async function readLocalEvidence(project: Project, request: EvidenceRequest): Promise<EvidenceResult> {
  let root: string;
  try { root = await realpath(project.path); }
  catch { throw new AppError("LOCAL_PROJECT_MISSING", `${project.name} is not available on this machine.`); }
  if (!(await stat(root)).isDirectory()) throw new AppError("LOCAL_PROJECT_MISSING", `${project.name} is not a folder.`);

  if (request.kind === "tree") {
    const { paths, truncated } = await visiblePaths(root);
    return bounded(project.id, request, paths.join("\n"), truncated);
  }
  if (request.kind === "file") {
    if (!safePath(request.path)) throw new AppError("LOCAL_PATH_INVALID", "Choose a visible project file.");
    const { paths } = await visiblePaths(root);
    if (!paths.includes(request.path)) throw new AppError("LOCAL_PATH_INVALID", "Choose a visible project file.");
    await ensureNoSymlink(root, request.path);
    const full = await realpath(resolve(root, request.path));
    if (!full.startsWith(root + sep) || relative(root, full).startsWith(".."))
      throw new AppError("LOCAL_PATH_INVALID", "The file is outside this project.");
    const info = await stat(full);
    if (!info.isFile() || info.size > MAX_FILE_BYTES)
      throw new AppError("LOCAL_FILE_TOO_LARGE", "This file is too large to inspect.");
    const content = await readFile(full, "utf8");
    if (content.includes("\ufffd") || content.includes("\0"))
      throw new AppError("LOCAL_FILE_BINARY", "This file is not plain text.");
    if (CREDENTIAL_CONTENT.test(content))
      throw new AppError("LOCAL_FILE_SENSITIVE", "This file appears to contain credentials.");
    return bounded(project.id, request, content);
  }
  await ensureGitRoot(root);
  if (request.kind === "git_status") {
    const configured = await run(root, "git", ["config", "--local", "--name-only", "--get-regexp", "^filter\\..*\\.(clean|process|smudge)$"]);
    const keys = configured.split("\n").filter(Boolean);
    if (keys.some((key) => !/^filter\.[a-z0-9._-]+\.(?:clean|process|smudge)$/i.test(key)))
      throw new AppError("LOCAL_READ_FAILED", "This repository has unsupported Git filters.");
    const overrides = keys.flatMap((key) => ["-c", `${key}=`]);
    const output = await run(root, "git", [...overrides, "status", "--short", "--no-renames", "--untracked-files=normal"]);
    return bounded(project.id, request, output.split("\n").filter((line) => safePath(line.slice(3))).join("\n"));
  }
  if (request.kind === "git_commits") {
    const output = await run(root, "git", ["log", "-20", "--format=%h %aI %s", "--no-show-signature"]);
    return bounded(project.id, request, output.split("\n")
      .map((line) => CREDENTIAL_CONTENT.test(line) ? line.replace(/^([^ ]+ [^ ]+).*/, "$1 [sensitive subject omitted]") : line)
      .join("\n"));
  }
  const origin = (await run(root, "git", ["remote", "get-url", "origin"])).trim();
  return bounded(project.id, request, browserOrigin(origin));
}
