export interface User {
  id: string;
  username: string;
  email: string | null;
  avatarUrl: string | null;
  role: string;
}

export interface GitAccountSummary {
  id: string;
  gitUsername: string;
  gitAvatar?: string | null;
  authType?: 'OAUTH' | 'PAT';
  scopes?: string[];
  hasExcessiveScopes?: boolean;
  tokenStatus?: 'ACTIVE' | 'EXPIRED' | 'REVOKED' | 'NEEDS_REAUTH';
  expiresAt?: string | null;
  lastSyncAt?: string | null;
  isActive: boolean;
}

export interface GitStatus {
  connected: boolean;
  activeAccountId?: string;
  gitUsername?: string;
  gitAvatar?: string;
  authType?: 'OAUTH' | 'PAT';
  scopes?: string[];
  hasExcessiveScopes?: boolean;
  tokenStatus?: 'ACTIVE' | 'EXPIRED' | 'REVOKED' | 'NEEDS_REAUTH';
  expiresAt?: string | null;
  lastSyncAt?: string;
  accounts?: GitAccountSummary[];
}

export type PrState = 'draft' | 'open' | 'merged' | 'closed' | 'direct_commits';
export type RepoOwnerType = 'personal' | 'organization';
export type ActivityType = 'pr' | 'direct_commits';

export interface PrLabelItem {
  name: string;
  color?: string;
}

export interface CommitItem {
  sha: string;
  message: string;
  date: string;
}

export interface PrActivity {
  repo: string;
  owner: string;
  ownerType: RepoOwnerType;
  ownerAvatar?: string;
  repoPrivate?: boolean;
  number: number;
  title: string;
  prUrl: string;
  state: PrState;
  activityType: ActivityType;
  headBranch?: string;
  baseBranch?: string;
  labels?: PrLabelItem[];
  updatedAt?: string;
  commits: string[];
  commitDetails: CommitItem[];
}

export interface GitHubOrganizationWorkspace {
  login: string;
  name: string;
  avatarUrl: string | null;
}

export interface GitHubWorkspacesResponse {
  personal: {
    login: string;
    avatarUrl: string | null;
    accessibleRepoCount: number;
  };
  organizations: GitHubOrganizationWorkspace[];
}

export type GroupingMode = 'owner' | 'task' | 'repo' | 'flat';
export type FetchTimeRange = 'today' | '24h' | '7d';
export type PrStateFilter = 'draft' | 'open' | 'merged' | 'closed';
export type FetchRoleScope = 'author' | 'involves';

export interface FetchPreferences {
  defaultGroupBy: GroupingMode;
  defaultTimeRange: FetchTimeRange;
  includePersonal: boolean;
  includedOrgs: string[];
  prStates: PrStateFilter[];
  fetchRole: FetchRoleScope;
  includeDirectCommits: boolean;
  includePrWithoutCommitsInRange: boolean;
  compactCommits: boolean;
}

export interface PushPreferences {
  notifyOnCronSuccess: boolean;
  notifyOnCronFailed: boolean;
  notifyOnCronSkipped: boolean;
}

export interface PushPublicConfig {
  enabled: boolean;
  publicKey: string | null;
}

export interface PushSubscriptionSummary {
  id: string;
  deviceLabel: string;
  endpoint: string;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface PushDeliveryReport {
  attempted: number;
  sent: number;
  removed: number;
  failed: number;
}

export interface UserSettingsResponse {
  language: string;
  autoCopyToClipboard: boolean;
  customPrompt?: string;
  fetchPreferences: FetchPreferences;
  pushPreferences?: PushPreferences;
}

export type TaskColor = 'sky' | 'indigo' | 'emerald' | 'amber' | 'rose';

export interface TrackingTaskItem {
  id: string;
  taskId: string;
  repo: string;
  prNumber: number;
  title: string;
  prUrl: string;
  state: string;
  ownerType: string;
  addedAt: string;
}

export interface TrackingTask {
  id: string;
  title: string;
  color: TaskColor;
  isCompleted: boolean;
  completedAt: string | null;
  items: TrackingTaskItem[];
  createdAt: string;
  updatedAt: string;
}

export interface ReportItem {
  id: string;
  summaryText: string;
  prCount: number;
  commitCount: number;
  aiEngineUsed: 'GITHUB_MODELS' | 'GOOGLE_GEMINI' | 'GROQ' | 'WEB_LLM' | 'MCP_AGENT';
  modelName: string;
  dateRangeStart: string;
  dateRangeEnd: string;
  createdAt: string;
}

export type McpScope =
  | 'read:activity'
  | 'write:activity'
  | 'read:tasks'
  | 'write:tasks'
  | 'ai:summarize'
  | 'read:reports'
  | 'write:reports'
  | 'read:settings'
  | 'write:settings'
  | 'write:parabol';

export interface McpKeySummary {
  id: string;
  label: string;
  maskedPrefix: string;
  scopes: McpScope[];
  expiresAt: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface CreateMcpKeyResponse {
  key: McpKeySummary;
  token: string;
}

export type AiEngine = 'GITHUB_MODELS' | 'GOOGLE_GEMINI' | 'GROQ';
export type AiProviderType = 'GOOGLE_GEMINI' | 'GROQ';

export interface AiModelOption {
  id: string;
  label: string;
  description?: string;
}

export interface AiConnectionSummary {
  id: string;
  provider: AiProviderType;
  label: string;
  maskedKey: string;
  availableModels: AiModelOption[];
  status: 'ACTIVE' | 'EXPIRED' | 'REVOKED' | 'NEEDS_REAUTH';
  expiresAt?: string | null;
  lastVerifiedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type AiAvailabilityStatus = 'idle' | 'checking' | 'available' | 'unavailable';

export interface AiAvailabilityState {
  status: AiAvailabilityStatus;
  available: boolean;
  latencyMs?: number;
  reasonCode?: string;
  reason?: string;
}

export interface ParabolConnectionSummary {
  id: string;
  label: string;
  parabolUserId: string;
  parabolName: string | null;
  parabolEmail: string | null;
  maskedPrefix: string;
  status: 'ACTIVE' | 'EXPIRED' | 'REVOKED' | 'NEEDS_REAUTH';
  isActive: boolean;
  expiresAt?: string | null;
  lastVerifiedAt?: string | null;
  lastUsedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ParabolPromptOption {
  id: string;
  question: string;
  description: string;
  sortOrder: string;
}

export interface ParabolExistingResponseSummary {
  id: string;
  promptId: string;
  sharedAt: string | null;
}

export interface ParabolStandupMeeting {
  id: string;
  name: string;
  teamId: string;
  teamName: string;
  createdAt: string;
  prompts: ParabolPromptOption[];
  viewerResponses: ParabolExistingResponseSummary[];
}

export interface ParabolStandupsResponse {
  connected: boolean;
  connection: ParabolConnectionSummary | null;
  meetings: ParabolStandupMeeting[];
}

export interface SubmitParabolStandupResponse {
  success: boolean;
  responseId: string;
  meetingId: string;
  meetingName: string;
  meetingUrl: string;
  promptId: string;
  shared: boolean;
  sharedAt: string | null;
}

export type AutoStandupRunStatus = 'RUNNING' | 'SUCCESS' | 'SKIPPED_NO_ACTIVITY' | 'FAILED';

export type ReportPlatformType = 'PARABOL';

export interface AutoStandupAiTarget {
  engine: AiEngine;
  connectionId: string | null;
  model: string;
}

export interface AutoStandupConfig {
  id: string;
  name: string;
  cronJobId: string | null;
  cronJobKey: string | null;
  enabled: boolean;
  timezone: string;
  runTime: string;
  weekdays: number[];
  reportPlatform: ReportPlatformType;
  parabolConnectionId: string | null;
  parabolMeetingId: string | null;
  parabolMeetingName: string | null;
  parabolPromptId: string | null;
  shareImmediately: boolean;
  includePersonal: boolean;
  includedOrgs: string[];
  aiEngine: AiEngine | null;
  aiConnectionId: string | null;
  aiModel: string | null;
  aiFallbackModels: AutoStandupAiTarget[];
  lastRunAt: string | null;
  lastStatus: AutoStandupRunStatus | null;
}

export interface AutoStandupReadiness {
  githubReady: boolean;
  aiReady: boolean;
  parabolReady: boolean;
}

export interface AutoStandupRun {
  id: string;
  runDate: string;
  status: AutoStandupRunStatus;
  source: 'CRON' | 'MANUAL';
  prCount: number;
  commitCount: number;
  summaryPreview: string | null;
  reportHistoryId: string | null;
  parabolMeetingId: string | null;
  parabolMeetingName: string | null;
  parabolMeetingUrl: string | null;
  parabolResponseId: string | null;
  parabolShared: boolean;
  errorCode: string | null;
  errorMessage: string | null;
  durationMs: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface CronSyncStatus {
  synced: boolean;
  enabled: boolean | null;
  targetUrl?: string;
  error?: string;
}

export type HistoryTabKey = 'summaries' | 'submissions';

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export type ReportSubmissionSource = 'MANUAL' | 'MCP' | 'AUTO_CRON' | 'AUTO_MANUAL';
export type ReportSubmissionStatus = 'SUCCESS' | 'SKIPPED_NO_ACTIVITY' | 'FAILED';

export interface ReportSubmissionItem {
  id: string;
  platform: string;
  source: ReportSubmissionSource;
  status: ReportSubmissionStatus;
  accountLabel: string | null;
  meetingId: string | null;
  meetingName: string | null;
  meetingUrl: string | null;
  responseId: string | null;
  shared: boolean;
  prCount: number | null;
  commitCount: number | null;
  contentPreview: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
}

export interface AutoStandupWorkspaceState {
  jobs: AutoStandupConfig[];
  readiness: AutoStandupReadiness;
  cronSync?: CronSyncStatus;
}

export interface UpdateAutoStandupConfigInput {
  name?: string;
  enabled: boolean;
  timezone: string;
  runTime: string;
  weekdays: number[];
  reportPlatform?: ReportPlatformType;
  parabolConnectionId?: string | null;
  parabolMeetingId?: string | null;
  parabolMeetingName?: string | null;
  parabolPromptId?: string | null;
  shareImmediately?: boolean;
  includePersonal?: boolean;
  includedOrgs?: string[];
  aiEngine?: AiEngine | null;
  aiConnectionId?: string | null;
  aiModel?: string | null;
  aiFallbackModels?: AutoStandupAiTarget[];
}
