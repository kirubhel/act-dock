# Dev Portal API contract status

Source supplied for this integration: [`personal-access-tokens-integration.md`](../../personal-access-tokens-integration.md). This is an endpoint guide, not an OpenAPI or response contract. Do not use the code under `/Users/oza/Developer/Matrix/OLD/Dev Portal` as the current contract: its project-member POST reads a `role` field, while the supplied guide specifies `roleId`.

| Operation | Guide request | Missing contract detail |
| --- | --- | --- |
| Connection check and project list | `GET /api/v1/projects` | Live response has `data: []` for the configured token; behavior once projects exist remains unverified |
| Create project | `POST /api/v1/projects` with `{name}` | Current deployed create contract and permission behavior; older backend accepts optional group, subgroup, description and repository URL |
| User search | `GET /api/v1/users?page=1&pageSize=20` | Live response exposes `id`, `name`, `email`, and `meta.hasNextPage`; search parameter and hidden email behavior remain unverified |
| Project members | `GET /api/v1/projects/{projectId}/members` | Member/user/role fields, pagination, inherited membership behavior |
| Add project member | `POST /api/v1/projects/{projectId}/members` with `{userId, role}` (role **name**) | Valid role IDs and lookup endpoint, duplicate behavior, response envelope |
| List tasks | `GET /api/v1/issues` with optional `projectId` | Not in the supplied guide. Shape taken from the older backend source (`IssueResponse`: `id`, `issueKey`, `projectId`, `projectName`, `assignedTo`, `assignedToName`, `status`, `priority`, `type`, `dueDate`, `createdAt`, `commentCount`), returned unpaged. Needs `issue:read`. Confirm against the deployed API |
| Create assigned issue | `POST /api/v1/issues` with `{projectId, title, description, priority, type, assignedTo}` | Allowed priority/type values, response ID/URL fields, permission error envelope |

The guide recommends a PAT with `project:read`, `project:manage_members`, `user:read`, `issue:create`, `issue:read`, and `issue:update`. Act Dock's initial connection check can verify read access, but it must report write permission failures at the action that encounters them.

## Provisional implementation and live validation

The user directed Act Dock implementation to proceed with the supplied guide. The current adapter uses the guide's request paths and member POST body, validates list records at runtime, and accepts both a direct array and a `data` response envelope. The deployed `GET /api/v1/roles` returned an array with role IDs and names, so the role picker has a confirmed read path. The member-write contract still requires validation. If the roles endpoint is absent, the UI reports the error and does not permit a member write.

On 2026-12-02, a read-only check against the configured production URL returned HTTP 200 with `success: true` and `data: []` from `GET /projects`. User and role endpoints returned non-empty lists. Thus the UI's zero-project count reflects the server response. The deployed project-create request has not yet been exercised; Act Dock sends the name-only request supported by the older backend and reports permission or validation errors from the live server. No PAT or project contents were logged.

Before claiming live integration, obtain the current Dev Portal backend/OpenAPI contract or sanitized responses, confirm the role-list path and all envelopes/paging fields, and run an authenticated read check against the configured URL. No PAT is available in this repository; do not put one into fixtures.

## Tasks, members and publishing from Act Dock

The Dev Portal page shows tasks for one project, or for every project grouped by project, with a status filter (Pending by default), a project filter and search. Act Dock does not interpret the portal's statuses beyond folding them into to do, in progress and done: anything it does not recognise counts as unfinished, so a task is never hidden as finished by mistake. The older backend uses `ToDo`, `Open`, `Assigned`, `InProgress`, `Resolved`, `Verified`, `Closed` and `Reopened`.

Members of a portal project can be listed and added from its page by the portal project ID, with or without a linked local folder. A local identity is mirrored only when a folder is linked.

"Add to Dev Portal" creates a portal project named after the local folder (at most 63 characters) and links the folder. It refuses when the portal already has a project with that name, so no duplicate is created; link the folder to the existing project instead.

## Project, group and task actions

Source: [`docs/devportal/api-reference.md`](../devportal/api-reference.md), which lists paths and descriptions but no request or response bodies. Bodies below come from the older backend source and are **not yet verified against the deployed API**. The portal's `PUT` endpoints replace the whole record, so Act Dock reads the record first and sends it back with only the requested fields changed.

| Action in Act Dock | Endpoint | Body sent | Confidence |
| --- | --- | --- | --- |
| New project (name, description, group, subgroup, repository) | `POST /projects` | `{name, description?, groupId?, subGroupId?, repositoryUrl?}` | Older backend |
| Edit project, set active | `GET` then `PUT /projects/{id}` | full record with the change | Older backend |
| Move project | `POST /projects/{id}/move` | `{targetGroupId?, targetSubGroupId?}` | Field names taken from the deployed API's validation error |
| Delete project | `DELETE /projects/{id}` | none | Reference doc. Linked local folders are unlinked |
| Remove member | `DELETE /projects/{id}/members/{memberId}` | none | Older backend. `memberId` is the membership `id` from the member list, not the user ID |
| Change member role | `PUT /projects/{id}/members/{memberId}/role` | `{role, roleId}` | **Unverified**: both spellings are sent |
| Invite by email | `POST /projects/{id}/invite` | `{nodeType: "project", email, roleId}` | Checked against the deployed API: reads `roleId` |
| Groups and subgroups: list, create, rename, delete | `/groups`, `/subgroups` | `{name, description?}`, subgroups add `groupId` and `parentSubGroupId?` | Older backend |
| Task detail | `GET /issues/{id}` | none | Older backend (`IssueDetailResponse`) |
| Edit task | `GET` then `PUT /issues/{id}` | `{title, description, priority, type, assignedTo, dueDate}` | Older backend |
| Change task status | `PUT /issues/{id}/status` | `{status, reason?}` | Older backend |
| Comment on task | `POST /issues/{id}/comments` | `{content}` | Older backend |
| Delete task | `DELETE /issues/{id}` | none | Reference doc |

Not implemented: project integration settings (Sentry, Slack) and the Slack test, project and group sharing, issue attachments, Kanban view, and everything in the reference outside projects, groups, subgroups, members and issues (authentication and 2FA, users, roles administration, builds and releases, feedback, conversations, work reports, notifications, search, storage, Sentry, audit logs, dynamic settings). The settings and sharing bodies are not documented anywhere available here.

Every guess above fails visibly: the portal's error reaches the person at the action that sent it, and nothing is changed locally. Confirm the two guessed bodies against the deployed API before relying on them.
