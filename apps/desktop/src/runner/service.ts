import { basename } from "node:path";
import {
  unlinkSync,
  openSync,
  closeSync,
  readFileSync,
  writeFileSync,
  statSync,
} from "node:fs";
import { z } from "zod";
import {
  AppError,
  methods,
  runRequestSchema,
  type Method,
  type Project,
  type Run,
} from "../shared/contracts";
import { dataDir, preparePaths, socketPath } from "./paths";
import { Store } from "./store";
import { Scheduler, health } from "./process";
import { checkHealth, fixHealth } from "./doctor";
import { canonicalProject, discover, validateRun } from "./workflows";
import { invalidateHealth } from "./executor/act";
import { imageCatalog } from "./images";
import { analyzeWorkflow } from "./workflow-analysis";
import { preflightRun } from "./preflight";
import { resolveExecution } from "./execution-config";
import { readEvents } from "./events";
import { browseFolders } from "./folders";
import {
  listCategoryGitAccess, listProjectGitAccess, getCategoryGitAccessToken, getProjectGitAccessToken, putCategoryGitAccess,
  putProjectGitAccess, addGitHost, removeGitHost, getLatestPipelines, listGitHosts, deleteCategoryGitAccess, deleteProjectGitAccess,
  listBranchPipelines, deleteBranch, deleteBranches, renameBranch,
  getBranchPipelineDetail, getBranchJobErrors, retryBranchJobs,
} from "./branch-pipelines";
import { getPullRequest, listPullRequests, submitPullRequestReview } from "./pull-requests";
import { claudeAnswer, claudeReview } from "./claude-review";
import {
  createJiraIssue, deleteJiraConfig, getJiraConfig, linkMemberJira, listJiraProjects,
  putJiraConfig, searchJiraUsers,
} from "./jira";
import { addMember, listMembers, removeMember } from "./team-members";
import {
  addDevPortalMember, checkDevPortalConnection, createDevPortalIssue, createDevPortalProject, deleteDevPortalConfig,
  getDevPortalConfig, linkDevPortalProject, listDevPortalMembers, listDevPortalProjects,
  listDevPortalRoles, listDevPortalTasks, listDevPortalUsers, publishDevPortalProject, putDevPortalConfig, unlinkDevPortalProject,
} from "./dev-portal";
import { askDevPortal } from "./dev-portal-ask";
import { downloadDevPortalBuild, listDevPortalBuilds } from "./dev-portal-builds";
import {
  addDevPortalTaskComment, createDevPortalGroup, createDevPortalSubGroup, deleteDevPortalGroup, deleteDevPortalProject,
  deleteDevPortalSubGroup, deleteDevPortalTask, getDevPortalProject, getDevPortalTask, inviteDevPortalMember,
  listDevPortalGroups, listDevPortalSubGroups, moveDevPortalProject, removeDevPortalMember, setDevPortalMemberRole,
  setDevPortalTaskStatus, updateDevPortalGroup, updateDevPortalProject, updateDevPortalSubGroup, updateDevPortalTask,
} from "./dev-portal-actions";
import { setLogin } from "./login";
import { listenLocal } from "./transport";
import { RemoteWatcher, remoteFetcher } from "./remote-watch";
import { AiToolkit } from "./ai-inventory";
import { collectActivity, generateReport, getReportTemplate, putReportTemplate } from "./activity-report";
// A reboot or crash leaves the lock behind, and the OS can hand its PID to an unrelated
// program, so a live PID only counts when it is really a runner.
export function isRunnerProcess(pid: number) {
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  if (process.platform === "win32") return true;
  // Also rejects a Linux zombie, which ps lists without its arguments.
  const ps = Bun.spawnSync(["ps", "-ww", "-p", String(pid), "-o", "command="]);
  return ps.exitCode !== 0 || /\sserve$/.test(ps.stdout.toString().trim());
}
export async function serve() {
  preparePaths();
  const lock = dataDir + "/runner.lock";
  let owned = false;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(lock, "wx", 0o600);
      writeFileSync(fd, String(process.pid));
      closeSync(fd);
      owned = true;
      break;
    } catch {
      const pid = Number(readFileSync(lock, "utf8"));
      // Another process can observe the lock between creation and PID write.
      if (!pid && Date.now() - statSync(lock).mtimeMs < 5000) return;
      if (pid && isRunnerProcess(pid)) return;
      try {
        unlinkSync(lock);
      } catch {}
    }
  }
  if (!owned)
    throw new AppError(
      "RUNNER_BUSY",
      "Another runner is starting. Retry shortly.",
    );
  try {
    unlinkSync(socketPath);
  } catch {}
  const store = new Store(dataDir);
  const scheduler = new Scheduler(store);
  const remoteWatcher = new RemoteWatcher(() => store.projects(), remoteFetcher(store));
  const aiToolkit = new AiToolkit();
  let server: Awaited<ReturnType<typeof listenLocal>>;
  let closing = false;
  async function shutdown() {
    if (closing) return;
    closing = true;
    remoteWatcher.stop();
    await scheduler.stop();
    await server.stop(true);
    store.close();
    try {
      unlinkSync(socketPath);
      unlinkSync(lock);
    } catch {}
  }
  async function dispatch(method: Method, raw: unknown, source: Run["source"]) {
    // Parsing is repeated per method to retain schema-inferred types.
    switch (method) {
      case "get_capabilities":
        return {
          apiVersion: 2,
          engineVersion: (await health(store)).act.message,
          features: [
            "execution-config",
            "events",
            "images",
            "caches",
            "vault",
            "preflight",
            "concurrency",
            "metrics",
            "app-store",
          ],
        };
      case "get_runner_snapshot":
        return store.db.transaction(() => ({
          runs: store.runs(),
          cursor: store.eventCursor(),
        }))();
      case "get_execution_config": {
        const { projectId } = methods.get_execution_config.parse(raw);
        const project = store.project(projectId);
        const request = runRequestSchema.parse({
          projectId,
          workflowPath: ".github/workflows/preview.yml",
          event: "push",
        });
        return {
          effective: resolveExecution(project, request, store.settings()),
          inherited: resolveExecution(
            { ...project, defaults: {} },
            request,
            store.settings(),
          ),
        };
      }
      case "read_events":
        return readEvents(store, methods.read_events.parse(raw));
      case "patch_settings": {
        const patch = methods.patch_settings.parse(raw);
        const previous = store.settings();
        const next = {
          ...previous,
          ...patch,
          executionDefaults: {
            ...previous.executionDefaults,
            ...patch.executionDefaults,
            runnerMappings: {
              ...previous.executionDefaults?.runnerMappings,
              ...patch.executionDefaults?.runnerMappings,
            },
          },
        };
        if (next.startAtLogin !== previous.startAtLogin)
          await setLogin(next.startAtLogin);
        const saved = store.saveSettings(next);
        void scheduler.pump();
        return saved;
      }
      case "preflight_run": {
        const p = methods.preflight_run.parse(raw);
        const report = await preflightRun(store, scheduler.images, p.request);
        try {
          const analysis = await analyzeWorkflow(
            store.project(p.request.projectId),
            p.request,
          );
          report.issues.push(
            ...(await scheduler.caches.inspect(
              store.project(p.request.projectId),
              analysis.actions,
              report.snapshot,
            )),
          );
          report.ready = !report.issues.some((i) => i.severity === "error");
        } catch {}
        try {
          await scheduler.secrets.selected(
            p.request.projectId,
            report.snapshot.secretNames,
          );
        } catch (e) {
          report.issues.push({
            code: e instanceof AppError ? e.code : "VAULT_UNAVAILABLE",
            message:
              e instanceof AppError
                ? e.message
                : "The vault could not be checked.",
            severity: "error",
            recoverable: true,
          });
          report.ready = false;
        }
        return report;
      }
      case "list_runner_images": {
        const p = methods.list_runner_images.parse(raw),
          catalog = imageCatalog();
        if (p.projectId) {
          const project = store.project(p.projectId);
          for (const [label, reference] of Object.entries(
            project.defaults.execution?.runnerMappings || {},
          ))
            catalog.push({
              label,
              reference,
              tier: "custom" as "medium",
              legacy: false,
            });
        }
        return catalog;
      }
      case "inspect_image": {
        const p = methods.inspect_image.parse(raw);
        return scheduler.images.resolve(
          p.reference,
          await scheduler.images.platform(p.architecture),
          "if-missing",
          false,
        );
      }
      case "pull_image": {
        const p = methods.pull_image.parse(raw);
        return scheduler.images.pull(
          p.reference,
          await scheduler.images.platform(p.architecture),
        );
      }
      case "cancel_image_pull":
        return scheduler.images.cancel(
          methods.cancel_image_pull.parse(raw).operationId,
        );
      case "list_image_operations":
        return scheduler.images.list();
      case "list_caches":
        return scheduler.caches.list(methods.list_caches.parse(raw).projectId);
      case "clear_cache":
        return scheduler.caches.clear(methods.clear_cache.parse(raw).cacheId);
      case "refresh_project_cache":
        return scheduler.caches.refresh(
          methods.refresh_project_cache.parse(raw).projectId,
        );
      case "list_project_secrets":
        return scheduler.secrets.list(
          methods.list_project_secrets.parse(raw).projectId,
        );
      case "put_project_secret": {
        const p = methods.put_project_secret.parse(raw);
        return scheduler.secrets.put(p.projectId, p.name, p.value, p.granted);
      }
      case "delete_project_secret": {
        const p = methods.delete_project_secret.parse(raw);
        return scheduler.secrets.delete(p.projectId, p.name);
      }
      case "preview_import": {
        const p = methods.preview_import.parse(raw);
        return scheduler.secrets.preview(p.projectId, p.path, p.target);
      }
      case "import_project_configuration": {
        const p = methods.import_project_configuration.parse(raw);
        return scheduler.secrets.import(
          p.projectId,
          p.path,
          p.target,
          p.names,
          p.overwrite,
        );
      }
      case "supply_run_secrets": {
        const p = methods.supply_run_secrets.parse(raw),
          run = store.run(p.runId);
        if (run.state !== "queued")
          throw new AppError(
            "RUN_NOT_QUEUED",
            "Only queued runs accept replacement secret input.",
          );
        if (
          JSON.stringify(Object.keys(p.values).sort()) !==
          JSON.stringify([...(run.ephemeralSecretNames || [])].sort())
        )
          throw new AppError(
            "SECRET_NAMES",
            "Resupply exactly the secret names required by this run.",
          );
        scheduler.secrets.ephemeral.set(run.id, p.values);
        store.putRun({
          ...run,
          needsSecretInput: false,
          queueReason: undefined,
          overrideFingerprint: await scheduler.secrets.fingerprint(p.values),
        });
        void scheduler.pump();
        return null;
      }
      case "get_run_metrics": {
        const p = methods.get_run_metrics.parse(raw);
        store.run(p.runId);
        const rows = store.db
          .query(
            "SELECT cursor,data FROM metrics WHERE run_id=? AND cursor>? ORDER BY cursor LIMIT ?",
          )
          .all(p.runId, p.cursor, p.limit) as {
          cursor: number;
          data: string;
        }[];
        return {
          entries: rows.map((r) => ({
            ...JSON.parse(r.data),
            cursor: r.cursor,
          })),
          nextCursor: rows.at(-1)?.cursor ?? p.cursor,
        };
      }
      case "list_projects":
        methods[method].parse(raw);
        return store.projects();
      case "add_project": {
        const p = methods[method].parse(raw);
        const path = await canonicalProject(p.path);
        const existing = store.projects().find((p) => p.path === path);
        return (
          existing ||
          store.putProject({
            id: crypto.randomUUID(),
            path,
            name: basename(path),
            defaults: {},
            category: p.category,
          })
        );
      }
      case "add_projects_batch": {
        const input = methods[method].parse(raw);
        const added: Project[] = [];
        for (const item of input.projects) {
          try {
            const path = await canonicalProject(item.path);
            let proj = store.projects().find((p) => p.path === path);
            if (!proj) {
              proj = store.putProject({
                id: crypto.randomUUID(),
                path,
                name: item.name || basename(path),
                defaults: {},
                category: item.category || input.category,
              });
            } else if (item.category || input.category) {
              proj = store.putProject({
                ...proj,
                category: item.category || input.category,
              });
            }
            added.push(proj);
          } catch {}
        }
        return added;
      }
      case "remove_project": {
        const p = methods[method].parse(raw);
        store.removeProject(p.projectId);
        return null;
      }
      case "remove_category": {
        const p = methods[method].parse(raw);
        return store.removeCategory(p.category);
      }
      case "save_defaults": {
        const p = methods[method].parse(raw);
        return store.putProject({
          ...store.project(p.projectId),
          defaults: {
            ...store.project(p.projectId).defaults,
            ...p.defaults,
            execution:
              p.defaults.execution ??
              store.project(p.projectId).defaults.execution,
            workflowImages:
              p.defaults.workflowImages ??
              store.project(p.projectId).defaults.workflowImages,
          },
        });
      }
      case "list_workflows": {
        const p = methods[method].parse(raw);
        return discover(store.project(p.projectId));
      }
      case "get_latest_pipelines": {
        const p = methods.get_latest_pipelines.parse(raw);
        return getLatestPipelines(store, store.project(p.projectId));
      }
      case "list_git_hosts":
        return listGitHosts(store);
      case "add_git_host": {
        const p = methods.add_git_host.parse(raw);
        return addGitHost(store, p.host);
      }
      case "remove_git_host": {
        const p = methods.remove_git_host.parse(raw);
        return removeGitHost(store, p.host);
      }
      case "list_category_git_access": {
        const p = methods.list_category_git_access.parse(raw);
        return listCategoryGitAccess(store, p.category);
      }
      case "list_project_git_access": {
        const p = methods.list_project_git_access.parse(raw);
        return listProjectGitAccess(store, p.projectId);
      }
      case "get_category_git_access_token": {
        const p = methods.get_category_git_access_token.parse(raw);
        return getCategoryGitAccessToken(store, p.category, p.provider);
      }
      case "get_project_git_access_token": {
        const p = methods.get_project_git_access_token.parse(raw);
        return getProjectGitAccessToken(store, p.projectId, p.provider);
      }
      case "put_category_git_access": {
        const p = methods.put_category_git_access.parse(raw);
        return putCategoryGitAccess(store, p.category, p.provider, p.token);
      }
      case "put_project_git_access": {
        const p = methods.put_project_git_access.parse(raw);
        return putProjectGitAccess(store, p.projectId, p.provider, p.token);
      }
      case "delete_category_git_access": {
        const p = methods.delete_category_git_access.parse(raw);
        return deleteCategoryGitAccess(store, p.category, p.provider);
      }
      case "delete_project_git_access": {
        const p = methods.delete_project_git_access.parse(raw);
        return deleteProjectGitAccess(store, p.projectId, p.provider);
      }
      case "list_members": {
        const p = methods.list_members.parse(raw);
        return listMembers(store, p);
      }
      case "get_dev_portal_config":
        return getDevPortalConfig(store);
      case "put_dev_portal_config":
        return putDevPortalConfig(store, methods.put_dev_portal_config.parse(raw));
      case "delete_dev_portal_config":
        return deleteDevPortalConfig(store);
      case "check_dev_portal_connection":
        return checkDevPortalConnection(store);
      case "list_dev_portal_projects":
        return listDevPortalProjects(store);
      case "list_dev_portal_builds":
        return listDevPortalBuilds(store);
      case "download_dev_portal_build":
        return downloadDevPortalBuild(store, methods.download_dev_portal_build.parse(raw).id);
      case "create_dev_portal_project": {
        const { name, ...extra } = methods.create_dev_portal_project.parse(raw);
        return createDevPortalProject(store, name, extra);
      }
      case "link_dev_portal_project": {
        const p = methods.link_dev_portal_project.parse(raw);
        return linkDevPortalProject(store, p.projectId, p.remoteId);
      }
      case "unlink_dev_portal_project":
        return unlinkDevPortalProject(store, methods.unlink_dev_portal_project.parse(raw).projectId);
      case "list_dev_portal_users":
        return listDevPortalUsers(store);
      case "list_dev_portal_roles":
        return listDevPortalRoles(store);
      case "list_dev_portal_members": {
        const p = methods.list_dev_portal_members.parse(raw);
        return listDevPortalMembers(store, p.projectId ?? { remoteId: p.remoteId! });
      }
      case "add_dev_portal_member": {
        const p = methods.add_dev_portal_member.parse(raw);
        return addDevPortalMember(store, p.projectId ?? { remoteId: p.remoteId! }, p.userId, p.roleId);
      }
      case "list_dev_portal_tasks":
        return listDevPortalTasks(store, methods.list_dev_portal_tasks.parse(raw).remoteId);
      case "publish_dev_portal_project":
        return publishDevPortalProject(store, methods.publish_dev_portal_project.parse(raw).projectId);
      case "get_dev_portal_project":
        return getDevPortalProject(store, methods.get_dev_portal_project.parse(raw).remoteId);
      case "update_dev_portal_project": {
        const { remoteId, ...edit } = methods.update_dev_portal_project.parse(raw);
        return updateDevPortalProject(store, remoteId, edit);
      }
      case "delete_dev_portal_project":
        return deleteDevPortalProject(store, methods.delete_dev_portal_project.parse(raw).remoteId);
      case "move_dev_portal_project": {
        const { remoteId, ...to } = methods.move_dev_portal_project.parse(raw);
        return moveDevPortalProject(store, remoteId, to);
      }
      case "remove_dev_portal_member": {
        const p = methods.remove_dev_portal_member.parse(raw);
        return removeDevPortalMember(store, p.projectId ?? { remoteId: p.remoteId! }, p.userId);
      }
      case "set_dev_portal_member_role": {
        const p = methods.set_dev_portal_member_role.parse(raw);
        return setDevPortalMemberRole(store, p.projectId ?? { remoteId: p.remoteId! }, p.userId, p.roleId);
      }
      case "invite_dev_portal_member": {
        const p = methods.invite_dev_portal_member.parse(raw);
        return inviteDevPortalMember(store, p.projectId ?? { remoteId: p.remoteId! }, p.email, p.roleId);
      }
      case "list_dev_portal_groups":
        return listDevPortalGroups(store);
      case "create_dev_portal_group":
        return createDevPortalGroup(store, methods.create_dev_portal_group.parse(raw));
      case "update_dev_portal_group": {
        const { id, ...edit } = methods.update_dev_portal_group.parse(raw);
        return updateDevPortalGroup(store, id, edit);
      }
      case "delete_dev_portal_group":
        return deleteDevPortalGroup(store, methods.delete_dev_portal_group.parse(raw).id);
      case "list_dev_portal_subgroups":
        return listDevPortalSubGroups(store, methods.list_dev_portal_subgroups.parse(raw).groupId);
      case "create_dev_portal_subgroup":
        return createDevPortalSubGroup(store, methods.create_dev_portal_subgroup.parse(raw));
      case "update_dev_portal_subgroup": {
        const { id, ...edit } = methods.update_dev_portal_subgroup.parse(raw);
        return updateDevPortalSubGroup(store, id, edit);
      }
      case "delete_dev_portal_subgroup":
        return deleteDevPortalSubGroup(store, methods.delete_dev_portal_subgroup.parse(raw).id);
      case "get_dev_portal_task":
        return getDevPortalTask(store, methods.get_dev_portal_task.parse(raw).id);
      case "update_dev_portal_task": {
        const { id, ...edit } = methods.update_dev_portal_task.parse(raw);
        return updateDevPortalTask(store, id, edit);
      }
      case "set_dev_portal_task_status": {
        const p = methods.set_dev_portal_task_status.parse(raw);
        return setDevPortalTaskStatus(store, p.id, p.status, p.reason);
      }
      case "add_dev_portal_task_comment": {
        const p = methods.add_dev_portal_task_comment.parse(raw);
        return addDevPortalTaskComment(store, p.id, p.content);
      }
      case "delete_dev_portal_task":
        return deleteDevPortalTask(store, methods.delete_dev_portal_task.parse(raw).id);
      case "ask_dev_portal":
        return askDevPortal(store, methods.ask_dev_portal.parse(raw));
      case "create_dev_portal_issue": {
        const p = methods.create_dev_portal_issue.parse(raw);
        return createDevPortalIssue(store, p.remoteId ? { remoteId: p.remoteId } : p.projectId!, p);
      }
      case "add_member": {
        const p = methods.add_member.parse(raw);
        return addMember(store, p, p.name, p.email, p.login);
      }
      case "remove_member": {
        const p = methods.remove_member.parse(raw);
        return removeMember(store, p, p.email);
      }
      case "search_jira_users": {
        const p = methods.search_jira_users.parse(raw);
        return searchJiraUsers(store, p.jiraProject, p.query);
      }
      case "link_member_jira": {
        const p = methods.link_member_jira.parse(raw);
        return linkMemberJira(store, store.project(p.projectId), p.email, p.accountId, p.displayName);
      }
      case "get_jira_config":
        return getJiraConfig(store);
      case "put_jira_config": {
        const p = methods.put_jira_config.parse(raw);
        return putJiraConfig(store, p);
      }
      case "delete_jira_config":
        return deleteJiraConfig(store);
      case "list_jira_projects":
        return listJiraProjects(store);
      case "create_jira_issue": {
        const p = methods.create_jira_issue.parse(raw);
        return createJiraIssue(store, store.project(p.projectId), p);
      }
      case "list_branch_pipelines": {
        const p = methods.list_branch_pipelines.parse(raw);
        return listBranchPipelines(store, store.project(p.projectId));
      }
      case "delete_branch": {
        const p = methods.delete_branch.parse(raw);
        return deleteBranch(store, store.project(p.projectId), p.branch);
      }
      case "delete_branches": {
        const p = methods.delete_branches.parse(raw);
        return deleteBranches(store, store.project(p.projectId), p.branches);
      }
      case "rename_branch": {
        const p = methods.rename_branch.parse(raw);
        return renameBranch(store, store.project(p.projectId), p.oldBranch, p.newBranch);
      }
      case "get_branch_pipeline_detail": {
        const p = methods.get_branch_pipeline_detail.parse(raw);
        return getBranchPipelineDetail(store, store.project(p.projectId), p.pipelineId);
      }
      case "get_branch_job_errors": {
        const p = methods.get_branch_job_errors.parse(raw);
        return getBranchJobErrors(store, store.project(p.projectId), p.jobId);
      }
      case "retry_branch_jobs": {
        const p = methods.retry_branch_jobs.parse(raw);
        return retryBranchJobs(store, store.project(p.projectId), p.pipelineId, p.jobId, p.play);
      }
      case "list_pull_requests": {
        const p = methods.list_pull_requests.parse(raw);
        return listPullRequests(store, store.project(p.projectId));
      }
      case "collect_activity":
        return collectActivity(store, methods.collect_activity.parse(raw));
      case "get_report_template":
        methods.get_report_template.parse(raw);
        return getReportTemplate(store);
      case "put_report_template":
        return putReportTemplate(store, methods.put_report_template.parse(raw).template);
      case "generate_report":
        return generateReport(store, methods.generate_report.parse(raw));
      case "scan_ai_inventory":
        methods.scan_ai_inventory.parse(raw);
        return aiToolkit.scan();
      case "scan_ai_usage":
        methods.scan_ai_usage.parse(raw);
        return aiToolkit.scanUsage();
      case "install_ai_skills": {
        const p = methods.install_ai_skills.parse(raw);
        if (!p.dryRun && source === "mcp")
          throw new AppError("AI_REMOVAL_NEEDS_PERSON", "Agents cannot install skills. Preview the install and ask the user to confirm it in Act Dock.");
        return aiToolkit.install(p.ids, p.targets, p.mode, p.dryRun);
      }
      case "repair_ai_links": {
        const p = methods.repair_ai_links.parse(raw);
        if (!p.dryRun && source === "mcp")
          throw new AppError("AI_REMOVAL_NEEDS_PERSON", "Agents cannot change links. Preview the repair and ask the user to confirm it in Act Dock.");
        return aiToolkit.repair(p.ids, p.dryRun);
      }
      case "remove_ai_items": {
        const p = methods.remove_ai_items.parse(raw);
        // Like approving a pull request, deleting files is a person's call: agents may only preview.
        if (!p.dryRun && source === "mcp")
          throw new AppError("AI_REMOVAL_NEEDS_PERSON", "Agents cannot remove files. Preview the removal and ask the user to confirm it in Act Dock.");
        return aiToolkit.remove(p.ids, p.dryRun);
      }
      case "get_remote_snapshot": {
        const p = methods.get_remote_snapshot.parse(raw);
        return remoteWatcher.wait(p.since, p.waitMs);
      }
      case "refresh_remote":
        methods.refresh_remote.parse(raw);
        return remoteWatcher.refreshNow();
      case "get_pull_request": {
        const p = methods.get_pull_request.parse(raw);
        return getPullRequest(store, store.project(p.projectId), p.number);
      }
      case "submit_pull_request_review": {
        const p = methods.submit_pull_request_review.parse(raw);
        return submitPullRequestReview(store, store.project(p.projectId), p, source);
      }
      case "review_pull_request_with_claude": {
        const p = methods.review_pull_request_with_claude.parse(raw);
        return claudeReview(await getPullRequest(store, store.project(p.projectId), p.number));
      }
      case "ask_claude_about_pull_request": {
        const p = methods.ask_claude_about_pull_request.parse(raw);
        return claudeAnswer(await getPullRequest(store, store.project(p.projectId), p.number), p.question, p.history);
      }
      case "run_pipeline": {
        const { secretOverrides, ...p } = methods.run_pipeline.parse(raw);
        const fingerprint =
          secretOverrides && Object.keys(secretOverrides).length
            ? await scheduler.secrets.fingerprint(secretOverrides)
            : undefined;
        if (p.idempotencyKey && store.idempotent(p.idempotencyKey))
          return scheduler.enqueue(p, source, secretOverrides, fingerprint);
        const project = store.project(p.projectId),
          snapshot = resolveExecution(project, p, store.settings());
        await validateRun(project, { ...p, execution: snapshot.options });
        return scheduler.enqueue(p, source, secretOverrides, fingerprint);
      }
      case "browse_folders":
        return browseFolders(methods[method].parse(raw));
      case "get_run_history":
        return store.history(methods[method].parse(raw));
      case "list_runs": {
        const p = methods[method].parse(raw);
        return store.listRuns(p, p.cursor, p.limit);
      }
      case "get_run":
        return store.run(methods[method].parse(raw).runId);
      case "get_run_logs": {
        const p = methods[method].parse(raw);
        return scheduler.logs(p.runId, p.cursor, p.limit);
      }
      case "cancel_run":
        return scheduler.cancel(methods[method].parse(raw).runId);
      case "get_settings":
        return store.settings();
      case "update_settings": {
        const p = methods[method].parse({
          ...store.settings(),
          ...(raw as object),
        });
        if (p.startAtLogin !== store.settings().startAtLogin)
          await setLogin(p.startAtLogin);
        return store.saveSettings(p);
      }
      case "health":
        return health(store);
      case "check_health":
        return checkHealth(store, { images: scheduler.images });
      case "fix_health": {
        const { action } = methods.fix_health.parse(raw);
        invalidateHealth(store);
        if (action === "cleanup_resources") {
          void scheduler.pump();
          return { message: "Retrying verified resource cleanup" };
        }
        if (action === "pull_image") {
          const reference =
            store.settings().executionDefaults?.runnerMappings?.[
              "ubuntu-latest"
            ] || "catthehacker/ubuntu:act-24.04";
          scheduler.images.pull(
            reference,
            await scheduler.images.platform("auto"),
          );
          return { message: "Downloading " + reference };
        }
        const result = await fixHealth(store, action);
        void scheduler.pump();
        return result;
      }
      case "stop":
        setTimeout(() => void shutdown(), 50);
        return null;
    }
  }
  server = await listenLocal(async (requestBody) => {
    try {
      const body = z
        .object({
          method: z.enum(Object.keys(methods) as [Method, ...Method[]]),
          params: z.unknown().default({}),
          source: z.enum(["desktop", "cli", "mcp"]).default("cli"),
        })
        .parse(requestBody);
      const data = await dispatch(body.method, body.params, body.source);
      return Response.json({ ok: true, data });
    } catch (e) {
      console.error("[runner-dispatch-error]", e);
      return Response.json(
        {
          ok: false,
          error: {
            code:
              e instanceof AppError || (e as any)?.name === "AppError"
                ? (e as any).code
                : e instanceof z.ZodError
                  ? "VALIDATION_ERROR"
                  : (e as NodeJS.ErrnoException).code || "INTERNAL_ERROR",
            message:
              (e as any)?.message ||
              (e instanceof AppError || (e as any)?.name === "AppError"
                ? (e as any).message
                : String(e)),
          },
        },
        { status: 400 },
      );
    }
  });
  process.once("SIGTERM", () => void shutdown());
  process.once("SIGINT", () => void shutdown());
  void scheduler.pump();
  return { store, scheduler, shutdown };
}
