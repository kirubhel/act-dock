# Dev Portal Integration Design

## Overview

Replace Act Dock's Jira connection and task flow with Matrix Dev Portal. A user configures one API base URL and PAT in General settings, checks access, links each local project to an explicit Dev Portal project, manages that project's portal membership, and creates tasks assigned to portal users. Act Dock remains a local desktop application; Dev Portal remains the authority for its projects, users, roles, membership, and issues.

## Intent and scope

- **Goal:** Make a linked local project usable with Dev Portal projects, members, and tasks without copying a PAT into project files.
- **Goal:** Clicking **Add member** for a linked project grants that selected existing Dev Portal user membership in the linked portal project, with an explicit role. The user confirmed this behavior.
- **Goal:** Preserve Act Dock's local team records for activity reports, Git author matching, category inheritance, and unlinked projects.
- **Proposed UX decision:** After a successful portal membership add, copy the selected user's name and email into the project's local Team list only when the API exposes an email. Preserve any existing local name, Git login, and report details. A user without an exposed email remains a remote member and can be linked to a local identity manually later.
- **Proposed UX decision:** The task assignee picker lists only current members of the linked portal project. Add membership first if the intended assignee is not listed.
- **Non-goals for the first release:** Create Dev Portal user accounts, silently link projects by name, automatically grant membership while importing users, or edit existing issues.
- **Anti-goals:** Expose the PAT in renderer responses, logs, browser storage, or repository files; grant a portal role without explicit user selection; delete existing Jira or local team data during rollout.

## Approaches

1. **Local team as authority:** Keep all membership local and only use Dev Portal to create issues. This cannot satisfy the confirmed requirement that Add member grant portal membership.
2. **Dev Portal as authority for linked projects (chosen):** Read portal project membership live, use its user IDs for assignment, and POST membership changes to Dev Portal. Keep local team data separately for reports and unlinked projects. This avoids divergent remote membership while preserving existing Act Dock data.

## Components and boundaries

| Component | Owns | Does not own |
| --- | --- | --- |
| General settings | API URL, PAT entry/rotation, connection status | Portal project or member records |
| Runner Dev Portal adapter | URL validation, authenticated requests, response parsing, pagination, error mapping | Portal authorization decisions |
| Local project mapping | One explicit Dev Portal project ID per local project | Remote project lifecycle |
| Linked project Team view | Current remote members, user selection, role selection, Add member action | Portal user creation or hidden membership changes |
| Task dialog | New issue details and optional assignee selection | Issue persistence outside Dev Portal |
| Existing local Team store | Local members, category inheritance, Git identity links, activity report inputs | Portal membership authority for linked projects |

## Data model and API boundaries

- Store the connection once per installation. Return only the configured URL, token presence, and status metadata to the UI. Keep the PAT in the existing private runner credential mechanism; never return it through a read RPC.
- Store the remote project ID in the local project's metadata, not in a name-based lookup or browser local storage. An unlink removes only this mapping.
- Keep portal user IDs and role IDs as remote identifiers. Do not infer identity from display names. A local team member may optionally carry a portal user ID for report matching, but a remote membership operation must use a selected portal user ID.
- The adapter uses the guide's `GET /api/v1/projects`, `GET /api/v1/users`, `GET /api/v1/projects/{id}/members`, `POST /api/v1/projects/{id}/members`, and `POST /api/v1/issues`. Use `Authorization: Bearer` and JSON. `GET /projects` is the connection check until the API provides a dedicated health or token-info endpoint.
- The guide does not define response envelopes, paging for projects/members, role lookup, error schemas, or an issue URL. Contract discovery against the actual Dev Portal API is an implementation prerequisite. Do not guess fields or hardcode role IDs.

## Data and message flow

1. Save URL and PAT in General settings; the runner validates the URL and stores the token privately.
2. **Check connection** asks the runner to call `GET /projects`; the UI reports reachable, rejected token, insufficient permission, or unavailable service separately.
3. Project settings fetches portal projects and saves the chosen remote project ID only after the user selects it. The UI shows the current link and offers unlink.
4. The linked Team view fetches remote members and paged users. **Add member** requires one chosen user and role, sends one POST through the runner, then refreshes remote membership. When the chosen user has an email, Act Dock adds a project-local report identity without replacing existing details. A 409 or already-member response refreshes state and explains the existing membership.
5. **Create task** sends the linked project ID and a selected current project member's portal user ID through the runner. A successful response shows the created issue and a safe link only if the API supplies a trusted HTTPS URL.
6. These calls are synchronous user actions; there is no queue or new message flow.

## Security, deployment, and scale

- Accept HTTPS API URLs; allow plain HTTP only for loopback development as the guide describes. Reject URL credentials, fragments, unexpected query strings, and redirects. Resolve fixed API paths against the validated base URL and never forward the PAT to another origin.
- Keep the PAT out of renderer state after submission, logs, errors, and tests. Apply request timeouts, bounded response sizes, and bounded pagination. The portal enforces PAT permissions; the UI explains 401, 403, 409, 429, and network failures.
- The connection is one per Act Dock installation. At 10 times the current project count, paginate lists and load members only for the selected project; do not poll all projects in the background.
- Ship inside the existing desktop runner and React UI, with no new third-party dependency or service. Preserve local SQLite data and old Jira records during the transition.
- Availability is bounded by the configured Dev Portal. Keep local project and report screens usable while it is offline; connection and membership actions show retryable errors. Aim for a 20-second upper bound on one request, with paginated list screens responsive after each page. Act Dock retains local mappings and Team records until the user removes them; Dev Portal owns retention and disaster recovery for remote records. No new deployment service or persistent queue is introduced.

## Risks and decisions left to implementation

- The provided guide is an endpoint overview, not a complete API contract. First capture sanitized response examples or OpenAPI definitions, including the endpoint that lists assignable roles. If no role listing exists, Dev Portal needs one before the Add member UI can be complete.
- PAT permissions can permit project reads but forbid member management or issue creation. Check connection reports the permissions it can verify without performing a write; each write reports a precise permission error.
- Existing local team members may have no portal account, and portal members may lack an email visible to Act Dock. Never merge identities automatically on name alone.
- Retire Jira controls only after equivalent Dev Portal flows are verified. Leave historical Jira configuration and member fields untouched unless the user later explicitly requests migration or deletion.

## Next specialists

API contract review, runner implementation, UI/UX implementation, then integration QA and security review. No database or queue specialist is needed unless contract discovery reveals new persistent entities.
