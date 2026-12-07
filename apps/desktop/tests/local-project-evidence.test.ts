import { afterEach, expect, test } from "bun:test";
import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readLocalEvidence } from "../src/runner/local-project-evidence";
import type { Project } from "../src/shared/contracts";

const roots: string[] = [];
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }); });
async function fixture() {
  const path = await mkdtemp(join(tmpdir(), "act-dock-evidence-"));
  roots.push(path);
  const project = { id: "local-1", name: "Local", path } as Project;
  return { path, project };
}

test("lists source paths and reads a selected text file", async () => {
  const { path, project } = await fixture();
  await mkdir(join(path, "src"));
  await writeFile(join(path, "src", "main.ts"), "export const purpose = 'billing';\n");
  await writeFile(join(path, ".env.local"), "SECRET=private");
  const tree = await readLocalEvidence(project, { kind: "tree" });
  expect(tree.output).toContain("src/main.ts");
  expect(tree.output).not.toContain(".env.local");
  expect((await readLocalEvidence(project, { kind: "file", path: "src/main.ts" })).output).toContain("billing");
});

test("rejects traversal, symlink escape and hidden secret files", async () => {
  const { path, project } = await fixture();
  await writeFile(join(path, ".env"), "SECRET=private");
  await symlink(tmpdir(), join(path, "outside"));
  await expect(readLocalEvidence(project, { kind: "file", path: "../secret" })).rejects.toThrow();
  await expect(readLocalEvidence(project, { kind: "file", path: "outside/secret" })).rejects.toThrow();
  await expect(readLocalEvidence(project, { kind: "file", path: ".env" })).rejects.toThrow();
});

test("reads bounded commits and a safe origin without fetching", async () => {
  const { path, project } = await fixture();
  execFileSync("git", ["init", "-q", path]);
  execFileSync("git", ["-C", path, "config", "user.name", "Tester"]);
  execFileSync("git", ["-C", path, "config", "user.email", "tester@example.com"]);
  await writeFile(join(path, "README.md"), "hello");
  execFileSync("git", ["-C", path, "add", "README.md"]);
  execFileSync("git", ["-C", path, "commit", "-qm", "Explain purpose"]);
  execFileSync("git", ["-C", path, "remote", "add", "origin", "https://example.com/team/repo.git"]);
  expect((await readLocalEvidence(project, { kind: "git_commits" })).output).toContain("Explain purpose");
  expect((await readLocalEvidence(project, { kind: "origin" })).output).toBe("https://example.com/team/repo.git");
});

test("ignored files and secret paths stay out of repository evidence", async () => {
  const { path, project } = await fixture();
  execFileSync("git", ["init", "-q", path]);
  await writeFile(join(path, ".gitignore"), "private.txt\n");
  await writeFile(join(path, "private.txt"), "do not share");
  execFileSync("git", ["-C", path, "add", "-f", "private.txt"]);
  await writeFile(join(path, "token.json"), "secret token");
  await writeFile(join(path, "safe.ts"), "export const okay = true");
  const tree = await readLocalEvidence(project, { kind: "tree" });
  expect(tree.output).toContain("safe.ts");
  expect(tree.output).not.toContain("private.txt");
  expect(tree.output).not.toContain("token.json");
  await expect(readLocalEvidence(project, { kind: "file", path: "private.txt" })).rejects.toThrow();
  await expect(readLocalEvidence(project, { kind: "file", path: "token.json" })).rejects.toThrow();
});

test("SSH origin becomes a browser URL without exposing credentials", async () => {
  const { path, project } = await fixture();
  execFileSync("git", ["init", "-q", path]);
  execFileSync("git", ["-C", path, "remote", "add", "origin", "git@gitlab.example.com:team/service.git"]);
  expect((await readLocalEvidence(project, { kind: "origin" })).output)
    .toBe("https://gitlab.example.com/team/service.git");
});

test("Git inspection does not execute a repository fsmonitor hook", async () => {
  const { path, project } = await fixture();
  execFileSync("git", ["init", "-q", path]);
  execFileSync("git", ["-C", path, "config", "core.fsmonitor", `touch ${join(path, "ran-hook")}`]);
  await readLocalEvidence(project, { kind: "git_status" });
  expect((await readLocalEvidence(project, { kind: "tree" })).output).not.toContain("ran-hook");
});

test("an in-project symlink cannot reveal hidden or ignored content", async () => {
  const { path, project } = await fixture();
  execFileSync("git", ["init", "-q", path]);
  await writeFile(join(path, ".env"), "SECRET=private");
  await symlink(".env", join(path, "public.txt"));
  execFileSync("git", ["-C", path, "add", "public.txt"]);
  await expect(readLocalEvidence(project, { kind: "file", path: "public.txt" })).rejects.toThrow();
});

test("a saved subfolder cannot inspect its parent Git repository", async () => {
  const { path } = await fixture();
  execFileSync("git", ["init", "-q", path]);
  execFileSync("git", ["-C", path, "config", "user.name", "Tester"]);
  execFileSync("git", ["-C", path, "config", "user.email", "tester@example.com"]);
  await writeFile(join(path, "README.md"), "Parent only");
  execFileSync("git", ["-C", path, "add", "README.md"]);
  execFileSync("git", ["-C", path, "commit", "-qm", "Parent commit"]);
  await mkdir(join(path, "sub"));
  const project = { id: "sub", name: "Sub", path: join(path, "sub") } as Project;
  await expect(readLocalEvidence(project, { kind: "git_commits" })).rejects.toThrow();
});

test("known credential stores and credential-looking file content are excluded", async () => {
  const { path, project } = await fixture();
  await mkdir(join(path, ".docker"));
  await writeFile(join(path, ".docker", "config.json"), "secret");
  await writeFile(join(path, ".netrc"), "machine host login user password pass");
  await writeFile(join(path, "config.ts"), "export const apiKey = 'secret-value';");
  const tree = await readLocalEvidence(project, { kind: "tree" });
  expect(tree.output).not.toContain(".netrc");
  expect(tree.output).not.toContain(".docker/config.json");
  await expect(readLocalEvidence(project, { kind: "file", path: "config.ts" })).rejects.toThrow();
});

test("Git status does not run a repository clean filter", async () => {
  const { path, project } = await fixture();
  execFileSync("git", ["init", "-q", path]);
  execFileSync("git", ["-C", path, "config", "user.name", "Tester"]);
  execFileSync("git", ["-C", path, "config", "user.email", "tester@example.com"]);
  await writeFile(join(path, ".gitattributes"), "sample.txt filter=evil\n");
  await writeFile(join(path, "sample.txt"), "one");
  execFileSync("git", ["-C", path, "add", ".gitattributes", "sample.txt"]);
  execFileSync("git", ["-C", path, "commit", "-qm", "Initial"]);
  execFileSync("git", ["-C", path, "config", "filter.evil.clean", `touch ${join(path, "ran-filter")}`]);
  await writeFile(join(path, "sample.txt"), "two");
  await readLocalEvidence(project, { kind: "git_status" });
  expect(existsSync(join(path, "ran-filter"))).toBe(false);
});

test("commit subjects containing credential assignments are withheld", async () => {
  const { path, project } = await fixture();
  execFileSync("git", ["init", "-q", path]);
  execFileSync("git", ["-C", path, "config", "user.name", "Tester"]);
  execFileSync("git", ["-C", path, "config", "user.email", "tester@example.com"]);
  await writeFile(join(path, "README.md"), "hello");
  execFileSync("git", ["-C", path, "add", "README.md"]);
  execFileSync("git", ["-C", path, "commit", "-qm", "password=private-value"]);
  expect((await readLocalEvidence(project, { kind: "git_commits" })).output).not.toContain("private-value");
});

test("a non-Git directory tree reports when its visit limit is reached", async () => {
  const { path, project } = await fixture();
  await Promise.all(Array.from({ length: 1210 }, (_, index) => mkdir(join(path, `folder-${index}`))));
  expect((await readLocalEvidence(project, { kind: "tree" })).truncated).toBe(true);
});
