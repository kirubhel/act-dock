# Personal Access Token (PAT) Integration Guide

This guide explains how to generate a Personal Access Token in **Matrix Dev Portal**, share it securely with an external company system (such as **Act Dock** or an internal service), and call Dev Portal APIs to access projects, members, and assign tasks.

---

## Step 1: Generate a Token in Dev Portal

1. Sign in to `admin-dev-portal` using a user account (or a dedicated integration/service user) that has the required roles/permissions.
2. Open **Account Settings** (from the top-right user menu) and select the **API Tokens** tab.
3. Enter a descriptive **Token name** (e.g., `Act Dock Integration`).
4. Choose **Permissions**:
   - **Projects, Members & Tasks** (recommended least-privilege preset: `project:read`, `project:manage_members`, `user:read`, `issue:create`, `issue:read`, `issue:update`)
   - **Full account access (`*`)** (inherits all permissions of the token owner's role)
5. Choose an **Expiration** (`30 days`, `90 days`, `1 year`, or `Never expires`).
6. Click **Generate Token** and **copy the `mdp_...` token immediately**. For security, only its SHA-256 hash is stored in the database, so the raw token cannot be shown again.

---

## Step 2: Share the Token Securely with the External System

- **Never commit** the `mdp_...` token into Git repositories or plaintext config files.
- Store it in the external system's **secret manager / environment variables** (e.g., `DEV_PORTAL_ACCESS_TOKEN=mdp_...`, GitLab CI/CD Variables, or Act Dock's secret/environment configuration).
- One token per external system is recommended so you can revoke access for a single system at any time without affecting others.

---

## Step 3: Authenticate API Requests

The external system can pass the token in either of two headers:

```http
Authorization: Bearer mdp_your_token_here
```
or
```http
X-API-Key: mdp_your_token_here
```

Base API URL:
- Local development: `http://localhost:<backend-port>/api/v1`
- Deployed environment: `https://<your-dev-portal-api-domain>/api/v1`

---

## Step 4: Common Integration Endpoints

### 1. List Projects
```bash
curl -X GET "https://<api-host>/api/v1/projects" \
  -H "Authorization: Bearer mdp_your_token_here"
```

### 2. List Users / Members
```bash
curl -X GET "https://<api-host>/api/v1/users?page=1&pageSize=20" \
  -H "Authorization: Bearer mdp_your_token_here"
```

### 3. List or Assign Project Members
- **Get project members:**
  ```bash
  curl -X GET "https://<api-host>/api/v1/projects/<projectId>/members" \
    -H "Authorization: Bearer mdp_your_token_here"
  ```
- **Assign a member to a project:**
  ```bash
  curl -X POST "https://<api-host>/api/v1/projects/<projectId>/members" \
    -H "Authorization: Bearer mdp_your_token_here" \
    -H "Content-Type: application/json" \
    -d '{"userId":"<userId>","roleId":"<roleId>"}'
  ```

### 4. Create & Assign a Task (Issue)
- **Create an issue (optionally assigned to a user):**
  ```bash
  curl -X POST "https://<api-host>/api/v1/issues" \
    -H "Authorization: Bearer mdp_your_token_here" \
    -H "Content-Type: application/json" \
    -d '{
      "projectId": "<projectId>",
      "title": "Deploy admin-service v0.2.0",
      "description": "Triggered from external system",
      "priority": "High",
      "type": "Task",
      "assignedTo": "<assigneeUserId>"
    }'
  ```
- **Update / Reassign an existing issue:**
  ```bash
  curl -X PUT "https://<api-host>/api/v1/issues/<issueId>" \
    -H "Authorization: Bearer mdp_your_token_here" \
    -H "Content-Type: application/json" \
    -d '{
      "title": "Deploy admin-service v0.2.0",
      "description": "Updated assignee",
      "priority": "High",
      "type": "Task",
      "assignedTo": "<newAssigneeUserId>"
    }'
  ```

---

## Step 5: Revoke a Token

If an external system is decommissioned or a token is leaked, open **Account Settings -> API Tokens** and click **Revoke** next to that token (or call `DELETE /api/v1/tokens/{id}`). Access is blocked immediately.
