# Matrix Dev Portal — Complete API Reference

**Base Path:** `/api/v1`  
**Swagger UI (Development):** `/` (e.g., `http://localhost:<port>/`)

---

## 1. Authentication

All protected endpoints accept either:
- **Personal Access Token (PAT)** *(recommended for external systems)*:
  ```http
  Authorization: Bearer mdp_<your_token>
  ```
  or
  ```http
  X-API-Key: mdp_<your_token>
  ```
- **User JWT Bearer Token** *(from `POST /api/v1/auth/sign-in`)*:
  ```http
  Authorization: Bearer <jwt_token>
  ```

### Standard Response Envelope
```json
{
  "success": true,
  "message": "Success",
  "data": {},
  "meta": {
    "requestId": "...",
    "timestamp": "2026-12-04T09:50:00Z"
  }
}
```
Errors follow RFC 9457 (`application/problem+json`).

---

## 2. Personal Access Tokens (`/api/v1/tokens`)

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/tokens` | Required | Create a new personal access token (returns `plainTextToken` once) |
| `GET` | `/api/v1/tokens` | Required | List personal access tokens owned by the current user |
| `DELETE` | `/api/v1/tokens/{id}` | Required | Revoke a personal access token |

---

## 3. Authentication & 2FA (`/api/v1/auth`)

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/auth/sign-up` | Public | Register a new user account |
| `POST` | `/api/v1/auth/sign-in` | Public | Authenticate and receive JWT + refresh token (`requires_2fa` if 2FA enabled) |
| `POST` | `/api/v1/auth/refresh` | Public | Issue a new access token via refresh token |
| `POST` | `/api/v1/auth/confirm-account` | Public | Verify email using 6-digit code |
| `POST` | `/api/v1/auth/resend-confirmation` | Public | Resend 6-digit email verification code |
| `POST` | `/api/v1/auth/logout` | Required | Revoke current session |
| `GET` | `/api/v1/auth/me` | Required | Return authenticated user's profile and permissions |
| `POST` | `/api/v1/auth/forgot-password` | Public | Request password reset email |
| `POST` | `/api/v1/auth/reset-password` | Public | Reset password with token |
| `POST` | `/api/v1/auth/change-password` | Required | Change own password |
| `GET` | `/api/v1/auth/2fa/status` | Required | Get current 2FA status (TOTP and SMS) |
| `POST` | `/api/v1/auth/2fa/totp/initiate` | Required | Generate TOTP secret and QR-code URI |
| `POST` | `/api/v1/auth/2fa/totp/verify` | Required | Verify TOTP code and enable TOTP 2FA |
| `POST` | `/api/v1/auth/2fa/totp/disable` | Required | Disable TOTP 2FA |
| `POST` | `/api/v1/auth/2fa/sms/enable` | Required | Send SMS OTP to begin SMS 2FA setup |
| `POST` | `/api/v1/auth/2fa/sms/verify` | Required | Verify SMS OTP and enable SMS 2FA |
| `POST` | `/api/v1/auth/2fa/sms/disable` | Required | Disable SMS 2FA |
| `POST` | `/api/v1/auth/2fa/otp/resend` | Required | Resend SMS OTP |
| `POST` | `/api/v1/auth/2fa/verify` | Public | Complete 2FA login with TOTP/SMS/backup code |

---

## 4. Projects (`/api/v1/projects`)

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/projects` | Required | Create a new project |
| `GET` | `/api/v1/projects` | Required | List projects (optionally filtered by group or subgroup) |
| `GET` | `/api/v1/projects/{id}` | Required | Get a single project by ID |
| `PUT` | `/api/v1/projects/{id}` | Required | Update project details |
| `DELETE` | `/api/v1/projects/{id}` | Required | Soft-delete a project |
| `POST` | `/api/v1/projects/{id}/move` | Required | Move project to another group or subgroup |
| `GET` | `/api/v1/projects/{id}/members` | Required | Get members of a project |
| `POST` | `/api/v1/projects/{id}/members` | Required | Assign a member to a project |
| `POST` | `/api/v1/projects/{id}/invite` | Required | Invite a user to a project by email |
| `PUT` | `/api/v1/projects/{id}/members/{memberId}/role` | Required | Update a project member's role |
| `DELETE` | `/api/v1/projects/{id}/members/{memberId}` | Required | Remove a member from a project |
| `GET` | `/api/v1/projects/{id}/shared-groups` | Required | Get groups shared with a project |
| `POST` | `/api/v1/projects/{id}/share` | Required | Share a group with a project |
| `PUT` | `/api/v1/projects/{id}/share/{sharedGroupId}/role` | Required | Update a shared group's role in a project |
| `DELETE` | `/api/v1/projects/{id}/share/{sharedGroupId}` | Required | Remove a shared group from a project |
| `GET` | `/api/v1/projects/{id}/settings` | Required | Get project integration settings (Sentry, Slack) |
| `PUT` | `/api/v1/projects/{id}/settings` | Required | Update project integration settings (Sentry, Slack) |
| `POST` | `/api/v1/projects/{id}/slack/test` | Required | Send a test notification to the project Slack webhook |

---

## 5. Issues / Tasks (`/api/v1/issues`)

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/issues` | Required | Create a new issue/task within a project (supports `assignedTo`) |
| `GET` | `/api/v1/issues` | Required | List issues filtered by project, status, priority, type, and search |
| `GET` | `/api/v1/issues/kanban` | Required | Get issues formatted as Kanban columns |
| `GET` | `/api/v1/issues/{id}` | Required | Get full issue details (comments, attachments, status history) |
| `PUT` | `/api/v1/issues/{id}` | Required | Update title, description, priority, type, assignee, or due date |
| `PUT` | `/api/v1/issues/{id}/status` | Required | Update lifecycle status of an issue |
| `PATCH` | `/api/v1/issues/{id}/status` | Required | Patch lifecycle status of an issue |
| `POST` | `/api/v1/issues/{id}/comments` | Required | Add a comment to an issue |
| `POST` | `/api/v1/issues/{id}/attachments` | Required | Register an uploaded attachment for an issue |
| `DELETE` | `/api/v1/issues/{id}` | Required | Soft-delete an issue |

---

## 6. Users (`/api/v1/users`)

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/users` | Required | Get paginated list of users with filters |
| `GET` | `/api/v1/users/{id}` | Required | Get user details by ID |
| `POST` | `/api/v1/users` | Required | Create a new user (admin) |
| `PUT` | `/api/v1/users/{id}` | Required | Update user details |
| `DELETE` | `/api/v1/users/{id}` | Required | Delete/deactivate user |
| `POST` | `/api/v1/users/{id}/ban` | Required | Ban a user |
| `POST` | `/api/v1/users/{id}/unban` | Required | Unban a user |
| `POST` | `/api/v1/users/{id}/approve` | Required | Approve a pending user |
| `POST` | `/api/v1/users/{id}/reject` | Required | Reject a pending user |
| `POST` | `/api/v1/users/{id}/activate` | Required | Activate a user |
| `POST` | `/api/v1/users/{id}/deactivate` | Required | Deactivate a user |
| `PUT` | `/api/v1/users/{id}/password` | Required | Change user password (admin) |
| `GET` | `/api/v1/users/{id}/sessions` | Required | Get all active sessions for a user |
| `DELETE` | `/api/v1/users/{id}/sessions/{sessionId}` | Required | Revoke a specific user session |

---

## 7. Groups (`/api/v1/groups`) & SubGroups (`/api/v1/subgroups`)

### Groups
| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/groups` | Required | Create a new group |
| `GET` | `/api/v1/groups` | Required | List all groups |
| `GET` | `/api/v1/groups/{id}` | Required | Get a single group by ID |
| `PUT` | `/api/v1/groups/{id}` | Required | Update group details |
| `DELETE` | `/api/v1/groups/{id}` | Required | Soft-delete a group |
| `POST` | `/api/v1/groups/{id}/restore` | Required | Restore a soft-deleted group |
| `DELETE` | `/api/v1/groups/{id}/hard-delete` | Required | Permanently delete a group |
| `GET` | `/api/v1/groups/{id}/members` | Required | Get members of a group |
| `POST` | `/api/v1/groups/{id}/members` | Required | Assign a member to a group |
| `POST` | `/api/v1/groups/{id}/invite` | Required | Invite a user to a group by email |
| `PUT` | `/api/v1/groups/{id}/members/{memberId}/role` | Required | Update a group member's role |
| `DELETE` | `/api/v1/groups/{id}/members/{memberId}` | Required | Remove a member from a group |
| `GET` | `/api/v1/groups/{id}/shared-groups` | Required | Get groups shared with a group |
| `POST` | `/api/v1/groups/{id}/share` | Required | Share a group with another group |
| `PUT` | `/api/v1/groups/{id}/share/{sharedGroupId}/role` | Required | Update a shared group's role in a group |
| `DELETE` | `/api/v1/groups/{id}/share/{sharedGroupId}` | Required | Remove a shared group from a group |
| `GET` | `/api/v1/groups/{id}/shared-projects` | Required | Get projects shared with a group |

### SubGroups
| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/subgroups` | Required | Create a new subgroup within a group |
| `GET` | `/api/v1/subgroups` | Required | List subgroups, optionally filtered by group |
| `GET` | `/api/v1/subgroups/{id}` | Required | Get a single subgroup by ID |
| `PUT` | `/api/v1/subgroups/{id}` | Required | Update subgroup details |
| `DELETE` | `/api/v1/subgroups/{id}` | Required | Soft-delete a subgroup |
| `POST` | `/api/v1/subgroups/{id}/move` | Required | Move subgroup to another group or parent subgroup |
| `GET` | `/api/v1/subgroups/{id}/members` | Required | Get members of a subgroup |
| `POST` | `/api/v1/subgroups/{id}/members` | Required | Assign a member to a subgroup |
| `POST` | `/api/v1/subgroups/{id}/invite` | Required | Invite a user to a subgroup by email |
| `PUT` | `/api/v1/subgroups/{id}/members/{memberId}/role` | Required | Update a subgroup member's role |
| `DELETE` | `/api/v1/subgroups/{id}/members/{memberId}` | Required | Remove a member from a subgroup |
| `GET` | `/api/v1/subgroups/{id}/shared-groups` | Required | Get groups shared with a subgroup |
| `POST` | `/api/v1/subgroups/{id}/share` | Required | Share a group with a subgroup |
| `PUT` | `/api/v1/subgroups/{id}/share/{sharedGroupId}/role` | Required | Update a shared group's role in a subgroup |
| `DELETE` | `/api/v1/subgroups/{id}/share/{sharedGroupId}` | Required | Remove a shared group from a subgroup |
| `GET` | `/api/v1/subgroups/{id}/shared-projects` | Required | Get projects shared with a subgroup |

---

## 8. Roles, Resources & Permissions

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/roles` | Required | List all roles with their assigned permissions |
| `GET` | `/api/v1/roles/active` | Required | List active roles for selection dropdowns |
| `GET` | `/api/v1/roles/{id}` | Required | Get a single role by ID |
| `POST` | `/api/v1/roles` | Required | Create a new role |
| `PUT` | `/api/v1/roles/{id}` | Required | Update a role |
| `DELETE` | `/api/v1/roles/{id}` | Required | Delete a role |
| `POST` | `/api/v1/roles/{id}/permissions` | Required | Assign permissions to a role (full replace) |
| `GET` | `/api/v1/resources` | Required | List all resources and their available permissions |
| `POST` | `/api/v1/resources/{resourceId}/permissions` | Required | Add a new action/permission to a resource |
| `GET` | `/api/v1/users/{userId}/roles` | Required | List all roles assigned to a user |
| `POST` | `/api/v1/users/{userId}/roles` | Required | Assign a role to a user |
| `DELETE` | `/api/v1/users/{userId}/roles/{userRoleId}` | Required | Remove a role assignment from a user |

---

## 9. Builds & Releases (`/api/v1/builds` & `/api/v1/releases`)

*(Both `/api/v1/builds` and `/api/v1/releases` expose the same endpoints below.)*

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/builds` | Required | Paginated deliverables/builds list (filter: `nodeId`, `platform`) |
| `GET` | `/api/v1/builds/{id}` | Required | Get single deliverable by ID |
| `POST` | `/api/v1/builds` | Required | Register deliverable after S3/storage upload or link |
| `PUT` | `/api/v1/builds/{id}` | Required | Update deliverable notes |
| `DELETE` | `/api/v1/builds/{id}` | Required | Soft-delete a deliverable |
| `POST` | `/api/v1/builds/{buildId}/assignments` | Required | Assign deliverable to a user for review |
| `PUT` | `/api/v1/builds/{buildId}/assignments/{assignmentId}/complete` | Required | Mark deliverable assignment as completed |
| `GET` | `/api/v1/builds/{buildId}/comments` | Required | Get threaded comments/feedback for a deliverable |
| `POST` | `/api/v1/builds/{buildId}/comments` | Required | Post feedback or reply on a deliverable |
| `PUT` | `/api/v1/builds/{buildId}/comments/{commentId}` | Required | Edit feedback content and severity |
| `PUT` | `/api/v1/builds/{buildId}/comments/{commentId}/status` | Required | Mark feedback as resolved or reopen |
| `DELETE` | `/api/v1/builds/{buildId}/comments/{commentId}` | Required | Delete a feedback item |
| `GET` | `/api/v1/builds/{buildId}/attachments` | Required | List file attachments and API collections |
| `POST` | `/api/v1/builds/{buildId}/attachments` | Required | Register a file attachment or API collection |
| `DELETE` | `/api/v1/builds/{buildId}/attachments/{attachmentId}` | Required | Delete a file attachment or API collection |

### Project Releases (`/api/v1/project-releases`)
| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/project-releases` | Required | Create a new release for a project |
| `GET` | `/api/v1/project-releases/project/{projectId}` | Required | List releases for a project |

---

## 10. Feedback & Conversations

### Feedback (`/api/v1/feedback`)
| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/feedback` | Required | Submit feedback for a build |
| `GET` | `/api/v1/feedback/build/{buildId}` | Required | List feedback for a build |
| `POST` | `/api/v1/feedback/project/{projectId}/mark-reviewed` | Required | Mark all build feedback for a project as reviewed |
| `PUT` | `/api/v1/feedback/{id}` | Required | Edit feedback content and severity |
| `DELETE` | `/api/v1/feedback/{id}` | Required | Delete a feedback comment |

### Conversations (`/api/v1/conversations`)
| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/conversations` | Required | Create a new conversation within a project |
| `GET` | `/api/v1/conversations` | Required | List conversations across accessible projects |
| `GET` | `/api/v1/conversations/project/{projectId}` | Required | List conversations for a project |
| `GET` | `/api/v1/conversations/{conversationId}/messages` | Required | List messages in a conversation |
| `POST` | `/api/v1/conversations/{conversationId}/messages` | Required | Add a message to a conversation |
| `POST` | `/api/v1/conversations/{conversationId}/attachments` | Required | Register a file attachment for a conversation |
| `POST` | `/api/v1/conversations/{conversationId}/resolve` | Required | Resolve a conversation |
| `PUT` | `/api/v1/conversations/{conversationId}/messages/{messageId}` | Required | Edit an existing message (owner only) |
| `DELETE` | `/api/v1/conversations/{conversationId}/messages/{messageId}` | Required | Soft-delete a message (owner only) |
| `DELETE` | `/api/v1/conversations/{conversationId}` | Required | Soft-delete a conversation thread (owner/admin) |

---

## 11. Work Reports & Analytics

### Work Reports (`/api/v1/work-reports`)
| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/work-reports/my` | Required | List reports authored by current user |
| `GET` | `/api/v1/work-reports/inbox` | Required | List reports submitted to current user (or all with `report:viewall`) |
| `GET` | `/api/v1/work-reports/draft-tasks` | Required | Auto-pull current user's tasks for a date range |
| `GET` | `/api/v1/work-reports/{id}` | Required | Get full work report details |
| `POST` | `/api/v1/work-reports` | Required | Create a draft or submitted work report |
| `PUT` | `/api/v1/work-reports/{id}` | Required | Update an existing work report |
| `POST` | `/api/v1/work-reports/{id}/submit` | Required | Submit a draft work report to selected managers |
| `POST` | `/api/v1/work-reports/{id}/review` | Required | Mark a submitted work report as reviewed |
| `DELETE` | `/api/v1/work-reports/{id}` | Required | Soft-delete a work report |

### Reports (`/api/v1/reports`)
| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/reports/dashboard` | Required | Dashboard analytics: group, subgroup, project, user counts |
| `GET` | `/api/v1/reports/users` | Required | User activity report: sign-ups trend and top active users |
| `GET` | `/api/v1/reports/topbar-counts` | Required | Topbar badge counts (open issues, comments, releases, notifications) |
| `GET` | `/api/v1/reports/tasks` | Required | Task & team activity report |

---

## 12. Notifications, Search, Storage, Sentry, Audit, Settings & Health

### Notifications (`/api/v1/notifications`)
| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/notifications` | Required | Get current user's notifications (paginated, filter: `isRead`) |
| `PUT` | `/api/v1/notifications/{id}/read` | Required | Mark a notification as read |
| `PUT` | `/api/v1/notifications/read-all` | Required | Mark all notifications as read |
| `DELETE` | `/api/v1/notifications/{id}` | Required | Delete a notification |
| `DELETE` | `/api/v1/notifications/clear-all` | Required | Delete all notifications for current user |

### Search (`/api/v1/search`)
| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/search` | Required | Unified portal search across projects, issues, comments, groups |

### Storage (`/api/v1/storage`)
| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/storage/presigned-url` | Required | Generate pre-signed URL for direct file upload |
| `GET` | `/api/v1/storage/download` | Required | Generate pre-signed download URL for an artifact |
| `POST` | `/api/v1/storage/upload` | Required | Upload a build artifact through the backend to object storage |
| `GET` | `/api/v1/storage/file/{*fileKey}` | Required | Proxy an artifact file from object storage |

### Sentry (`/api/v1/sentry`)
| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/sentry/projects` | Required | List all Sentry projects configured in the organization |
| `GET` | `/api/v1/sentry/issues` | Required | Get Sentry issues filtered by project slug, query, limit |
| `GET` | `/api/v1/sentry/issues/{issueId}` | Required | Get detailed Sentry issue info with formatted stacktrace |
| `GET` | `/api/v1/sentry/replays` | Required | Get Sentry session replays |
| `GET` | `/api/v1/sentry/replays/{replayId}/recording` | Required | Get Sentry session replay raw rrweb recording segments |
| `POST` | `/api/v1/sentry/issues/{issueId}/convert` | Required | Convert a Sentry issue into an internal project Kanban task |
| `PUT` | `/api/v1/sentry/issues/{issueId}/status` | Required | Update Sentry issue status (`resolved` / `unresolved`) |
| `POST` | `/api/v1/sentry/issues/{issueId}/assign` | Required | Assign responsible user to a Sentry issue or linked task |
| `POST` | `/api/v1/sentry/auto-resolve` | Required | Analyze unresolved Sentry issues and auto-resolve after redeploy |

### Audit Logs (`/api/v1/audit-logs`)
| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/audit-logs` | Required | Paginated audit log (filter: user, resource, date range) |
| `POST` | `/api/v1/audit-logs` | Required | Log a system activity |

### Settings (`/api/v1/settings`)
| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/settings/dynamic-configs` | Public | All dropdown configs (platforms, statuses, project types) |
| `POST` | `/api/v1/settings/dynamic-configs` | Required | Create a new dynamic config entry |
| `PUT` | `/api/v1/settings/dynamic-configs/{id}` | Required | Update dynamic config entry |
| `DELETE` | `/api/v1/settings/dynamic-configs/{id}` | Required | Soft-delete a dynamic config entry |

### Health Checks
| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/healthz` | Public | Liveness health check |
| `GET` | `/readyz` | Public | Readiness health check (includes PostgreSQL check) |
