# Local and Dev Portal Ask Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let Ask inspect saved local repositories and use their findings with linked Dev Portal projects and tasks.

**Architecture:** The desktop runner resolves a saved project ID into bounded, read only repository evidence. A constrained multi-turn Claude protocol requests specific evidence, then returns an answer and validated portal proposals. The UI offers a local scope selector and confirms every portal write.

**Tech Stack:** Bun, TypeScript, React, existing Claude Code CLI, existing Dev Portal runner adapter, existing Radix controls.

**Spec:** `docs/superpowers/specs/2026-12-07-local-and-dev-portal-ask-design.md`

## Global Constraints

- Use only saved Act Dock project IDs as local roots. No arbitrary filesystem paths or model-supplied shell commands.
- Limit bytes, tree depth, commit count and model turns. Exclude ignored files, secrets and symlink escapes.
- Keep Claude tools disabled. It receives only runner-approved evidence and portal data.
- Portal writes require explicit UI confirmation. Correlate local and remote projects only by saved ID mapping.
- Use existing dependencies. Do not create root `.env` files or temporary artifacts in deployment directories.

## Review Focus

- A local folder that is missing or inaccessible yields a project-specific error while other projects remain available.
- Symlinks and `../` paths cannot escape a saved project root.
- Ignored files, credentials and environment files never enter model input.
- Duplicate local or portal names cannot redirect a proposal to the wrong remote project.
- Offline Dev Portal does not prevent local questions.

---

### Task 1: Bounded local repository evidence

**Files:** Create `apps/desktop/src/runner/local-project-evidence.ts`; test `apps/desktop/tests/local-project-evidence.test.ts`.

**Interfaces:** Produce `readLocalEvidence(project: Project, request: EvidenceRequest): Promise<EvidenceResult>`, where `EvidenceRequest` is a discriminated union of `tree`, `file`, `git_status`, `git_commits` and `origin` with bounded arguments. Results contain project ID, request, output and truncation indicator.

- [x] Write failing tests for folder tree, text file, Git history and origin; verify expected failure with `bun test apps/desktop/tests/local-project-evidence.test.ts`.
- [x] Write failing tests for traversal, symlink escape, ignored and sensitive files, binary/large files, missing roots and output limits; verify expected failures.
- [x] Implement canonical root and path checks, Git reads with fixed argument arrays, ignore/sensitivity filtering, and explicit limits.
- [x] Run `bun test apps/desktop/tests/local-project-evidence.test.ts` and `bun run --filter @act-dock/desktop typecheck`; all pass.

### Task 2: Ask protocol and proposal validation

**Files:** Modify `apps/desktop/src/runner/dev-portal-ask.ts`, `apps/desktop/src/shared/contracts.ts`, and `apps/desktop/src/runner/service.ts`; test `apps/desktop/tests/dev-portal-ask.test.ts`.

**Interfaces:** Extend `AskInput` with optional `localProjectId`. Add a project metadata proposal containing linked local ID, remote ID, current remote name, proposed description and/or repository URL. The runner retains validation of task IDs and project IDs.

- [x] Write failing tests for local-only questions, scoped exploration, linked-project metadata proposals, ambiguous names, unsupported writes, model-turn limit and offline portal; verify expected failures.
- [x] Implement the bounded request/response exploration loop using repeated `runClaude` calls with disabled tools and an accumulated evidence transcript.
- [x] Extend proposal parsing to accept metadata only for a saved local-to-remote ID link; validate URL against the observed origin, description length and supported fields.
- [x] Keep portal reads optional if disconnected or unavailable, and report their status in the model input.
- [x] Run `bun test apps/desktop/tests/dev-portal-ask.test.ts` and desktop typecheck; all pass.

### Task 3: Confirm project metadata proposals

**Files:** Modify `apps/desktop/src/mainview/components/dev-portal-ask.tsx` and `apps/desktop/src/mainview/components/dev-portal-projects.tsx`; test `apps/desktop/tests/dev-portal-projects-view.test.ts` plus a focused component test if the existing renderer test setup supports one.

**Interfaces:** The Ask component accepts `localProjects`, optional `localProjectId`, and portal scope. It displays source and target labels for every proposal and calls the existing `update_dev_portal_project` RPC only after confirmation.

- [x] Write failing tests for the local scope picker, metadata proposal display and confirmed write routing; verify expected failures.
- [x] Add the selector and the metadata proposal branch to the current confirmation UI using existing components.
- [x] Render Ask when Dev Portal is disconnected and show clear local versus portal availability text.
- [x] Run focused tests, desktop typecheck and `bun run --filter @act-dock/desktop build:ui`; all pass.

### Task 4: Integrate and verify

**Files:** Modify `apps/desktop/src/mainview/App.tsx`, `README.md`, and `PRODUCT.md` where needed.

**Interfaces:** The Workspace/Dev Portal view receives saved local projects and selected scope; refreshes the relevant data after confirmed portal writes.

- [x] Wire the local project scope into navigation and document the Ask capability and data shared with Claude.
- [x] Run `bun test apps/desktop/tests`, desktop typecheck and UI build.
- [ ] Manually check local-only, linked and portal-only Ask flows in the desktop app, including confirmation and offline behavior.
- [x] Review the diff for credential exposure, path escape, unbounded work and unsupported portal calls.
