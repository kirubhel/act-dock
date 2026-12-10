import { afterEach, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deleteBranches, fetchBranchPipelines, parseRemote } from "../src/runner/branch-pipelines";
import { isCleanupCandidate, isPermanentBranch } from "../src/shared/branches";
import type { Project } from "../src/shared/contracts";
import type { Store } from "../src/runner/store";

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

test("only feature and bug fix branches are suggested, and permanent branches are never deletable", () => {
  for (const name of ["feature/a", "feat/a", "bugfix/a", "fix/a"]) expect(isCleanupCandidate({ branch: name })).toBe(true);
  for (const name of ["main", "dev-v0.2.0", "release/1.0", "chore/a", "hotfix-feature/a"]) expect(isCleanupCandidate({ branch: name })).toBe(false);
  expect(isCleanupCandidate({ branch: "feature/a", locked: true })).toBe(false);
  for (const name of ["main", "master", "develop", "dev", "dev-v0.2.0", "release/1.0", "staging", "production"]) expect(isPermanentBranch(name)).toBe(true);
  expect(isPermanentBranch("feature/dev")).toBe(false);
});

test("the branch list marks default and protected branches as locked", async () => {
  globalThis.fetch = (async (url: string | URL | Request) => Response.json(String(url).includes("/repository/branches?")
    ? [{ name: "trunk", default: true }, { name: "keep", protected: true }, { name: "feature/a", merged: true }]
    : [])) as typeof fetch;
  const { branches } = await fetchBranchPipelines(parseRemote("git@gitlab.com:group/repo.git"), "t");
  expect(branches.map((b) => [b.branch, !!b.locked, !!b.merged])).toEqual([["trunk", true, false], ["keep", true, false], ["feature/a", false, true]]);
});

test("selected branches are deleted from origin together, and each failure is reported", async () => {
  const root = await mkdtemp(join(tmpdir(), "act-dock-cleanup-"));
  const origin = join(root, "origin.git"), work = join(root, "work");
  const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, stdio: "pipe" }).toString();
  try {
    git(root, "init", "--bare", "-b", "main", origin);
    git(root, "clone", origin, work);
    git(work, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "--allow-empty", "-m", "one");
    git(work, "push", "origin", "HEAD:main", "HEAD:feature/a", "HEAD:bugfix/b", "HEAD:feature/keep", "HEAD:feature/guarded");
    // The server refuses one branch, as it does for protected ones.
    await writeFile(join(origin, "hooks/update"), '#!/bin/sh\n[ "$1" != refs/heads/feature/guarded ]\n', { mode: 0o755 });
    const project = { id: "p", path: work } as Project;
    // No credential is stored, so the API fallback for the unknown branch fails.
    const store = { db: { query: () => ({ get: () => null, all: () => [] }) } } as unknown as Store;
    const result = await deleteBranches(store, project, ["feature/a", "bugfix/b", "feature/guarded", "main"]);
    expect(result.deleted.sort()).toEqual(["bugfix/b", "feature/a"]);
    expect(result.failed.map((f) => f.branch).sort()).toEqual(["feature/guarded", "main"]);
    expect(git(origin, "for-each-ref", "--format=%(refname:short)", "refs/heads").trim().split("\n").sort())
      .toEqual(["feature/guarded", "feature/keep", "main"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
