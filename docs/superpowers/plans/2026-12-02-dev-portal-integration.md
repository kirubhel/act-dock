# Dev Portal Integration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace Act Dock's Jira connection and task creation flow with a Dev Portal connection, explicit project links, remote membership management, and assigned task creation.

**Architecture:** The desktop runner owns the PAT and all Dev Portal HTTP calls. General settings owns installation-wide connection configuration; local Project metadata owns the remote project ID. Linked project screens read Dev Portal membership live and perform explicit membership and task writes.

**Tech Stack:** Bun, TypeScript, React, Zod, SQLite, existing credential encryption and native vault helper; no new dependency.

**Spec:** `docs/superpowers/specs/2026-12-02-dev-portal-integration-design.md`

## Global Constraints

- The supplied `personal-access-tokens-integration.md` names endpoints but omits response schemas, project/member pagination, role lookup, and issue URL format. Task 1 is a gate: obtain the current API contract before implementing Tasks 2-6. If no role discovery exists, add or obtain that Dev Portal capability before building the role picker.
- `Authorization: Bearer` goes only from the runner to the validated Dev Portal origin; HTTPS is required except explicit loopback development. Do not follow redirects, expose tokens in renderer reads, or log token-bearing request data.
- Keep existing local Team and Jira records through rollout. A successful remote Add member mirrors an email-bearing user into the local project Team without overwriting existing local details. Issue assignees must already belong to the linked portal project.
- Do not create root `.env` files or add packages. Keep changes on the feature branch and use the repository's PR pipeline. The eventual architectural change requires an Obsidian brain sync before implementation is declared complete.

## Review Focus

- A PAT that can list projects but cannot manage members or create issues: read succeeds; each write returns a clear permission error without a partial local update.
- A remote 3xx redirect: no redirected request carries the PAT.
- A paginated list with duplicate names: page through all results and identify records by stable remote ID.
- A remote member without email: show their membership but do not invent a local report identity.
- A previously linked remote project that was deleted or is no longer visible: preserve the stored ID, explain the missing link, and allow the user to relink.

---

### Task 1: Pin down the Dev Portal contract

**Files:** Read `personal-access-tokens-integration.md` and the current Dev Portal OpenAPI/backend contract or sanitized live responses. Create `docs/integrations/dev-portal-api.md` with fixtures under `apps/desktop/tests/fixtures/dev-portal/` if the examples can be sanitized.

**Interfaces:** Define normalized `PortalProject { id, name }`, `PortalUser { id, name, email? }`, `PortalRole { id, name }`, `PortalMember { userId, name, email?, roleId, roleName? }`, and `PortalIssue { id, key?, url? }`; record how each maps from the actual response envelope.

- [ ] Locate the authoritative contract or capture sanitized responses for project list, user list/search, project members, role list, add member, and create issue; record status/error envelopes and pagination fields.
- [ ] Confirm PAT scopes for each operation, valid `roleId` values, duplicate-member behavior, and whether issues expose a trusted web URL.
- [ ] Stop before Task 2 if role listing or a safe role identifier source is unavailable; request the missing contract/API capability rather than guessing role IDs.
- [ ] Review the adapter contract against the Matrix API conventions and commit the contract document on the feature branch.

### Task 2: Runner connection and HTTP adapter

**Files:** Create `apps/desktop/src/runner/dev-portal.ts`; modify `apps/desktop/src/shared/contracts.ts` and `apps/desktop/src/runner/service.ts`; test in `apps/desktop/tests/dev-portal.test.ts`.

**Interfaces:** `getDevPortalConfig(store)`, `putDevPortalConfig(store, { baseUrl, token? })`, `deleteDevPortalConfig(store)`, `checkDevPortalConnection(store)`, and an internal `portalRequest(store, method, path, body?)` returning normalized validated data. RPC names: `get_dev_portal_config`, `put_dev_portal_config`, `delete_dev_portal_config`, `check_dev_portal_connection`.

- [ ] Write failing tests for HTTPS and loopback URL acceptance; reject credentials, fragments, queries, external HTTP, host changes, and redirects.
- [ ] Write failing tests that a saved PAT is absent from RPC reads, logs, and plaintext SQLite values; rotating URL alone retains the PAT.
- [ ] Write failing tests for 200, 401, 403, 429, timeout, malformed JSON, and a bounded response body using Task 1's envelope fixtures.
- [ ] Implement the minimal adapter and RPC contracts; run `bun test apps/desktop/tests/dev-portal.test.ts` and `bun run typecheck` until green; commit on the feature branch.

### Task 3: General settings connection

**Files:** Create `apps/desktop/src/mainview/components/dev-portal-connection.tsx`; modify `apps/desktop/src/mainview/components/settings.tsx`.

**Interfaces:** General settings fields for API base URL and PAT, a **Check connection** action, saved/failed status, token rotation, and disconnect. Submit token once; never display its stored value.

- [ ] Write a failing UI behavior check for save, check, failed check, and disconnect using the existing desktop UI test approach.
- [ ] Add the connection card under General without putting the PAT into `settingsSchema`, unsaved general defaults, or browser storage.
- [ ] Verify keyboard labels, disabled/busy states, and distinct authentication versus network errors; run UI build and typecheck; commit on the feature branch.

### Task 4: Explicit local-to-remote project linking

**Files:** Modify `apps/desktop/src/shared/contracts.ts`, `apps/desktop/src/runner/service.ts`, `apps/desktop/src/runner/dev-portal.ts`, `apps/desktop/src/mainview/components/project-settings.tsx`; test in `apps/desktop/tests/dev-portal.test.ts`.

**Interfaces:** Add optional `devPortalProjectId` to `Project`; RPC names `list_dev_portal_projects`, `link_dev_portal_project`, and `unlink_dev_portal_project`. The link RPC verifies the selected remote ID is visible, then updates the local project. Unlink changes only local metadata.

- [ ] Write failing tests for paginated project listing, exact ID link, absent remote project, and unlink preserving remote data.
- [ ] Add the project selector and linked-state controls to Project settings. Never auto-link on project names or Git remotes.
- [ ] Verify an existing local project loads with no new field and a missing remote link can be changed; run focused tests and typecheck; commit on the feature branch.

### Task 5: Remote members and Add member

**Files:** Add member operations in `apps/desktop/src/runner/dev-portal.ts`; extract existing local Team persistence from `apps/desktop/src/runner/jira.ts` into `apps/desktop/src/runner/team-members.ts`; modify `apps/desktop/src/mainview/components/team.tsx`, shared contracts and service; test in `apps/desktop/tests/dev-portal.test.ts` and `apps/desktop/tests/jira.test.ts` (or renamed local-team tests).

**Interfaces:** RPC names `list_dev_portal_members`, `search_dev_portal_users`, `list_dev_portal_roles`, `add_dev_portal_member`; the last accepts local `projectId`, selected `userId`, and selected `roleId`. It POSTs to the linked remote project, then mirrors only available name/email into the local project Team, retaining existing local details.

- [ ] Write failing tests for paginated users/members/roles, ID-based selection, successful POST body, duplicate membership, 403, and absent email.
- [ ] Write a failing regression test that existing local report identities and category inheritance survive the extraction and are not overwritten by remote sync.
- [ ] Build a linked-project Team view with remote membership, search, role selection, and explicit Add member; keep the local Team controls available for reports and unlinked projects.
- [ ] Run focused tests, `bun run typecheck`, and UI build; commit on the feature branch.

### Task 6: Dev Portal tasks and Jira retirement

**Files:** Create `apps/desktop/src/mainview/components/create-dev-portal-task.tsx`; modify `apps/desktop/src/mainview/App.tsx`, `apps/desktop/src/runner/dev-portal.ts`, shared contracts, service, and `README.md`. Keep old Jira stored records untouched.

**Interfaces:** RPC `create_dev_portal_issue` accepts local `projectId`, title, description, priority, type, and optional selected current portal member ID. The runner resolves the linked remote project ID; the UI cannot submit an arbitrary remote project or unlinked assignee.

- [ ] Write failing tests for exact issue payload, unlinked project, nonmember assignee, permission failure, and a sanitized success result with a safe issue URL.
- [ ] Replace the Jira task action/dialog and visible Jira connection controls with the Dev Portal flow. Keep historical local members and Jira config data for a later explicit cleanup decision.
- [ ] Update user docs and test the connected, disconnected, and offline UI states.
- [ ] Run `bun run typecheck`, focused tests, `bun run test`, and desktop UI build; record any environment-only failures separately. Complete the security review and Obsidian brain sync, then commit on the feature branch and prepare a PR.

## Self-review

The six tasks cover connection, mapping, membership, assignment, rollout, and preservation. The contract gate is intentional: the provided guide cannot specify the role picker or reliable response parser by itself. No implementation step assumes a concrete response envelope until Task 1 records it.
