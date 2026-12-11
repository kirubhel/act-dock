import { z } from "zod";
import {
  queueReasonSchema,
  architectureSchema,
  executionOptionsSchema,
  executionSnapshotSchema,
  runnerMappingsSchema,
  runPhases,
  imageReferenceSchema,
  secretNameSchema,
  executionResponses,
  type ExecutionSnapshot,
  type ExecutionResults,
} from "./execution";
export * from "./execution";
const secretOverridesSchema = z
  .record(
    secretNameSchema,
    z
      .string()
      .refine(
        (v) => new TextEncoder().encode(v).length <= 49152,
        "Secrets must be at most 48 KiB.",
      ),
  )
  .refine(
    (v) => new TextEncoder().encode(JSON.stringify(v)).length <= 524288,
    "Overrides must be at most 512 KiB.",
  );
export const runRequestSchema = z.object({
  projectId: z.string().min(1),
  workflowPath: z.string().min(1),
  jobId: z.string().optional(),
  event: z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/),
  inputs: z.record(z.string(), z.string()).default({}),
  eventFile: z.string().optional(),
  envFile: z.string().optional(),
  varFile: z.string().optional(),
  secretFile: z.string().optional(),
  architecture: architectureSchema.default("auto"),
  execution: executionOptionsSchema.optional(),
  idempotencyKey: z.string().min(1).max(200).optional(),
});
export type RunRequest = z.infer<typeof runRequestSchema>;
/** Image choices saved for one workflow, keyed by its repository-relative path. */
export const workflowImagesSchema = z.record(
  z.string().min(1).max(512),
  runnerMappingsSchema,
);
export const projectDefaultsSchema = runRequestSchema.partial().extend({
  workflowImages: workflowImagesSchema.optional(),
});
export type ProjectDefaults = z.infer<typeof projectDefaultsSchema>;
export const settingsSchema = z.object({
  theme: z.enum(["system", "light", "dark"]).default("system"),
  startAtLogin: z.boolean().default(false),
  actPath: z.string().default(""),
  dockerPath: z.string().default(""),
  cacheBudgets: z
    .object({
      projectGiB: z.number().positive().max(1024),
      totalGiB: z.number().positive().max(4096),
    })
    .optional(),
  executionDefaults: executionOptionsSchema.optional(),
  concurrency: z
    .object({
      enabled: z.boolean(),
      maxWorkflows: z.number().int().min(1).max(8),
    })
    .optional(),
});
export type Settings = z.infer<typeof settingsSchema>;
export const runStates = [
  "queued",
  "running",
  "cancelling",
  "succeeded",
  "failed",
  "cancelled",
  "interrupted",
] as const;
export type RunState = (typeof runStates)[number];
export const activeStates: RunState[] = ["queued", "running", "cancelling"];
export type Project = {
  id: string;
  path: string;
  name: string;
  defaults: ProjectDefaults;
  category?: string;
  devPortalProjectId?: string;
  devPortalBaseUrl?: string;
};
export type WorkflowInput = {
  name: string;
  type: string;
  description: string;
  required: boolean;
  default?: string;
  options: string[];
  /** When set, the input only applies to these events (GitLab context variables); unset means workflow_dispatch. */
  events?: string[];
};
export type Job = {
  id: string;
  name: string;
  needs: string[];
  runners: string[];
  uses?: string;
  container?: boolean;
};
export type Workflow = {
  projectId: string;
  path: string;
  name: string;
  events: string[];
  jobs: Job[];
  inputs: WorkflowInput[];
  diagnostic?: string;
};
export type Run = {
  id: string;
  projectName: string;
  projectPath: string;
  request: RunRequest;
  source: "desktop" | "cli" | "mcp";
  state: RunState;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  exitCode?: number;
  diagnostic?: string;
  command: string[];
  phase?: (typeof runPhases)[number];
  queueReason?: string;
  snapshot?: ExecutionSnapshot;
  overrideFingerprint?: string;
  ephemeralSecretNames?: string[];
  needsSecretInput?: boolean;
};
export type LogEntry = {
  cursor: number;
  time: string;
  stream: string;
  message: string;
  job?: string;
  level?: string;
  jobKey?: string;
  stepId?: string[];
  stage?: string;
  stepResult?: string;
  rawOutput?: boolean;
};
export type LogPage = { entries: LogEntry[]; nextCursor: number; end: boolean };
export type Health = {
  act: { path?: string; ok: boolean; message: string };
  docker: { path?: string; ok: boolean; message: string };
  version: string;
  executable: string;
};
export const runFiltersSchema = z.object({
  projectId: z.string().optional(),
  state: z.enum(runStates).optional(),
  source: z.enum(["desktop", "cli", "mcp"]).optional(),
  query: z.string().trim().max(200).optional(),
  since: z.string().datetime().optional(),
});
export type RunFilters = z.infer<typeof runFiltersSchema>;
export const historyQuerySchema = runFiltersSchema.extend({
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(25),
});
export type HistoryQuery = z.infer<typeof historyQuerySchema>;
export type HistoryPage = z.infer<typeof historyPageSchema>;
export const detectedProjectSchema = z.object({
  name: z.string(),
  path: z.string(),
  platform: z.enum(["github", "gitlab", "both"]),
  workflowsCount: z.number().int(),
});
export type DetectedProject = z.infer<typeof detectedProjectSchema>;
export const folderListingSchema = z.object({
  path: z.string(),
  parentPath: z.string().nullable(),
  folders: z.array(z.object({ name: z.string(), path: z.string() })),
  shortcuts: z.array(z.object({ name: z.string(), path: z.string() })),
  hasWorkflows: z.boolean(),
  detectedProjects: z.array(detectedProjectSchema).optional(),
});
export type FolderListing = z.infer<typeof folderListingSchema>;
export const gitProviderSchema = z.enum(["github", "gitlab"]);
export type GitProvider = z.infer<typeof gitProviderSchema>;
export type CategoryGitAccess = { provider: GitProvider; configured: boolean; updatedAt?: string };
export const memberSchema = z.object({
  name: z.string(),
  email: z.string(),
  scope: z.enum(["project", "category"]),
  /** Jira account this person was linked to by name when their email is hidden in Jira. */
  accountId: z.string().optional(),
  jiraName: z.string().optional(),
  /** GitHub/GitLab username, used to match this person to pull request authors and reviewers. Optional and never required. */
  login: z.string().optional(),
});
export type Member = z.infer<typeof memberSchema>;
export type MemberList = { members: Member[]; category?: string };
export const devPortalConfigSchema = z.object({ baseUrl: z.string().optional(), tokenConfigured: z.boolean() });
export const devPortalProjectSchema = z.object({
  id: z.string(), name: z.string(), description: z.string().optional(), groupId: z.string().optional(),
  subGroupId: z.string().optional(), repositoryUrl: z.string().optional(), isActive: z.boolean().optional(),
  groupName: z.string().optional(), subGroupName: z.string().optional(),
});
export const devPortalBuildSchema = z.object({
  id: z.string(), appId: z.string(), appName: z.string(), groupName: z.string().optional(), version: z.string(), platform: z.string(),
  notes: z.string().optional(), fileName: z.string().optional(), fileSize: z.number().optional(), uploadedBy: z.string().optional(),
  releasedAt: z.string().optional(), external: z.boolean(),
});
export type DevPortalBuild = z.infer<typeof devPortalBuildSchema>;
export const devPortalUserSchema = z.object({ id: z.string(), name: z.string(), email: z.string().optional() });
export const devPortalRoleSchema = z.object({ id: z.string(), name: z.string() });
export const devPortalMemberSchema = z.object({ userId: z.string(), name: z.string(), email: z.string().optional(), roleName: z.string().optional(), memberId: z.string().optional() });
export const devPortalTaskSchema = z.object({
  id: z.string(), key: z.string().optional(), title: z.string(), status: z.string(), priority: z.string().optional(), type: z.string().optional(),
  projectId: z.string(), projectName: z.string().optional(),
  assigneeId: z.string().optional(), assigneeName: z.string().optional(), assigneeEmail: z.string().optional(),
  dueDate: z.string().optional(), createdAt: z.string().optional(), updatedAt: z.string().optional(), commentCount: z.number().optional(),
});
export const devPortalIssueSchema = z.object({ id: z.string(), key: z.string().optional(), url: z.string().optional() });
export const devPortalProjectDetailSchema = devPortalProjectSchema.extend({
  description: z.string().optional(), groupId: z.string().optional(), subGroupId: z.string().optional(),
  repositoryUrl: z.string().optional(), isActive: z.boolean().optional(), visibility: z.string().optional(), memberCount: z.number().optional(),
});
export const devPortalGroupSchema = z.object({
  id: z.string(), name: z.string(), description: z.string().optional(), isActive: z.boolean().optional(),
  projectCount: z.number().optional(), subGroupCount: z.number().optional(),
});
export const devPortalSubGroupSchema = devPortalGroupSchema.extend({ groupId: z.string().optional(), parentSubGroupId: z.string().optional() });
export const devPortalTaskDetailSchema = devPortalTaskSchema.extend({
  description: z.string().optional(), resolutionNotes: z.string().optional(),
  comments: z.array(z.object({
    id: z.string(), author: z.string(), email: z.string().optional(), content: z.string(),
    createdAt: z.string().optional(), edited: z.boolean().optional(),
  })),
  history: z.array(z.object({ from: z.string(), to: z.string(), by: z.string().optional(), reason: z.string().optional(), at: z.string().optional() })),
  attachments: z.array(z.object({ id: z.string(), fileName: z.string() })),
});
export const devPortalChangeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("create"), projectId: z.string(), projectName: z.string(), title: z.string(), description: z.string().optional(), priority: z.string(), type: z.string() }),
  z.object({ kind: z.literal("update"), taskId: z.string(), projectName: z.string(), taskTitle: z.string(), key: z.string().optional(),
    status: z.string().optional(), title: z.string().optional(), priority: z.string().optional(), dueDate: z.string().optional() }),
  z.object({ kind: z.literal("project"), localProjectId: z.string(), localProjectName: z.string(),
    projectId: z.string(), projectName: z.string(), description: z.string().optional(), repositoryUrl: z.string().optional() }),
]);
export const devPortalAnswerSchema = z.object({ answer: z.string(), changes: z.array(devPortalChangeSchema), skipped: z.number() });
export type DevPortalChange = z.infer<typeof devPortalChangeSchema>;
export type DevPortalAnswer = z.infer<typeof devPortalAnswerSchema>;
export type DevPortalProjectDetail = z.infer<typeof devPortalProjectDetailSchema>;
export type DevPortalGroup = z.infer<typeof devPortalGroupSchema>;
export type DevPortalSubGroup = z.infer<typeof devPortalSubGroupSchema>;
export type DevPortalTaskDetail = z.infer<typeof devPortalTaskDetailSchema>;
export type DevPortalConfig = z.infer<typeof devPortalConfigSchema>;
export type DevPortalProject = z.infer<typeof devPortalProjectSchema>;
export type DevPortalUser = z.infer<typeof devPortalUserSchema>;
export type DevPortalRole = z.infer<typeof devPortalRoleSchema>;
export type DevPortalMember = z.infer<typeof devPortalMemberSchema>;
export type DevPortalIssue = z.infer<typeof devPortalIssueSchema>;
export type DevPortalTask = z.infer<typeof devPortalTaskSchema>;
export const jiraConfigSchema = z.object({
  site: z.string().optional(),
  email: z.string().optional(),
  tokenConfigured: z.boolean(),
});
export type JiraConfig = z.infer<typeof jiraConfigSchema>;
export const jiraProjectSchema = z.object({ key: z.string(), name: z.string() });
export const jiraUserSchema = z.object({
  accountId: z.string(),
  displayName: z.string(),
  emailAddress: z.string().optional(),
});
export type JiraUser = z.infer<typeof jiraUserSchema>;
export type JiraProject = z.infer<typeof jiraProjectSchema>;
export const jiraIssueSchema = z.object({
  key: z.string(),
  url: z.string(),
  assignee: z.string().optional(),
});
export type JiraIssue = z.infer<typeof jiraIssueSchema>;
/** Members belong to exactly one project or one folder group (category). */
const memberScope = z
  .object({ projectId: z.string().optional(), category: z.string().trim().min(1).optional() })
  .refine((v) => (v.projectId === undefined) !== (v.category === undefined), "Choose a project or a group.");
export type BranchPipeline = {
  id?: number;
  branch: string;
  status: string;
  conclusion?: string;
  name?: string;
  url?: string;
  updatedAt?: string;
  /** The default or a protected branch. */
  locked?: boolean;
  /** Already merged into the default branch. Only GitLab reports this. */
  merged?: boolean;
};
export type RemotePipelineJob = {
  id: number;
  name: string;
  status: string;
  conclusion?: string;
  failureReason?: string;
  stage?: string;
  url?: string;
  steps: { number: number; name: string; status: string; conclusion?: string }[];
};
export type RemotePipelineDetail = {
  jobs: RemotePipelineJob[];
};
/** `lines` are the error lines; `log` is the tail of the whole job log, as shown on the Git provider. */
export type RemoteJobErrors = { lines: string[]; log: string[]; truncated: boolean };
export type PipelineState = "running" | "success" | "failed" | "other";
export type LatestPipeline = { id: number; branch: string; state: PipelineState; url?: string; updatedAt?: string };
export type LatestPipelines = { provider: GitProvider; repository: string; host?: string; pipelines: LatestPipeline[] };
export type BranchPipelines = {
  provider: GitProvider;
  repository: string;
  host?: string;
  branches: BranchPipeline[];
};
export const AI_SKILL_CATEGORIES = [
  "Matrix Standards", "Frontend & Design", "Backend & API", "Mobile", "CI/CD & DevOps", "Testing & Quality", "Security",
  "Git & Code Review", "Data & AI", "Docs & Writing", "Other",
] as const;
export type AiSkillCategory = (typeof AI_SKILL_CATEGORIES)[number];
export const AI_SKILL_ORIGINS = ["matrix", "installed", "built-in", "other"] as const;
export type AiSkillOrigin = (typeof AI_SKILL_ORIGINS)[number];
/** Tools a skill can be installed into from the AI toolkit. */
export const AI_INSTALL_TARGETS = ["claude", "codex", "antigravity"] as const;
export type AiInstallTarget = (typeof AI_INSTALL_TARGETS)[number];
/** One thing the AI toolkit can show and, from the latest scan only, move to the Trash. */
export type AiItemBase = {
  id: string; name: string; path: string;
  /** Disk space the item occupies. */
  bytes: number;
  /** Space actually freed by removing it (less than bytes when files are shared or it is only a link). */
  reclaimBytes: number;
  howToUse: string;
  modified?: string;
};
export type AiModelSource = "ollama" | "huggingface" | "lmstudio" | "file";
/** Evidence that an app uses a model: the app, project or process, and what was found. */
export type AiUsage = {
  app: string;
  kind: "running" | "app" | "app-data" | "config" | "project";
  evidence: string;
  path: string;
  /** The line that names the model, when the evidence is a file. */
  snippet?: string;
  matches: number;
};
export type AiModel = AiItemBase & { source: AiModelSource; detail?: string };
/** Which apps use which models, by model id. Found in a second, slower pass after the scan. */
export type AiUsageReport = { usage: Record<string, AiUsage[]>; notes: string[] };
export type AiSkillEntry = AiItemBase & {
  kind: "skill" | "agent" | "command";
  category: AiSkillCategory;
  /** Where it came from: your Matrix standards, a pack installed from a repo, built into a tool, or anything else. */
  origin: AiSkillOrigin;
  /** For an installed pack, the repo or license it names. */
  originDetail?: string;
  /** The tool whose folder holds this entry (claude, agents, codex, gemini, cursor, opencode). */
  tool: string;
  description: string;
  isLink: boolean;
  broken: boolean;
  realPath?: string;
  hash?: string;
  removable: boolean;
  managed?: "system";
  /** For a broken link: where the skill most likely moved to. */
  repairTo?: string;
};
export type AiDuplicateGroup = {
  id: string; subject: "skill" | "model"; name: string;
  verdict: "identical" | "different" | "possible";
  itemIds: string[]; keepId?: string; reclaimBytes: number; note: string;
};
/** One skill in an overlap group, across every tool that holds it. */
export type AiOverlapSkill = {
  name: string; description: string; origin: AiSkillOrigin; tools: string[];
  /** Every entry of this skill, so removing the skill removes it from each tool. */
  itemIds: string[]; removable: boolean; bytes: number; reclaimBytes: number;
};
/** Different skills that seem to do the same job. Judged from their descriptions, so it is a lead to review, never proof. */
export type AiOverlapGroup = {
  id: string; name: string; skills: AiOverlapSkill[];
  /** Name of the skill suggested to keep. */
  keepName: string;
  /** How alike the closest pair reads, 0 to 100. */
  score: number;
  /** Words the descriptions have in common. */
  shared: string[];
  note: string;
};
export type AiToolData = { tool: string; path: string; bytes: number; parts: { name: string; bytes: number }[] };
export type AiInventory = {
  scannedAt: string; home: string;
  models: AiModel[]; skills: AiSkillEntry[]; duplicates: AiDuplicateGroup[]; overlaps: AiOverlapGroup[]; toolData: AiToolData[];
  notes: string[];
};
export type AiRemovalItem = { id: string; name: string; path: string; action: "trash" | "ollama-model" | "relink" | "install"; bytes: number; warnings: string[] };
export type AiRemovalResult = {
  dryRun: boolean; items: AiRemovalItem[]; freedBytes: number;
  removed: string[]; failed: { id: string; message: string }[];
};
/** What the runner last learned about one project's remote. A failed refresh keeps the previous data and sets `error`. */
export type RemoteProjectState = {
  pullRequests?: PullRequestList; pipelines?: LatestPipelines;
  error?: { code: string; message: string }; updatedAt?: string;
};
export type RemoteSnapshot = { version: number; projects: Record<string, RemoteProjectState> };
export type PullRequestDecision = "approve" | "request_changes" | "comment";
export type PullRequestReviewDecision = "unknown" | "approved" | "changes_requested" | "review_required";
export type PullRequestCheckStatus = "unknown" | "success" | "failure" | "pending";
export type PullRequestMergeable = "unknown" | "clean" | "conflicting";
export const pullRequestReviewDecisionSchema = z.enum(["unknown", "approved", "changes_requested", "review_required"]);
export const pullRequestCheckStatusSchema = z.enum(["unknown", "success", "failure", "pending"]);
export const pullRequestMergeableSchema = z.enum(["unknown", "clean", "conflicting"]);
const pullRequestSummarySchema = z.object({
  number: z.number().int().positive(), title: z.string(), author: z.string(), own: z.boolean(), draft: z.boolean(),
  branch: z.string(), base: z.string(), url: z.string(), updatedAt: z.string(), headSha: z.string(),
  reviewers: z.array(z.string()).or(z.literal("unknown")),
  reviewDecision: pullRequestReviewDecisionSchema,
  checkStatus: pullRequestCheckStatusSchema,
  mergeable: pullRequestMergeableSchema,
  isCurrentUserRequestedReviewer: z.boolean().or(z.literal("unknown")),
});
export type PullRequestSummary = {
  number: number; title: string; author: string; own: boolean; draft: boolean;
  branch: string; base: string; url: string; updatedAt: string; headSha: string;
  reviewers: string[] | "unknown";
  reviewDecision: PullRequestReviewDecision;
  checkStatus: PullRequestCheckStatus;
  mergeable: PullRequestMergeable;
  isCurrentUserRequestedReviewer: boolean | "unknown";
};
export type PullRequestList = {
  provider: GitProvider; repository: string; host?: string; viewer?: string; pullRequests: PullRequestSummary[];
};
export type PullRequestFile = {
  path: string; oldPath?: string; status: "added" | "modified" | "removed" | "renamed";
  additions: number; deletions: number; patch?: string;
};
export type PullRequestDetail = PullRequestSummary & {
  provider: GitProvider; repository: string; host?: string; body: string; files: PullRequestFile[]; truncated: boolean;
};
export type PullRequestReviewResult = { ok: true; decision: PullRequestDecision; url?: string };
export type ClaudeFinding = { file?: string; line?: number; severity: "high" | "medium" | "low" | "nit"; comment: string };
export type ClaudeReview = { verdict: PullRequestDecision | null; summary: string; findings: ClaudeFinding[]; reviewBody: string };
export type ClaudeAnswer = { answer: string };
export const checkStatuses = [
  "ok",
  "warning",
  "error",
  "pending",
  "info",
  "skipped",
] as const;
export const healthActions = [
  "start_docker",
  "pull_image",
  "cleanup_resources",
] as const;
export const healthCheckSchema = z.object({
  id: z.string(),
  group: z.enum(["required", "recommended", "environment"]),
  title: z.string(),
  status: z.enum(checkStatuses),
  summary: z.string(),
  detail: z.string().optional(),
  facts: z
    .array(
      z.object({
        label: z.string(),
        value: z.string(),
        mono: z.boolean().optional(),
      }),
    )
    .default([]),
  /** A fix the runner can perform, a place in the app, or documentation. */
  action: z
    .discriminatedUnion("kind", [
      z.object({
        kind: z.literal("runner"),
        id: z.enum(healthActions),
        label: z.string(),
      }),
      z.object({
        kind: z.literal("view"),
        target: z.enum(["settings", "agents"]),
        label: z.string(),
      }),
      z.object({
        kind: z.literal("link"),
        url: z.string().url(),
        label: z.string(),
      }),
    ])
    .optional(),
  command: z.string().optional(),
  progress: z
    .object({
      label: z.string(),
      fraction: z.number().min(0).max(1).optional(),
    })
    .optional(),
});
export type HealthCheck = z.infer<typeof healthCheckSchema>;
export type HealthCheckInput = z.input<typeof healthCheckSchema>;
export type CheckStatus = HealthCheck["status"];
export type HealthAction = (typeof healthActions)[number];
export const healthReportSchema = z.object({
  checkedAt: z.string(),
  /** blocked: pipelines can't run; attention: they can, with caveats; ready: everything passed. */
  overall: z.enum(["ready", "attention", "blocked"]),
  checks: z.array(healthCheckSchema),
});
export type HealthReport = z.infer<typeof healthReportSchema>;
export const activityFileSchema = z.object({ path: z.string(), additions: z.number(), deletions: z.number() });
export const activityCommitSchema = z.object({
  hash: z.string(),
  /** Matches ActivityAuthor.key. */
  author: z.string(),
  date: z.string(),
  subject: z.string(),
  files: z.array(activityFileSchema),
  /** The real count when `files` was shortened for a very large commit. */
  filesTotal: z.number(),
});
export const activityRepoSchema = z.object({
  projectId: z.string(),
  name: z.string(),
  category: z.string().optional(),
  commits: z.array(activityCommitSchema),
  /** More commits existed than are listed. */
  truncated: z.boolean(),
  /** Why this repository could not be read or refreshed, when it could not. */
  note: z.string().optional(),
});
export const activityAuthorSchema = z.object({
  /** Stable id: the member's email, otherwise the author's git email, lowercased. */
  key: z.string(),
  name: z.string(),
  email: z.string(),
  /** Listed in Team for at least one project. */
  member: z.boolean(),
  commits: z.number(),
  repos: z.array(z.string()),
});
export const activityReportSchema = z.object({
  since: z.string(),
  until: z.string(),
  /** Remotes were fetched first, so commits not yet pulled are included. */
  fetched: z.boolean(),
  repos: z.array(activityRepoSchema),
  authors: z.array(activityAuthorSchema),
});
export type ActivityFile = z.infer<typeof activityFileSchema>;
export type ActivityCommit = z.infer<typeof activityCommitSchema>;
export type ActivityRepo = z.infer<typeof activityRepoSchema>;
export type ActivityAuthor = z.infer<typeof activityAuthorSchema>;
export type ActivityReport = z.infer<typeof activityReportSchema>;
export const reportTemplateSchema = z.object({ template: z.string(), isDefault: z.boolean() });
export type ReportTemplate = z.infer<typeof reportTemplateSchema>;
export const generatedReportSchema = z.object({
  markdown: z.string(),
  /** claude wrote it from the template; digest is the plain activity list used when Claude is unavailable. */
  source: z.enum(["claude", "digest"]),
  note: z.string().optional(),
});
export type GeneratedReport = z.infer<typeof generatedReportSchema>;
const reportDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-11-23.");
const reportRange = z.object({
  since: reportDate,
  until: reportDate,
  /** Only these projects; every project when omitted. */
  projectIds: z.array(z.string()).max(500).optional(),
});
const id = z.object({ runId: z.string().min(1) });
const onePortalTarget = (v: { projectId?: string; remoteId?: string }) => (v.projectId === undefined) !== (v.remoteId === undefined);
export const methods = {
  list_projects: z.object({}),
  browse_folders: z.object({
    path: z.string().optional(),
    showHidden: z.boolean().default(false),
  }),
  get_run_history: historyQuerySchema,
  add_project: z.object({
    path: z.string().min(1),
    category: z.string().optional(),
  }),
  add_projects_batch: z.object({
    projects: z.array(
      z.object({
        path: z.string().min(1),
        name: z.string().optional(),
        category: z.string().optional(),
      }),
    ),
    category: z.string().optional(),
  }),
  remove_project: z.object({ projectId: z.string() }),
  remove_category: z.object({ category: z.string().trim().min(1) }),
  save_defaults: z.object({
    projectId: z.string(),
    defaults: runRequestSchema
      .extend({
        inputs: runRequestSchema.shape.inputs.removeDefault().optional(),
        architecture: runRequestSchema.shape.architecture
          .removeDefault()
          .optional(),
        workflowImages: workflowImagesSchema,
      })
      .partial(),
  }),
  list_workflows: z.object({ projectId: z.string() }),
  list_category_git_access: z.object({ category: z.string().trim().min(1) }),
  list_project_git_access: z.object({ projectId: z.string() }),
  get_category_git_access_token: z.object({ category: z.string().trim().min(1), provider: gitProviderSchema }),
  get_project_git_access_token: z.object({ projectId: z.string(), provider: gitProviderSchema }),
  put_category_git_access: z.object({
    category: z.string().trim().min(1),
    provider: gitProviderSchema,
    token: z.string().min(1).max(49152),
  }),
  delete_category_git_access: z.object({
    category: z.string().trim().min(1),
    provider: gitProviderSchema,
  }),
  put_project_git_access: z.object({
    projectId: z.string(), provider: gitProviderSchema, token: z.string().min(1).max(49152),
  }),
  delete_project_git_access: z.object({ projectId: z.string(), provider: gitProviderSchema }),
  list_members: memberScope,
  get_dev_portal_config: z.object({}).optional(),
  put_dev_portal_config: z.object({ baseUrl: z.string().max(2048), token: z.string().min(1).max(49152).optional() }),
  delete_dev_portal_config: z.object({}).optional(),
  check_dev_portal_connection: z.object({}).optional(),
  list_dev_portal_projects: z.object({}).optional(),
  list_dev_portal_builds: z.object({}).optional(),
  download_dev_portal_build: z.object({ id: z.string().min(1) }),
  create_dev_portal_project: z.object({
    name: z.string().trim().min(1).max(63), description: z.string().trim().max(2000).optional(),
    groupId: z.string().min(1).optional(), subGroupId: z.string().min(1).optional(),
    repositoryUrl: z.string().trim().max(2048).optional(), visibility: z.enum(["Private", "Public"]).optional(),
  }),
  get_dev_portal_project: z.object({ remoteId: z.string().min(1) }),
  update_dev_portal_project: z.object({
    remoteId: z.string().min(1), name: z.string().trim().min(1).max(63).optional(),
    description: z.string().trim().max(2000).nullable().optional(), repositoryUrl: z.string().trim().max(2048).nullable().optional(),
    isActive: z.boolean().optional(), groupId: z.string().nullable().optional(), subGroupId: z.string().nullable().optional(),
  }),
  delete_dev_portal_project: z.object({ remoteId: z.string().min(1) }),
  move_dev_portal_project: z.object({ remoteId: z.string().min(1), groupId: z.string().min(1).optional(), subGroupId: z.string().min(1).optional() }),
  remove_dev_portal_member: z.object({ projectId: z.string().optional(), remoteId: z.string().min(1).optional(), userId: z.string().min(1) }).refine(onePortalTarget, "Choose a local project or a Dev Portal project."),
  set_dev_portal_member_role: z.object({ projectId: z.string().optional(), remoteId: z.string().min(1).optional(), userId: z.string().min(1), roleId: z.string().min(1) }).refine(onePortalTarget, "Choose a local project or a Dev Portal project."),
  invite_dev_portal_member: z.object({ projectId: z.string().optional(), remoteId: z.string().min(1).optional(), email: z.string().trim().max(254), roleId: z.string().min(1) }).refine(onePortalTarget, "Choose a local project or a Dev Portal project."),
  list_dev_portal_groups: z.object({}).optional(),
  create_dev_portal_group: z.object({ name: z.string().trim().min(1).max(100), description: z.string().trim().max(2000).optional() }),
  update_dev_portal_group: z.object({ id: z.string().min(1), name: z.string().trim().min(1).max(100).optional(), description: z.string().trim().max(2000).optional() }),
  delete_dev_portal_group: z.object({ id: z.string().min(1) }),
  list_dev_portal_subgroups: z.object({ groupId: z.string().min(1).optional() }).default({}),
  create_dev_portal_subgroup: z.object({
    groupId: z.string().min(1), name: z.string().trim().min(1).max(100), description: z.string().trim().max(2000).optional(),
    parentSubGroupId: z.string().min(1).optional(),
  }),
  update_dev_portal_subgroup: z.object({ id: z.string().min(1), name: z.string().trim().min(1).max(100).optional(), description: z.string().trim().max(2000).optional() }),
  delete_dev_portal_subgroup: z.object({ id: z.string().min(1) }),
  get_dev_portal_task: z.object({ id: z.string().min(1) }),
  update_dev_portal_task: z.object({
    id: z.string().min(1), title: z.string().trim().min(1).max(255).optional(), description: z.string().max(10000).nullable().optional(),
    priority: z.string().trim().min(1).max(40).optional(), type: z.string().trim().min(1).max(40).optional(),
    assignedTo: z.string().nullable().optional(), dueDate: z.string().max(40).nullable().optional(),
  }),
  set_dev_portal_task_status: z.object({ id: z.string().min(1), status: z.string().trim().min(1).max(50), reason: z.string().trim().max(2000).optional() }),
  add_dev_portal_task_comment: z.object({ id: z.string().min(1), content: z.string().trim().min(1).max(10000) }),
  delete_dev_portal_task: z.object({ id: z.string().min(1) }),
  link_dev_portal_project: z.object({ projectId: z.string(), remoteId: z.string().min(1) }),
  unlink_dev_portal_project: z.object({ projectId: z.string() }),
  list_dev_portal_users: z.object({}).optional(),
  list_dev_portal_roles: z.object({}).optional(),
  list_dev_portal_members: z.object({ projectId: z.string().optional(), remoteId: z.string().min(1).optional() }).refine(onePortalTarget, "Choose a local project or a Dev Portal project."),
  add_dev_portal_member: z.object({ projectId: z.string().optional(), remoteId: z.string().min(1).optional(), userId: z.string().min(1), roleId: z.string().min(1) }).refine(onePortalTarget, "Choose a local project or a Dev Portal project."),
  list_dev_portal_tasks: z.object({ remoteId: z.string().min(1).optional() }).default({}),
  publish_dev_portal_project: z.object({ projectId: z.string() }),
  ask_dev_portal: z.object({
    question: z.string().trim().min(1).max(4000), remoteId: z.string().min(1).optional(),
    localProjectId: z.string().min(1).optional(),
    history: z.array(z.object({ role: z.enum(["user", "claude"]), text: z.string().max(12000) })).max(20).default([]),
  }),
  create_dev_portal_issue: z.object({
    projectId: z.string().optional(), remoteId: z.string().min(1).optional(), title: z.string().trim().min(1).max(255), description: z.string().max(10000).optional(),
    priority: z.string().trim().min(1).max(40), type: z.string().trim().min(1).max(40), assignedTo: z.string().optional(),
  }).refine(onePortalTarget, "Choose a local project or a Dev Portal project."),
  add_member: z.object({
    projectId: z.string().optional(), category: z.string().trim().min(1).optional(),
    name: z.string().trim().min(1).max(120), email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
    /** Omit to keep the stored login; an empty string clears it. */
    login: z.string().trim().max(100).optional(),
  }).refine((v) => (v.projectId === undefined) !== (v.category === undefined), "Choose a project or a group."),
  remove_member: z.object({
    projectId: z.string().optional(), category: z.string().trim().min(1).optional(),
    email: z.string().trim().toLowerCase().max(254),
  }).refine((v) => (v.projectId === undefined) !== (v.category === undefined), "Choose a project or a group."),
  search_jira_users: z.object({
    jiraProject: z.string().trim().regex(/^[A-Za-z][A-Za-z0-9_]{1,19}$/),
    query: z.string().trim().min(1).max(120),
  }),
  link_member_jira: z.object({
    projectId: z.string(), email: z.string().trim().toLowerCase().max(254),
    accountId: z.string().trim().min(1).max(128), displayName: z.string().trim().max(200).optional(),
  }),
  get_jira_config: z.object({}).optional(),
  put_jira_config: z.object({
    site: z.string().trim().min(1).max(260), email: z.string().trim().max(254).pipe(z.email()),
    token: z.string().min(1).max(4096).optional(),
  }),
  delete_jira_config: z.object({}).optional(),
  list_jira_projects: z.object({}).optional(),
  create_jira_issue: z.object({
    projectId: z.string(), jiraProject: z.string().trim().regex(/^[A-Za-z][A-Za-z0-9_]{1,19}$/),
    summary: z.string().trim().min(1).max(255), description: z.string().max(30000).optional(),
    issueType: z.string().trim().min(1).max(60).default("Task"),
    assigneeEmail: z.string().trim().toLowerCase().max(254).optional(),
  }),
  list_git_hosts: z.object({}).optional(),
  get_latest_pipelines: z.object({ projectId: z.string() }),
  add_git_host: z.object({ host: z.string().trim().min(1).max(260) }),
  remove_git_host: z.object({ host: z.string().trim().min(1).max(260) }),
  list_branch_pipelines: z.object({ projectId: z.string() }),
  delete_branch: z.object({ projectId: z.string(), branch: z.string().trim().min(1) }),
  delete_branches: z.object({ projectId: z.string(), branches: z.array(z.string().trim().min(1)).min(1).max(100) }),
  rename_branch: z.object({ projectId: z.string(), oldBranch: z.string().trim().min(1), newBranch: z.string().trim().min(1) }),
  get_branch_pipeline_detail: z.object({ projectId: z.string(), pipelineId: z.number().int().positive() }),
  get_branch_job_errors: z.object({ projectId: z.string(), jobId: z.number().int().positive() }),
  retry_branch_jobs: z.object({ projectId: z.string(), pipelineId: z.number().int().positive(), jobId: z.number().int().positive().optional(), play: z.boolean().optional() }),
  list_pull_requests: z.object({ projectId: z.string() }),
  collect_activity: reportRange.extend({ fetch: z.boolean().default(true) }),
  get_report_template: z.object({}).default({}),
  put_report_template: z.object({ template: z.string().max(40000) }),
  generate_report: reportRange.extend({
    /** ActivityAuthor.key values to include. */
    authors: z.array(z.string().min(1).max(320)).min(1).max(200),
    /** Overrides the saved template for this report only. */
    template: z.string().max(40000).optional(),
  }),
  scan_ai_inventory: z.object({}).default({}),
  scan_ai_usage: z.object({}).default({}),
  install_ai_skills: z.object({
    /** Skills from the latest scan to install. Never paths. */
    ids: z.array(z.string().min(1).max(2048)).min(1).max(300),
    targets: z.array(z.enum(AI_INSTALL_TARGETS)).min(1),
    /** link keeps one copy and points the tool at it; copy makes an independent folder. */
    mode: z.enum(["link", "copy"]).default("link"),
    dryRun: z.boolean().default(true),
  }),
  repair_ai_links: z.object({
    ids: z.array(z.string().min(1).max(2048)).min(1).max(500),
    dryRun: z.boolean().default(true),
  }),
  remove_ai_items: z.object({
    ids: z.array(z.string().min(1).max(2048)).min(1).max(500),
    /** Defaults to a preview: nothing is moved unless this is explicitly false. */
    dryRun: z.boolean().default(true),
  }),
  get_remote_snapshot: z.object({ since: z.number().int().min(0).default(0), waitMs: z.number().int().min(0).max(10000).default(0) }).default({ since: 0, waitMs: 0 }),
  refresh_remote: z.object({}).default({}),
  get_pull_request: z.object({ projectId: z.string(), number: z.number().int().positive() }),
  submit_pull_request_review: z.object({
    projectId: z.string(),
    number: z.number().int().positive(),
    decision: z.enum(["approve", "request_changes", "comment"]),
    body: z.string().max(60000).default(""),
    headSha: z.string().regex(/^[0-9a-f]{7,64}$/i).optional(),
  }),
  review_pull_request_with_claude: z.object({ projectId: z.string(), number: z.number().int().positive() }),
  ask_claude_about_pull_request: z.object({
    projectId: z.string(),
    number: z.number().int().positive(),
    question: z.string().trim().min(1).max(4000),
    history: z.array(z.object({ role: z.enum(["user", "claude"]), text: z.string().max(12000) })).max(20).default([]),
  }),
  run_pipeline: runRequestSchema.extend({
    secretOverrides: secretOverridesSchema.optional(),
  }),
  get_capabilities: z.object({}),
  get_execution_config: z.object({ projectId: z.string() }),
  get_runner_snapshot: z.object({}),
  patch_settings: settingsSchema
    .extend({
      theme: settingsSchema.shape.theme.removeDefault().optional(),
      startAtLogin: settingsSchema.shape.startAtLogin
        .removeDefault()
        .optional(),
      actPath: settingsSchema.shape.actPath.removeDefault().optional(),
      dockerPath: settingsSchema.shape.dockerPath.removeDefault().optional(),
    })
    .partial(),
  preflight_run: z.object({ request: runRequestSchema }),
  list_runner_images: z.object({ projectId: z.string().optional() }),
  inspect_image: z.object({
    reference: imageReferenceSchema,
    architecture: architectureSchema.default("auto"),
  }),
  pull_image: z.object({
    reference: imageReferenceSchema,
    architecture: architectureSchema.default("auto"),
  }),
  cancel_image_pull: z.object({ operationId: z.string() }),
  list_image_operations: z.object({}),
  list_caches: z.object({ projectId: z.string().optional() }),
  clear_cache: z.object({ cacheId: z.string() }),
  refresh_project_cache: z.object({ projectId: z.string() }),
  list_project_secrets: z.object({ projectId: z.string() }),
  put_project_secret: z.object({
    projectId: z.string(),
    name: secretNameSchema,
    value: z
      .string()
      .refine((v) => new TextEncoder().encode(v).length <= 49152),
    granted: z.boolean().default(true),
  }),
  delete_project_secret: z.object({
    projectId: z.string(),
    name: secretNameSchema,
  }),
  preview_import: z.object({
    projectId: z.string(),
    path: z.string(),
    target: z.enum(["env", "vars", "secrets"]),
  }),
  import_project_configuration: z.object({
    projectId: z.string(),
    path: z.string(),
    target: z.enum(["env", "vars", "secrets"]),
    names: z
      .array(
        z
          .string()
          .regex(/^[A-Za-z_][A-Za-z0-9_]*$/)
          .max(100),
      )
      .max(1000),
    overwrite: z.boolean().default(false),
  }),
  supply_run_secrets: id.extend({ values: secretOverridesSchema }),
  read_events: z.object({
    cursor: z.number().int().min(0).default(0),
    runIds: z.array(z.string()).max(100).optional(),
    limit: z.number().int().min(1).max(2000).default(500),
    waitMs: z.number().int().min(0).max(10000).default(0),
  }),
  get_run_metrics: id.extend({
    cursor: z.number().int().min(0).default(0),
    limit: z.number().int().min(1).max(1000).default(100),
  }),
  list_runs: runFiltersSchema.extend({
    cursor: z.number().int().min(0).default(0),
    limit: z.number().int().min(1).max(200).default(100),
  }),
  get_run: id,
  get_run_logs: id.extend({
    cursor: z.number().int().min(0).default(0),
    limit: z.number().int().min(1).max(2000).default(500),
  }),
  cancel_run: id,
  get_settings: z.object({}),
  update_settings: settingsSchema,
  health: z.object({}),
  check_health: z.object({}),
  fix_health: z.object({ action: z.enum(healthActions) }),
  stop: z.object({}),
} as const;
export type Method = keyof typeof methods;
/** Methods that wait on the local Claude CLI and may legitimately take minutes. */
const slowMethods: readonly Method[] = ["download_dev_portal_build", "list_dev_portal_builds", "ask_dev_portal", "review_pull_request_with_claude", "ask_claude_about_pull_request", "scan_ai_inventory", "scan_ai_usage", "collect_activity", "generate_report", "remove_ai_items", "repair_ai_links", "delete_branches"];
export const requestTimeoutMs = (method: Method) => (slowMethods.includes(method) ? 300_000 : undefined);
export type Results = Omit<ExecutionResults, "patch_settings"> & {
  get_execution_config: {
    effective: ExecutionSnapshot;
    inherited: ExecutionSnapshot;
  };
  patch_settings: Settings;
  get_runner_snapshot: { runs: Run[]; cursor: number };
  list_projects: Project[];
  browse_folders: FolderListing;
  get_run_history: HistoryPage;
  add_project: Project;
  add_projects_batch: Project[];
  remove_project: null;
  remove_category: number;
  save_defaults: Project;
  list_workflows: Workflow[];
  list_category_git_access: CategoryGitAccess[];
  list_project_git_access: CategoryGitAccess[];
  get_category_git_access_token: string;
  get_project_git_access_token: string;
  put_category_git_access: CategoryGitAccess;
  delete_category_git_access: null;
  put_project_git_access: CategoryGitAccess;
  delete_project_git_access: null;
  list_members: MemberList;
  get_dev_portal_config: DevPortalConfig;
  put_dev_portal_config: DevPortalConfig;
  delete_dev_portal_config: null;
  check_dev_portal_connection: { connected: true; projectCount: number };
  list_dev_portal_projects: DevPortalProject[];
  list_dev_portal_builds: DevPortalBuild[];
  download_dev_portal_build: { path?: string; url?: string };
  create_dev_portal_project: DevPortalProject;
  link_dev_portal_project: Project;
  unlink_dev_portal_project: Project;
  list_dev_portal_users: DevPortalUser[];
  list_dev_portal_roles: DevPortalRole[];
  list_dev_portal_members: DevPortalMember[];
  add_dev_portal_member: DevPortalMember[];
  create_dev_portal_issue: DevPortalIssue;
  ask_dev_portal: DevPortalAnswer;
  get_dev_portal_project: DevPortalProjectDetail;
  update_dev_portal_project: DevPortalProjectDetail;
  delete_dev_portal_project: { unlinked: string[] };
  move_dev_portal_project: DevPortalProjectDetail;
  remove_dev_portal_member: DevPortalMember[];
  set_dev_portal_member_role: DevPortalMember[];
  invite_dev_portal_member: null;
  list_dev_portal_groups: DevPortalGroup[];
  create_dev_portal_group: DevPortalGroup;
  update_dev_portal_group: DevPortalGroup[];
  delete_dev_portal_group: DevPortalGroup[];
  list_dev_portal_subgroups: DevPortalSubGroup[];
  create_dev_portal_subgroup: DevPortalSubGroup;
  update_dev_portal_subgroup: DevPortalSubGroup[];
  delete_dev_portal_subgroup: DevPortalSubGroup[];
  get_dev_portal_task: DevPortalTaskDetail;
  update_dev_portal_task: DevPortalTaskDetail;
  set_dev_portal_task_status: DevPortalTaskDetail;
  add_dev_portal_task_comment: DevPortalTaskDetail;
  delete_dev_portal_task: null;
  list_dev_portal_tasks: DevPortalTask[];
  publish_dev_portal_project: Project;
  add_member: MemberList;
  remove_member: MemberList;
  search_jira_users: JiraUser[];
  link_member_jira: MemberList;
  get_jira_config: JiraConfig;
  put_jira_config: JiraConfig;
  delete_jira_config: null;
  list_jira_projects: JiraProject[];
  create_jira_issue: JiraIssue;
  list_git_hosts: string[];
  get_latest_pipelines: LatestPipelines;
  add_git_host: string[];
  remove_git_host: string[];
  list_branch_pipelines: BranchPipelines;
  delete_branch: { ok: boolean; branch: string };
  delete_branches: { deleted: string[]; failed: { branch: string; message: string }[] };
  rename_branch: { ok: boolean; oldBranch: string; newBranch: string };
  get_branch_pipeline_detail: RemotePipelineDetail;
  get_branch_job_errors: RemoteJobErrors;
  retry_branch_jobs: { ok: boolean };
  list_pull_requests: PullRequestList;
  get_remote_snapshot: RemoteSnapshot;
  refresh_remote: RemoteSnapshot;
  collect_activity: ActivityReport;
  get_report_template: ReportTemplate;
  put_report_template: ReportTemplate;
  generate_report: GeneratedReport;
  scan_ai_inventory: AiInventory;
  scan_ai_usage: AiUsageReport;
  remove_ai_items: AiRemovalResult;
  repair_ai_links: AiRemovalResult;
  install_ai_skills: AiRemovalResult;
  get_pull_request: PullRequestDetail;
  submit_pull_request_review: PullRequestReviewResult;
  review_pull_request_with_claude: ClaudeReview;
  ask_claude_about_pull_request: ClaudeAnswer;
  run_pipeline: Run;
  list_runs: Run[];
  get_run: Run;
  get_run_logs: LogPage;
  cancel_run: Run;
  get_settings: Settings;
  update_settings: Settings;
  health: Health;
  check_health: HealthReport;
  fix_health: { message: string };
  stop: null;
};
export class AppError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
export const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);
export type ServiceReply =
  | { ok: true; data: unknown }
  | { ok: false; error: { code: string; message: string } };

// Validate service responses as well as requests at every process boundary.
const projectSchema = z.object({
  id: z.string(),
  path: z.string(),
  name: z.string(),
  defaults: projectDefaultsSchema,
  category: z.string().optional(),
  devPortalProjectId: z.string().optional(),
  devPortalBaseUrl: z.string().optional(),
});
const workflowSchema = z.object({
  projectId: z.string(),
  path: z.string(),
  name: z.string(),
  events: z.array(z.string()),
  jobs: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      needs: z.array(z.string()),
      runners: z.array(z.string()),
      uses: z.string().optional(),
      container: z.boolean().optional(),
    }),
  ),
  inputs: z.array(
    z.object({
      name: z.string(),
      type: z.string(),
      description: z.string(),
      required: z.boolean(),
      default: z.string().optional(),
      options: z.array(z.string()),
      events: z.array(z.string()).optional(),
    }),
  ),
  diagnostic: z.string().optional(),
});
const runSchema = z.object({
  id: z.string(),
  projectName: z.string(),
  projectPath: z.string(),
  request: runRequestSchema,
  source: z.enum(["desktop", "cli", "mcp"]),
  state: z.enum(runStates),
  createdAt: z.string(),
  startedAt: z.string().optional(),
  finishedAt: z.string().optional(),
  exitCode: z.number().optional(),
  diagnostic: z.string().optional(),
  command: z.array(z.string()),
  phase: z.enum(runPhases).optional(),
  queueReason: queueReasonSchema.optional(),
  ephemeralSecretNames: z.array(z.string()).optional(),
  snapshot: executionSnapshotSchema.optional(),
});
export const historyPageSchema = z.object({
  runs: z.array(runSchema),
  total: z.number().int().nonnegative(),
  unfilteredTotal: z.number().int().nonnegative(),
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
  totalPages: z.number().int().min(1),
  projects: z.array(
    z.object({ id: z.string(), name: z.string(), available: z.boolean() }),
  ),
});
const logSchema = z.object({
  cursor: z.number(),
  time: z.string(),
  stream: z.string(),
  message: z.string(),
  job: z.string().optional(),
  level: z.string().optional(),
  jobKey: z.string().optional(),
  stepId: z.array(z.string()).optional(),
  stage: z.string().optional(),
  stepResult: z.string().optional(),
  rawOutput: z.boolean().optional(),
});
const dependencySchema = z.object({
  path: z.string().optional(),
  ok: z.boolean(),
  message: z.string(),
});
const latestPipelinesSchema = z.object({
    provider: gitProviderSchema, repository: z.string(), host: z.string().optional(),
    pipelines: z.array(z.object({
      id: z.number().int().positive(), branch: z.string(),
      state: z.enum(["running", "success", "failed", "other"]),
      url: z.string().optional(), updatedAt: z.string().optional(),
    })),
  });
const pullRequestListSchema = z.object({
    provider: gitProviderSchema, repository: z.string(), host: z.string().optional(), viewer: z.string().optional(),
    pullRequests: z.array(pullRequestSummarySchema),
  });
const remoteProjectStateSchema = z.object({
  pullRequests: pullRequestListSchema.optional(), pipelines: latestPipelinesSchema.optional(),
  error: z.object({ code: z.string(), message: z.string() }).optional(), updatedAt: z.string().optional(),
});
const aiItemShape = {
  id: z.string(), name: z.string(), path: z.string(), bytes: z.number(), reclaimBytes: z.number(),
  howToUse: z.string(), modified: z.string().optional(),
};
const aiInventorySchema = z.object({
  scannedAt: z.string(), home: z.string(),
  models: z.array(z.object({ ...aiItemShape, source: z.enum(["ollama", "huggingface", "lmstudio", "file"]), detail: z.string().optional() })),
  skills: z.array(z.object({
    ...aiItemShape, kind: z.enum(["skill", "agent", "command"]), category: z.enum(AI_SKILL_CATEGORIES), origin: z.enum(AI_SKILL_ORIGINS), originDetail: z.string().optional(), tool: z.string(), description: z.string(),
    isLink: z.boolean(), broken: z.boolean(), realPath: z.string().optional(), hash: z.string().optional(),
    removable: z.boolean(), managed: z.literal("system").optional(), repairTo: z.string().optional(),
  })),
  duplicates: z.array(z.object({
    id: z.string(), subject: z.enum(["skill", "model"]), name: z.string(), verdict: z.enum(["identical", "different", "possible"]),
    itemIds: z.array(z.string()), keepId: z.string().optional(), reclaimBytes: z.number(), note: z.string(),
  })),
  overlaps: z.array(z.object({
    id: z.string(), name: z.string(), keepName: z.string(), score: z.number(), shared: z.array(z.string()), note: z.string(),
    skills: z.array(z.object({
      name: z.string(), description: z.string(), origin: z.enum(AI_SKILL_ORIGINS), tools: z.array(z.string()),
      itemIds: z.array(z.string()), removable: z.boolean(), bytes: z.number(), reclaimBytes: z.number(),
    })),
  })),
  toolData: z.array(z.object({ tool: z.string(), path: z.string(), bytes: z.number(), parts: z.array(z.object({ name: z.string(), bytes: z.number() })) })),
  notes: z.array(z.string()),
});
const aiRemovalSchema = z.object({
  dryRun: z.boolean(),
  items: z.array(z.object({ id: z.string(), name: z.string(), path: z.string(), action: z.enum(["trash", "ollama-model", "relink", "install"]), bytes: z.number(), warnings: z.array(z.string()) })),
  freedBytes: z.number(),
  removed: z.array(z.string()),
  failed: z.array(z.object({ id: z.string(), message: z.string() })),
});
const remoteSnapshotSchema = z.object({
  version: z.number().int().min(0),
  projects: z.record(z.string(), remoteProjectStateSchema),
});
export const responses = {
  ...executionResponses,
  get_execution_config: z.object({
    effective: executionSnapshotSchema,
    inherited: executionSnapshotSchema,
  }),
  patch_settings: settingsSchema,
  get_runner_snapshot: z.object({
    runs: z.array(runSchema),
    cursor: z.number(),
  }),
  list_projects: z.array(projectSchema),
  browse_folders: folderListingSchema,
  get_run_history: historyPageSchema,
  add_project: projectSchema,
  add_projects_batch: z.array(projectSchema),
  remove_project: z.null(),
  remove_category: z.number(),
  save_defaults: projectSchema,
  list_workflows: z.array(workflowSchema),
  list_category_git_access: z.array(z.object({
    provider: gitProviderSchema, configured: z.boolean(), updatedAt: z.string().optional(),
  })),
  list_project_git_access: z.array(z.object({
    provider: gitProviderSchema, configured: z.boolean(), updatedAt: z.string().optional(),
  })),
  get_category_git_access_token: z.string(),
  get_project_git_access_token: z.string(),
  put_category_git_access: z.object({
    provider: gitProviderSchema, configured: z.boolean(), updatedAt: z.string().optional(),
  }),
  delete_category_git_access: z.null(),
  put_project_git_access: z.object({
    provider: gitProviderSchema, configured: z.boolean(), updatedAt: z.string().optional(),
  }),
  delete_project_git_access: z.null(),
  list_members: z.object({ members: z.array(memberSchema), category: z.string().optional() }),
  get_dev_portal_config: devPortalConfigSchema,
  put_dev_portal_config: devPortalConfigSchema,
  delete_dev_portal_config: z.null(),
  check_dev_portal_connection: z.object({ connected: z.literal(true), projectCount: z.number() }),
  list_dev_portal_projects: z.array(devPortalProjectSchema),
  list_dev_portal_builds: z.array(devPortalBuildSchema),
  download_dev_portal_build: z.object({ path: z.string().optional(), url: z.string().optional() }),
  create_dev_portal_project: devPortalProjectSchema,
  link_dev_portal_project: projectSchema,
  unlink_dev_portal_project: projectSchema,
  list_dev_portal_users: z.array(devPortalUserSchema),
  list_dev_portal_roles: z.array(devPortalRoleSchema),
  list_dev_portal_members: z.array(devPortalMemberSchema),
  add_dev_portal_member: z.array(devPortalMemberSchema),
  create_dev_portal_issue: devPortalIssueSchema,
  ask_dev_portal: devPortalAnswerSchema,
  get_dev_portal_project: devPortalProjectDetailSchema,
  update_dev_portal_project: devPortalProjectDetailSchema,
  delete_dev_portal_project: z.object({ unlinked: z.array(z.string()) }),
  move_dev_portal_project: devPortalProjectDetailSchema,
  remove_dev_portal_member: z.array(devPortalMemberSchema),
  set_dev_portal_member_role: z.array(devPortalMemberSchema),
  invite_dev_portal_member: z.null(),
  list_dev_portal_groups: z.array(devPortalGroupSchema),
  create_dev_portal_group: devPortalGroupSchema,
  update_dev_portal_group: z.array(devPortalGroupSchema),
  delete_dev_portal_group: z.array(devPortalGroupSchema),
  list_dev_portal_subgroups: z.array(devPortalSubGroupSchema),
  create_dev_portal_subgroup: devPortalSubGroupSchema,
  update_dev_portal_subgroup: z.array(devPortalSubGroupSchema),
  delete_dev_portal_subgroup: z.array(devPortalSubGroupSchema),
  get_dev_portal_task: devPortalTaskDetailSchema,
  update_dev_portal_task: devPortalTaskDetailSchema,
  set_dev_portal_task_status: devPortalTaskDetailSchema,
  add_dev_portal_task_comment: devPortalTaskDetailSchema,
  delete_dev_portal_task: z.null(),
  list_dev_portal_tasks: z.array(devPortalTaskSchema),
  publish_dev_portal_project: projectSchema,
  add_member: z.object({ members: z.array(memberSchema), category: z.string().optional() }),
  remove_member: z.object({ members: z.array(memberSchema), category: z.string().optional() }),
  search_jira_users: z.array(jiraUserSchema),
  link_member_jira: z.object({ members: z.array(memberSchema), category: z.string().optional() }),
  get_jira_config: jiraConfigSchema,
  put_jira_config: jiraConfigSchema,
  delete_jira_config: z.null(),
  list_jira_projects: z.array(jiraProjectSchema),
  create_jira_issue: jiraIssueSchema,
  list_git_hosts: z.array(z.string()),
  get_latest_pipelines: latestPipelinesSchema,
  add_git_host: z.array(z.string()),
  remove_git_host: z.array(z.string()),
  list_branch_pipelines: z.object({
    provider: gitProviderSchema,
    repository: z.string(),
    host: z.string().optional(),
    branches: z.array(z.object({
      id: z.number().int().positive().optional(),
      branch: z.string(), status: z.string(), conclusion: z.string().optional(),
      name: z.string().optional(), url: z.string().optional(), updatedAt: z.string().optional(),
      locked: z.boolean().optional(), merged: z.boolean().optional(),
    })),
  }),
  delete_branches: z.object({ deleted: z.array(z.string()), failed: z.array(z.object({ branch: z.string(), message: z.string() })) }),
  delete_branch: z.object({ ok: z.boolean(), branch: z.string() }),
  rename_branch: z.object({ ok: z.boolean(), oldBranch: z.string(), newBranch: z.string() }),
  get_branch_pipeline_detail: z.object({
    jobs: z.array(z.object({
      id: z.number().int().positive(), name: z.string(), status: z.string(),
      conclusion: z.string().optional(), failureReason: z.string().optional(), url: z.string().optional(),
      stage: z.string().optional(),
      steps: z.array(z.object({ number: z.number().int(), name: z.string(), status: z.string(), conclusion: z.string().optional() })),
    })),
  }),
  get_branch_job_errors: z.object({ lines: z.array(z.string()), log: z.array(z.string()), truncated: z.boolean() }),
  retry_branch_jobs: z.object({ ok: z.boolean() }),
  list_pull_requests: pullRequestListSchema,
  collect_activity: activityReportSchema,
  get_report_template: reportTemplateSchema,
  put_report_template: reportTemplateSchema,
  generate_report: generatedReportSchema,
  scan_ai_inventory: aiInventorySchema,
  scan_ai_usage: z.object({
    usage: z.record(z.string(), z.array(z.object({
      app: z.string(), kind: z.enum(["running", "app", "app-data", "config", "project"]), evidence: z.string(),
      path: z.string(), snippet: z.string().optional(), matches: z.number(),
    }))),
    notes: z.array(z.string()),
  }),
  remove_ai_items: aiRemovalSchema,
  repair_ai_links: aiRemovalSchema,
  install_ai_skills: aiRemovalSchema,
  get_remote_snapshot: remoteSnapshotSchema,
  refresh_remote: remoteSnapshotSchema,
  get_pull_request: pullRequestSummarySchema.extend({
    provider: gitProviderSchema, repository: z.string(), host: z.string().optional(), body: z.string(),
    files: z.array(z.object({
      path: z.string(), oldPath: z.string().optional(), status: z.enum(["added", "modified", "removed", "renamed"]),
      additions: z.number().int(), deletions: z.number().int(), patch: z.string().optional(),
    })),
    truncated: z.boolean(),
  }),
  submit_pull_request_review: z.object({
    ok: z.literal(true), decision: z.enum(["approve", "request_changes", "comment"]), url: z.string().optional(),
  }),
  review_pull_request_with_claude: z.object({
    verdict: z.enum(["approve", "request_changes", "comment"]).nullable(),
    summary: z.string(),
    findings: z.array(z.object({
      file: z.string().optional(), line: z.number().int().optional(),
      severity: z.enum(["high", "medium", "low", "nit"]), comment: z.string(),
    })),
    reviewBody: z.string(),
  }),
  ask_claude_about_pull_request: z.object({ answer: z.string() }),
  run_pipeline: runSchema,
  list_runs: z.array(runSchema),
  get_run: runSchema,
  cancel_run: runSchema,
  get_run_logs: z.object({
    entries: z.array(logSchema),
    nextCursor: z.number(),
    end: z.boolean(),
  }),
  get_settings: settingsSchema,
  update_settings: settingsSchema,
  health: z.object({
    act: dependencySchema,
    docker: dependencySchema,
    version: z.string(),
    executable: z.string(),
  }),
  check_health: healthReportSchema,
  fix_health: z.object({ message: z.string() }),
  stop: z.null(),
} satisfies { [M in Method]: z.ZodType<Results[M]> };
export const serviceReplySchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), data: z.unknown() }),
  z.object({
    ok: z.literal(false),
    error: z.object({ code: z.string(), message: z.string() }),
  }),
]);
export function parseResponse<M extends Method>(
  method: M,
  data: unknown,
): Results[M] {
  return responses[method].parse(data) as Results[M];
}
