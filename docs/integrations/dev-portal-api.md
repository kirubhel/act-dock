# Dev Portal API contract status

Source supplied for this integration: [`personal-access-tokens-integration.md`](../../personal-access-tokens-integration.md). This is an endpoint guide, not an OpenAPI or response contract. Do not use the code under `/Users/oza/Developer/Matrix/OLD/Dev Portal` as the current contract: its project-member POST reads a `role` field, while the supplied guide specifies `roleId`.

| Operation | Guide request | Missing contract detail |
| --- | --- | --- |
| Connection check and project list | `GET /api/v1/projects` | Live response has `data: []` for the configured token; behavior once projects exist remains unverified |
| Create project | `POST /api/v1/projects` with `{name}` | Current deployed create contract and permission behavior; older backend accepts optional group, subgroup, description and repository URL |
| User search | `GET /api/v1/users?page=1&pageSize=20` | Live response exposes `id`, `name`, `email`, and `meta.hasNextPage`; search parameter and hidden email behavior remain unverified |
| Project members | `GET /api/v1/projects/{projectId}/members` | Member/user/role fields, pagination, inherited membership behavior |
| Add project member | `POST /api/v1/projects/{projectId}/members` with `{userId, roleId}` | Valid role IDs and lookup endpoint, duplicate behavior, response envelope |
| Create assigned issue | `POST /api/v1/issues` with `{projectId, title, description, priority, type, assignedTo}` | Allowed priority/type values, response ID/URL fields, permission error envelope |

The guide recommends a PAT with `project:read`, `project:manage_members`, `user:read`, `issue:create`, `issue:read`, and `issue:update`. Act Dock's initial connection check can verify read access, but it must report write permission failures at the action that encounters them.

## Provisional implementation and live validation

The user directed Act Dock implementation to proceed with the supplied guide. The current adapter uses the guide's request paths and member POST body, validates list records at runtime, and accepts both a direct array and a `data` response envelope. The deployed `GET /api/v1/roles` returned an array with role IDs and names, so the role picker has a confirmed read path. The member-write contract still requires validation. If the roles endpoint is absent, the UI reports the error and does not permit a member write.

On 2026-12-02, a read-only check against the configured production URL returned HTTP 200 with `success: true` and `data: []` from `GET /projects`. User and role endpoints returned non-empty lists. Thus the UI's zero-project count reflects the server response. The deployed project-create request has not yet been exercised; Act Dock sends the name-only request supported by the older backend and reports permission or validation errors from the live server. No PAT or project contents were logged.

Before claiming live integration, obtain the current Dev Portal backend/OpenAPI contract or sanitized responses, confirm the role-list path and all envelopes/paging fields, and run an authenticated read check against the configured URL. No PAT is available in this repository; do not put one into fixtures.
