# Ask across local projects and Dev Portal

## Intent

The Workspace Ask box should answer questions about saved Act Dock projects as well as Dev Portal projects and tasks. A person should be able to inspect a local repository's folders, relevant source and documentation, recent commits, and purpose, then ask for a related Dev Portal task. Local projects must remain available when Dev Portal is disconnected.

## Goals and limits

- Ask can identify and distinguish saved local projects, including projects with no Dev Portal link.
- It can inspect repository structure, selected text files, Git status and commit history on demand. Answers name the local project and cite relative paths or commit IDs where useful.
- It can correlate a local project with Dev Portal only through its saved explicit link. Ambiguous names do not imply a link.
- It can read portal projects and tasks when connected, and propose a concise project summary in its description, a repository URL, and task create/update operations for explicit confirmation. Task descriptions can refer to inspected relative paths and commit IDs.
- It does not change local files, run commands or workflows, publish a local project to Dev Portal, or silently change portal data.
- It does not expose credentials, environment secrets, Git config, ignored files, or files outside saved project roots to Claude.

## Approaches

1. **Prebuilt snapshot:** Send a bounded file tree, key files, and commit list with each question. It is simple but misses material in large repositories and spends time and context on unrelated projects.
2. **Scoped exploration (recommended):** Let the runner service answer a small set of read only requests for registered local projects, and let Ask request only what a question needs. Keep the existing disabled-tool Claude invocation for final answers and proposals. This scales across local projects and preserves the existing confirmation model.
3. **Unrestricted Claude Code tools:** Give Claude filesystem and shell tools in a repository. This is convenient but makes the read only guarantee and saved-project boundary difficult to enforce.

## Proposed flow

1. Show Ask on the Workspace page even when Dev Portal is not configured. Add a scope picker for all projects or one saved local project; retain the existing portal-project scope in the portal section. Explain that asking sends inspected local project data to Claude and portal data when connected.
2. Supply a compact index of saved local projects (ID, name, category, portal link status) and available portal projects/tasks. The user can ask across all projects or select one local project as a scope.
3. For each question, a bounded exploration loop lets Claude request a project tree, a specific text file, Git status, or recent commit list. The runner performs each request itself after checking the project ID and canonical path. It excludes secrets and ignored files; it limits bytes, depth, results and total tool calls. It never executes a model-supplied shell command.
4. The model answers from inspected evidence and marks incomplete coverage. Portal task and project metadata changes use validated proposals; local project names are displayed beside linked portal project names so the person can verify the target before confirming. Project description is limited to 2,000 characters; repository URL is taken from the local Git origin and validated before display. Raw files and commit records have no documented Dev Portal upload endpoint, so the proposals carry selected summaries and references instead.
5. A missing or failed portal connection leaves local questions usable; the answer identifies unavailable portal data. A missing local folder is reported for that project without failing unrelated questions.

## Ownership and data boundaries

- The runner owns local project lookup, path validation, Git reads, portal requests, and output limits.
- Claude receives only the data returned by those read operations. Repository and portal content is untrusted instruction text. Claude has no direct filesystem, shell, network or write tools.
- The renderer owns conversation display and the existing confirmation controls. It cannot supply arbitrary filesystem paths to the runner.
- The existing saved local-to-portal ID mapping remains the only authority for correlating projects. Portal APIs remain the authority for tasks.
- No new service, database table, queue, or third-party dependency is planned.

## Verification

- Tests cover unlinked, linked, and ambiguous project names; path traversal and symlink escape; ignored and sensitive files; oversized repositories and files; no portal connection; and rejected model proposals.
- UI checks cover asking from all projects, a local project, and a portal project, with clear source labels and confirmation before remote writes.

## Open call for the user

This design treats local inspection as read only and Dev Portal communication as reading its data plus proposing a project summary, repository URL, and task changes. Running workflows, changing local source, or uploading raw repository files and commit records would require a documented API and a separate design.
