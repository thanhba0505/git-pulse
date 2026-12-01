'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AiConnectionSummary,
  AiEngine,
  AutoStandupAiTarget,
  AutoStandupConfig,
  CronSyncStatus,
  GitAccountSummary,
  GitHubWorkspacesResponse,
  ParabolConnectionSummary,
  ParabolStandupMeeting,
  ReportPlatformType,
  UpdateAutoStandupConfigInput,
} from '../../types';
import { useTranslation } from '../../i18n';
import { api } from '../../lib/api';
import { Input } from '../ui/Input';
import { ModalDialog } from '../ui/ModalDialog';
import { SegmentedControl } from '../ui/SegmentedControl';
import { Select, SelectOption } from '../ui/Select';
import { ToggleSwitchRow } from '../ui/ToggleSwitchRow';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  User,
  X,
} from 'lucide-react';

interface JobDraft {
  name: string;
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
  aiToolKey: string;
  aiModel: string;
  aiFallbackModels: AutoStandupAiTarget[];
}

interface ModelCheckResult {
  status: 'idle' | 'checking' | 'available' | 'unavailable';
  latencyMs?: number;
  reason?: string;
}

interface AutoStandupJobModalProps {
  isOpen: boolean;
  editingJob: AutoStandupConfig | null;
  accounts: readonly GitAccountSummary[];
  aiConnections: readonly AiConnectionSummary[];
  workspaces: GitHubWorkspacesResponse | null;
  parabolConnections: readonly ParabolConnectionSummary[];
  onRefreshAiModels: (connectionId: string) => Promise<void>;
  onClose: () => void;
  onSaved: (jobs: AutoStandupConfig[], cronSync?: CronSyncStatus) => void;
}

const AUTO_AI_TOOL_KEY = 'auto';
const GITHUB_AI_TOOL_KEY = 'builtin:github';
const MAX_FALLBACK_MODELS = 5;

const GITHUB_DEFAULT_MODELS = [
  { id: 'openai/gpt-4o-mini', label: 'GPT-4o Mini' },
  { id: 'meta/llama-3.3-70b-instruct', label: 'Llama 3.3 70B Instruct' },
] as const;

const COMMON_TIMEZONES = [
  'Asia/Ho_Chi_Minh',
  'Asia/Bangkok',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Asia/Seoul',
  'UTC',
  'Europe/London',
  'America/Los_Angeles',
  'America/New_York',
] as const;

function resolveToolKeyFromConfig(
  aiEngine: AiEngine | null,
  aiConnectionId: string | null,
  aiConnections: readonly AiConnectionSummary[],
): string {
  if (!aiEngine) return AUTO_AI_TOOL_KEY;
  if (aiEngine === 'GITHUB_MODELS') return GITHUB_AI_TOOL_KEY;
  if (aiConnectionId && aiConnections.some((c) => c.id === aiConnectionId)) {
    return `conn:${aiConnectionId}`;
  }
  const byProvider = aiConnections.find((c) => c.provider === aiEngine && c.status === 'ACTIVE');
  return byProvider ? `conn:${byProvider.id}` : AUTO_AI_TOOL_KEY;
}

function parseToolKey(
  toolKey: string,
  aiConnections: readonly AiConnectionSummary[],
): {
  engine: AiEngine | null;
  connectionId: string | null;
  connection: AiConnectionSummary | null;
} {
  if (toolKey === AUTO_AI_TOOL_KEY) {
    return { engine: null, connectionId: null, connection: null };
  }
  if (toolKey === GITHUB_AI_TOOL_KEY) {
    return { engine: 'GITHUB_MODELS', connectionId: null, connection: null };
  }
  if (toolKey.startsWith('conn:')) {
    const id = toolKey.slice(5);
    const conn = aiConnections.find((c) => c.id === id) ?? null;
    if (conn) {
      return { engine: conn.provider, connectionId: conn.id, connection: conn };
    }
  }
  return { engine: null, connectionId: null, connection: null };
}

function getModelsForToolKey(
  toolKey: string,
  aiConnections: readonly AiConnectionSummary[],
): Array<{ value: string; label: string; description?: string }> {
  if (toolKey === GITHUB_AI_TOOL_KEY) {
    return GITHUB_DEFAULT_MODELS.map((m) => ({ value: m.id, label: m.label }));
  }
  if (toolKey.startsWith('conn:')) {
    const id = toolKey.slice(5);
    const conn = aiConnections.find((c) => c.id === id);
    if (conn) {
      return conn.availableModels.map((m) => ({
        value: m.id,
        label: m.label,
        description: m.description,
      }));
    }
  }
  return [];
}

const PREFERRED_MODELS = [
  'gemini-2.5-flash',
  'llama-3.3-70b-versatile',
  'openai/gpt-4o-mini',
  'llama-3.1-8b-instant',
] as const;

function pickPreferredModel(
  models: readonly { value: string; label: string; description?: string }[],
): string {
  for (const preferred of PREFERRED_MODELS) {
    if (models.some((m) => m.value === preferred)) {
      return preferred;
    }
  }
  const chatModel = models.find(
    (m) => !/(prompt-guard|whisper|tts|playai|orpheus|safeguard|embed)/i.test(m.value),
  );
  return chatModel?.value ?? models[0]?.value ?? '';
}

function buildInitialDraft(
  editingJob: AutoStandupConfig | null,
  defaultConnectionId: string | null,
  aiConnections: readonly AiConnectionSummary[],
): JobDraft {
  if (editingJob) {
    const aiToolKey = resolveToolKeyFromConfig(
      editingJob.aiEngine,
      editingJob.aiConnectionId,
      aiConnections,
    );
    const models = getModelsForToolKey(aiToolKey, aiConnections);
    return {
      name: editingJob.name,
      enabled: editingJob.enabled,
      timezone: editingJob.timezone,
      runTime: editingJob.runTime,
      weekdays: [...editingJob.weekdays],
      reportPlatform: editingJob.reportPlatform,
      parabolConnectionId: editingJob.parabolConnectionId,
      parabolMeetingId: editingJob.parabolMeetingId,
      parabolMeetingName: editingJob.parabolMeetingName,
      parabolPromptId: editingJob.parabolPromptId,
      shareImmediately: editingJob.shareImmediately,
      includePersonal: editingJob.includePersonal,
      includedOrgs: [...editingJob.includedOrgs],
      aiToolKey,
      aiModel: editingJob.aiModel ?? pickPreferredModel(models),
      aiFallbackModels: [...editingJob.aiFallbackModels],
    };
  }

  const defaultAiConn = aiConnections.find((c) => c.status === 'ACTIVE') ?? null;
  const defaultToolKey = defaultAiConn ? `conn:${defaultAiConn.id}` : AUTO_AI_TOOL_KEY;
  const defaultModels = getModelsForToolKey(defaultToolKey, aiConnections);

  return {
    name: '',
    enabled: true,
    timezone: 'Asia/Ho_Chi_Minh',
    runTime: '20:00',
    weekdays: [1, 2, 3, 4, 5],
    reportPlatform: 'PARABOL',
    parabolConnectionId: defaultConnectionId,
    parabolMeetingId: null,
    parabolMeetingName: null,
    parabolPromptId: null,
    shareImmediately: false,
    includePersonal: true,
    includedOrgs: [],
    aiToolKey: defaultToolKey,
    aiModel: pickPreferredModel(defaultModels),
    aiFallbackModels: [],
  };
}

export function AutoStandupJobModal({
  isOpen,
  editingJob,
  accounts,
  aiConnections,
  workspaces,
  parabolConnections,
  onRefreshAiModels,
  onClose,
  onSaved,
}: AutoStandupJobModalProps) {
  const { dict, t } = useTranslation();

  const fallbackParabolConn = useMemo(
    () =>
      parabolConnections.find((c) => c.isActive && c.status === 'ACTIVE') ??
      parabolConnections.find((c) => c.status === 'ACTIVE') ??
      parabolConnections[0] ??
      null,
    [parabolConnections],
  );

  const activeGitAccount = useMemo(
    () => accounts.find((a) => a.isActive) ?? accounts[0] ?? null,
    [accounts],
  );

  const [draft, setDraft] = useState<JobDraft>(() =>
    buildInitialDraft(editingJob, fallbackParabolConn?.id ?? null, aiConnections),
  );
  const [meetings, setMeetings] = useState<ParabolStandupMeeting[]>([]);
  const [meetingsLoaded, setMeetingsLoaded] = useState(false);
  const [isLoadingMeetings, setIsLoadingMeetings] = useState(false);
  const [isRefreshingAi, setIsRefreshingAi] = useState(false);
  const [primaryCheck, setPrimaryCheck] = useState<ModelCheckResult>({ status: 'idle' });
  const [fallbackChecks, setFallbackChecks] = useState<Record<string, ModelCheckResult>>({});

  const defaultPickerToolKey = useMemo(() => {
    const active = aiConnections.find((c) => c.status === 'ACTIVE');
    return active ? `conn:${active.id}` : GITHUB_AI_TOOL_KEY;
  }, [aiConnections]);

  const [fbToolKey, setFbToolKey] = useState<string>(defaultPickerToolKey);
  const [fbModel, setFbModel] = useState<string>(() => {
    const models = getModelsForToolKey(defaultPickerToolKey, aiConnections);
    return pickPreferredModel(models);
  });

  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadMeetings = useCallback(
    async (connectionId: string, refresh = false) => {
      const conn = parabolConnections.find((c) => c.id === connectionId);
      if (!conn || conn.status !== 'ACTIVE') {
        setMeetings([]);
        setMeetingsLoaded(true);
        return;
      }
      setIsLoadingMeetings(true);
      try {
        const res = await api.parabol.listStandups({
          connectionId: conn.id,
          refresh,
        });
        setMeetings(res.meetings);
        setMeetingsLoaded(true);
      } catch {
        setMeetings([]);
        setMeetingsLoaded(true);
      } finally {
        setIsLoadingMeetings(false);
      }
    },
    [parabolConnections],
  );

  useEffect(() => {
    if (!isOpen) return;
    const nextDraft = buildInitialDraft(editingJob, fallbackParabolConn?.id ?? null, aiConnections);
    setDraft(nextDraft);
    setError(null);
    setPrimaryCheck({ status: 'idle' });
    setFallbackChecks({});
    setMeetingsLoaded(false);
    setFbToolKey(defaultPickerToolKey);
    const pickerModels = getModelsForToolKey(defaultPickerToolKey, aiConnections);
    setFbModel(pickPreferredModel(pickerModels));
    const connId = nextDraft.parabolConnectionId ?? fallbackParabolConn?.id ?? '';
    void loadMeetings(connId, false);
  }, [isOpen, editingJob, fallbackParabolConn, aiConnections, defaultPickerToolKey, loadMeetings]);

  const effectiveConnectionId = draft.parabolConnectionId ?? fallbackParabolConn?.id ?? '';
  const selectedConnection = useMemo(
    () => parabolConnections.find((c) => c.id === effectiveConnectionId) ?? null,
    [parabolConnections, effectiveConnectionId],
  );
  const isSelectedAccountMissing = Boolean(draft.parabolConnectionId && !selectedConnection);
  const isAccountUsable = Boolean(selectedConnection && selectedConnection.status === 'ACTIVE');

  const parsedPrimaryAi = useMemo(
    () => parseToolKey(draft.aiToolKey, aiConnections),
    [draft.aiToolKey, aiConnections],
  );

  const aiProviderOptions = useMemo<SelectOption<string>[]>(() => {
    const items: SelectOption<string>[] = [
      {
        value: AUTO_AI_TOOL_KEY,
        label: dict.settingsModal.autoStandupAiAutoOption,
        description: dict.settingsModal.autoStandupAiAutoOptionDesc,
      },
      {
        value: GITHUB_AI_TOOL_KEY,
        label: dict.aiConsole.githubModelsLabel,
        description: dict.aiConsole.githubModelsDesc,
      },
      ...aiConnections.map((conn) => {
        const providerName =
          conn.provider === 'GROQ'
            ? dict.aiConsole.groqProviderLabel
            : dict.aiConsole.geminiProviderLabel;
        return {
          value: `conn:${conn.id}`,
          label: `${providerName} (${conn.label})`,
          description: conn.maskedKey,
          ...(conn.status === 'REVOKED'
            ? { badge: dict.aiConsole.revokedBadge, badgeTone: 'rose' as const }
            : {}),
        };
      }),
    ];
    return items;
  }, [aiConnections, dict]);

  const fallbackProviderOptions = useMemo<SelectOption<string>[]>(
    () => aiProviderOptions.filter((opt) => opt.value !== AUTO_AI_TOOL_KEY),
    [aiProviderOptions],
  );

  const primaryModelOptions = useMemo<SelectOption<string>[]>(() => {
    const base = getModelsForToolKey(draft.aiToolKey, aiConnections);
    if (draft.aiModel && !base.some((m) => m.value === draft.aiModel)) {
      return [{ value: draft.aiModel, label: draft.aiModel }, ...base];
    }
    return base;
  }, [draft.aiToolKey, draft.aiModel, aiConnections]);

  const fallbackPickerModelOptions = useMemo<SelectOption<string>[]>(
    () => getModelsForToolKey(fbToolKey, aiConnections),
    [fbToolKey, aiConnections],
  );

  const availableOrgs = useMemo(() => {
    const orgMap = new Map<string, { login: string; avatarUrl?: string | null }>();
    for (const org of workspaces?.organizations ?? []) {
      orgMap.set(org.login, { login: org.login, avatarUrl: org.avatarUrl });
    }
    for (const login of draft.includedOrgs) {
      if (!orgMap.has(login)) {
        orgMap.set(login, { login });
      }
    }
    return Array.from(orgMap.values());
  }, [workspaces, draft.includedOrgs]);

  const timezoneOptions = useMemo<SelectOption<string>[]>(() => {
    const set = new Set<string>(COMMON_TIMEZONES);
    if (draft.timezone) set.add(draft.timezone);
    return Array.from(set).map((tz) => ({ value: tz, label: tz }));
  }, [draft.timezone]);

  const platformOptions = useMemo<SelectOption<ReportPlatformType>[]>(
    () => [
      {
        value: 'PARABOL',
        label: dict.settingsModal.platformParabolLabel,
        description: dict.settingsModal.platformParabolDesc,
      },
    ],
    [dict.settingsModal.platformParabolLabel, dict.settingsModal.platformParabolDesc],
  );

  const accountOptions = useMemo<SelectOption<string>[]>(() => {
    const opts: SelectOption<string>[] = parabolConnections.map((conn) => ({
      value: conn.id,
      label: conn.parabolName || conn.label,
      description: [conn.parabolEmail, conn.maskedPrefix].filter(Boolean).join(' • '),
      badge:
        conn.status !== 'ACTIVE'
          ? conn.status
          : conn.isActive
            ? dict.settingsModal.autoStandupActiveBadge
            : undefined,
      badgeTone: conn.status !== 'ACTIVE' ? 'amber' : conn.isActive ? 'emerald' : undefined,
    }));

    if (isSelectedAccountMissing && draft.parabolConnectionId) {
      opts.unshift({
        value: draft.parabolConnectionId,
        label: dict.settingsModal.autoStandupAccountPlaceholder,
        description: dict.settingsModal.autoStandupAccountMissingWarning,
        badge: 'MISSING',
        badgeTone: 'rose',
      });
    }

    return opts;
  }, [
    parabolConnections,
    isSelectedAccountMissing,
    draft.parabolConnectionId,
    dict.settingsModal.autoStandupActiveBadge,
    dict.settingsModal.autoStandupAccountPlaceholder,
    dict.settingsModal.autoStandupAccountMissingWarning,
  ]);

  const selectedMeeting = useMemo(
    () => meetings.find((m) => m.id === draft.parabolMeetingId) ?? null,
    [meetings, draft.parabolMeetingId],
  );

  const meetingPrompts = useMemo(() => selectedMeeting?.prompts ?? [], [selectedMeeting]);

  const effectivePromptId = useMemo(() => {
    if (!draft.parabolMeetingId) return '';
    if (draft.parabolPromptId && meetingPrompts.some((p) => p.id === draft.parabolPromptId)) {
      return draft.parabolPromptId;
    }
    return meetingPrompts[0]?.id ?? draft.parabolPromptId ?? '';
  }, [draft.parabolMeetingId, draft.parabolPromptId, meetingPrompts]);

  const isSelectedMeetingMissing = Boolean(
    draft.parabolMeetingId &&
    meetingsLoaded &&
    isAccountUsable &&
    !meetings.some((m) => m.id === draft.parabolMeetingId),
  );

  const isSelectedPromptMissing = Boolean(
    draft.parabolMeetingId &&
    draft.parabolPromptId &&
    meetingsLoaded &&
    isAccountUsable &&
    selectedMeeting &&
    meetingPrompts.length > 0 &&
    !meetingPrompts.some((p) => p.id === draft.parabolPromptId),
  );

  const meetingOptions = useMemo<SelectOption<string>[]>(() => {
    const opts: SelectOption<string>[] = meetings.map((m) => ({
      value: m.id,
      label: m.name,
      description: m.teamName || undefined,
    }));

    if (draft.parabolMeetingId && !meetings.some((m) => m.id === draft.parabolMeetingId)) {
      opts.unshift({
        value: draft.parabolMeetingId,
        label: draft.parabolMeetingName || draft.parabolMeetingId,
        badge: isSelectedMeetingMissing ? 'MISSING' : undefined,
        badgeTone: isSelectedMeetingMissing ? 'rose' : undefined,
      });
    }

    return opts;
  }, [meetings, draft.parabolMeetingId, draft.parabolMeetingName, isSelectedMeetingMissing]);

  const promptOptions = useMemo<SelectOption<string>[]>(() => {
    const opts: SelectOption<string>[] = meetingPrompts.map((p) => ({
      value: p.id,
      label: p.question,
    }));

    if (draft.parabolPromptId && !meetingPrompts.some((p) => p.id === draft.parabolPromptId)) {
      opts.unshift({
        value: draft.parabolPromptId,
        label: draft.parabolPromptId,
        badge: isSelectedPromptMissing ? 'MISSING' : undefined,
        badgeTone: isSelectedPromptMissing ? 'rose' : undefined,
      });
    }

    return opts;
  }, [meetingPrompts, draft.parabolPromptId, isSelectedPromptMissing]);

  const handleSelectAiProvider = (nextKey: string) => {
    const nextModels = getModelsForToolKey(nextKey, aiConnections);
    setDraft((prev) => ({
      ...prev,
      aiToolKey: nextKey,
      aiModel: pickPreferredModel(nextModels),
    }));
    setPrimaryCheck({ status: 'idle' });
  };

  const handleSelectAiModel = (nextModel: string) => {
    setDraft((prev) => ({ ...prev, aiModel: nextModel }));
    setPrimaryCheck({ status: 'idle' });
  };

  const handleRefreshPrimaryModels = async () => {
    if (!parsedPrimaryAi.connectionId) return;
    setIsRefreshingAi(true);
    try {
      await onRefreshAiModels(parsedPrimaryAi.connectionId);
    } finally {
      setIsRefreshingAi(false);
    }
  };

  const handleCheckPrimaryModel = async () => {
    if (!parsedPrimaryAi.engine || !draft.aiModel) return;
    setPrimaryCheck({ status: 'checking' });
    try {
      const res = await api.ai.checkAvailability({
        engine: parsedPrimaryAi.engine,
        connectionId: parsedPrimaryAi.connectionId ?? undefined,
        model: draft.aiModel,
      });
      if (res.available) {
        setPrimaryCheck({ status: 'available', latencyMs: res.latencyMs });
      } else {
        setPrimaryCheck({
          status: 'unavailable',
          reason: res.reason || res.reasonCode || 'Model unavailable',
        });
      }
    } catch (err) {
      setPrimaryCheck({
        status: 'unavailable',
        reason: err instanceof Error ? err.message : 'Check failed',
      });
    }
  };

  const getFallbackKey = (item: AutoStandupAiTarget) =>
    `${item.engine}:${item.connectionId ?? ''}:${item.model}`;

  const handleCheckFallbackModel = async (item: AutoStandupAiTarget) => {
    const key = getFallbackKey(item);
    setFallbackChecks((prev) => ({ ...prev, [key]: { status: 'checking' } }));
    try {
      const res = await api.ai.checkAvailability({
        engine: item.engine,
        connectionId: item.connectionId ?? undefined,
        model: item.model,
      });
      setFallbackChecks((prev) => ({
        ...prev,
        [key]: res.available
          ? { status: 'available', latencyMs: res.latencyMs }
          : {
              status: 'unavailable',
              reason: res.reason || res.reasonCode || 'Model unavailable',
            },
      }));
    } catch (err) {
      setFallbackChecks((prev) => ({
        ...prev,
        [key]: {
          status: 'unavailable',
          reason: err instanceof Error ? err.message : 'Check failed',
        },
      }));
    }
  };

  const handleSelectFallbackProvider = (nextKey: string) => {
    setFbToolKey(nextKey);
    const nextModels = getModelsForToolKey(nextKey, aiConnections);
    setFbModel(pickPreferredModel(nextModels));
  };

  const handleAddFallbackModel = () => {
    const parsed = parseToolKey(fbToolKey, aiConnections);
    if (!parsed.engine || !fbModel) return;
    const newItem: AutoStandupAiTarget = {
      engine: parsed.engine,
      connectionId: parsed.connectionId,
      model: fbModel,
    };
    const newKey = getFallbackKey(newItem);
    const primaryKey = parsedPrimaryAi.engine
      ? `${parsedPrimaryAi.engine}:${parsedPrimaryAi.connectionId ?? ''}:${draft.aiModel}`
      : '';
    if (
      newKey === primaryKey ||
      draft.aiFallbackModels.some((f) => getFallbackKey(f) === newKey) ||
      draft.aiFallbackModels.length >= MAX_FALLBACK_MODELS
    ) {
      return;
    }
    setDraft((prev) => ({
      ...prev,
      aiFallbackModels: [...prev.aiFallbackModels, newItem],
    }));
  };

  const handleRemoveFallbackModel = (index: number) => {
    setDraft((prev) => ({
      ...prev,
      aiFallbackModels: prev.aiFallbackModels.filter((_, idx) => idx !== index),
    }));
  };

  const handleMoveFallbackModel = (index: number, direction: -1 | 1) => {
    setDraft((prev) => {
      const targetIdx = index + direction;
      if (targetIdx < 0 || targetIdx >= prev.aiFallbackModels.length) return prev;
      const next = [...prev.aiFallbackModels];
      const [moved] = next.splice(index, 1);
      next.splice(targetIdx, 0, moved);
      return { ...prev, aiFallbackModels: next };
    });
  };

  const formatTargetProviderName = (item: AutoStandupAiTarget) => {
    if (item.engine === 'GITHUB_MODELS') return dict.aiConsole.githubModelsLabel;
    const conn = aiConnections.find((c) => c.id === item.connectionId);
    const base =
      item.engine === 'GROQ'
        ? dict.aiConsole.groqProviderLabel
        : dict.aiConsole.geminiProviderLabel;
    return conn ? `${base} (${conn.label})` : base;
  };

  const toggleOrg = (login: string) => {
    setDraft((prev) => {
      const exists = prev.includedOrgs.includes(login);
      return {
        ...prev,
        includedOrgs: exists
          ? prev.includedOrgs.filter((item) => item !== login)
          : [...prev.includedOrgs, login],
      };
    });
  };

  const handleSelectAccount = (connectionId: string) => {
    setDraft((prev) => ({
      ...prev,
      parabolConnectionId: connectionId || null,
      parabolMeetingId: null,
      parabolMeetingName: null,
      parabolPromptId: null,
    }));
    setMeetingsLoaded(false);
    if (connectionId) {
      void loadMeetings(connectionId, false);
    }
  };

  const handleSelectMeeting = (meetingId: string) => {
    const found = meetings.find((m) => m.id === meetingId);
    setDraft((prev) => ({
      ...prev,
      parabolMeetingId: meetingId || null,
      parabolMeetingName: found?.name ?? null,
      parabolPromptId: found?.prompts[0]?.id ?? null,
      name: prev.name.trim() ? prev.name : (found?.name ?? ''),
    }));
  };

  const handleSelectPrompt = (promptId: string) => {
    setDraft((prev) => ({
      ...prev,
      parabolPromptId: promptId || null,
    }));
  };

  const toggleWeekday = (day: number) => {
    setDraft((prev) => {
      const exists = prev.weekdays.includes(day);
      if (exists && prev.weekdays.length <= 1) {
        return prev;
      }
      const next = exists
        ? prev.weekdays.filter((d) => d !== day)
        : [...prev.weekdays, day].sort((a, b) => a - b);
      return { ...prev, weekdays: next };
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setError(null);
    try {
      const payload: UpdateAutoStandupConfigInput = {
        name: draft.name.trim() || undefined,
        enabled: draft.enabled,
        timezone: draft.timezone,
        runTime: draft.runTime,
        weekdays: draft.weekdays,
        reportPlatform: draft.reportPlatform,
        parabolConnectionId: effectiveConnectionId || null,
        parabolMeetingId: draft.parabolMeetingId,
        parabolMeetingName: draft.parabolMeetingName,
        parabolPromptId: effectivePromptId || draft.parabolPromptId,
        shareImmediately: draft.shareImmediately,
        includePersonal: draft.includePersonal,
        includedOrgs: draft.includedOrgs,
        aiEngine: parsedPrimaryAi.engine,
        aiConnectionId: parsedPrimaryAi.connectionId,
        aiModel: parsedPrimaryAi.engine ? draft.aiModel || null : null,
        aiFallbackModels: draft.aiFallbackModels,
      };

      const nextState = editingJob
        ? await api.autoStandup.updateJob(editingJob.id, payload)
        : await api.autoStandup.createJob(payload);

      onSaved(nextState.jobs, nextState.cronSync);
    } catch (err) {
      setError(err instanceof Error ? err.message : dict.settingsModal.autoStandupSaveError);
    } finally {
      setIsSaving(false);
    }
  };

  const canAddSelectedFallback = useMemo(() => {
    if (draft.aiFallbackModels.length >= MAX_FALLBACK_MODELS) return false;
    const parsed = parseToolKey(fbToolKey, aiConnections);
    if (!parsed.engine || !fbModel) return false;
    const candidateKey = `${parsed.engine}:${parsed.connectionId ?? ''}:${fbModel}`;
    const primaryKey = parsedPrimaryAi.engine
      ? `${parsedPrimaryAi.engine}:${parsedPrimaryAi.connectionId ?? ''}:${draft.aiModel}`
      : '';
    if (candidateKey === primaryKey) return false;
    return !draft.aiFallbackModels.some((f) => getFallbackKey(f) === candidateKey);
  }, [draft.aiFallbackModels, draft.aiModel, fbToolKey, fbModel, aiConnections, parsedPrimaryAi]);

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      labelledBy="auto-standup-job-modal-title"
      maxWidthClass="max-w-xl"
      dismissible={!isSaving}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 px-6 py-5 border-b border-slate-700/80 shrink-0">
        <div className="flex items-center gap-3.5 min-w-0">
          <div
            className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-sky-400 shrink-0"
            aria-hidden="true"
          >
            <CalendarClock className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2
              id="auto-standup-job-modal-title"
              className="text-base font-semibold text-slate-100 tracking-tight"
            >
              {editingJob
                ? dict.settingsModal.autoStandupEditorEditTitle
                : dict.settingsModal.autoStandupEditorCreateTitle}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
              {dict.settingsModal.autoStandupDesc}
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={isSaving}
          onClick={onClose}
          aria-label={dict.common.close}
          className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-700/80 transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60 disabled:opacity-45"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Form Body + Footer */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        noValidate
        className="flex flex-col flex-1 min-h-0"
      >
        <div className="p-6 space-y-5 overflow-y-auto gp-scroll-area flex-1 min-h-0">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-200"
            >
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="break-words">{error}</span>
            </div>
          )}

          <Input
            id="auto-standup-job-name"
            label={dict.settingsModal.autoStandupJobNameLabel}
            placeholder={dict.settingsModal.autoStandupJobNamePlaceholder}
            value={draft.name}
            onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
            disabled={isSaving}
            maxLength={100}
          />

          <ToggleSwitchRow
            id="settings-auto-standup-enabled"
            label={dict.settingsModal.autoStandupStatusLabel}
            description={
              draft.enabled
                ? dict.settingsModal.autoStandupActiveBadge
                : dict.settingsModal.autoStandupPausedBadge
            }
            checked={draft.enabled}
            disabled={isSaving}
            onChange={(enabled) => setDraft((prev) => ({ ...prev, enabled }))}
            className="rounded-xl bg-[#253349]/60 border border-slate-600/70"
          />

          {/* Schedule & Timezone */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              id="auto-standup-runtime"
              type="time"
              step={60}
              label={dict.settingsModal.autoStandupRunTimeLabel}
              value={draft.runTime}
              onChange={(e) => {
                const nextTime = e.target.value;
                if (nextTime) {
                  setDraft((prev) => ({ ...prev, runTime: nextTime }));
                }
              }}
              disabled={isSaving}
              className="font-mono tabular-nums [color-scheme:dark]"
            />
            <Select
              id="auto-standup-timezone"
              label={dict.settingsModal.autoStandupTimezoneLabel}
              value={draft.timezone}
              options={timezoneOptions}
              onChange={(timezone) => setDraft((prev) => ({ ...prev, timezone }))}
              disabled={isSaving}
            />
          </div>

          {/* Weekdays */}
          <div className="space-y-2">
            <span className="block text-xs font-medium text-slate-300">
              {dict.settingsModal.autoStandupWeekdaysLabel}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {dict.settingsModal.autoStandupWeekdayLabels.map((label, idx) => {
                const dayNum = idx + 1;
                const selected = draft.weekdays.includes(dayNum);
                return (
                  <button
                    key={dayNum}
                    type="button"
                    aria-pressed={selected}
                    disabled={isSaving}
                    onClick={() => toggleWeekday(dayNum)}
                    className={`min-w-[40px] min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer disabled:opacity-50 ${
                      selected
                        ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
                        : 'bg-[#253349]/55 text-slate-400 border-slate-600/75 hover:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* GitHub Scope (Personal + Organizations / Companies as unified chips) */}
          <div className="rounded-xl bg-[#152033]/75 border border-slate-700/80 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                <Building2 className="w-3.5 h-3.5 text-sky-400 shrink-0" aria-hidden="true" />
                <span>{dict.settingsModal.autoStandupScopeSection}</span>
              </div>
              {draft.includedOrgs.length === 0 && (
                <span className="text-xs text-sky-300 font-medium">
                  {dict.settingsModal.autoStandupOrgsAllBadge}
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                aria-pressed={draft.includePersonal}
                disabled={isSaving}
                onClick={() =>
                  setDraft((prev) => ({ ...prev, includePersonal: !prev.includePersonal }))
                }
                className={`inline-flex items-center gap-1.5 min-h-[30px] px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer disabled:opacity-50 ${
                  draft.includePersonal
                    ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
                    : 'bg-[#1B273B]/75 text-slate-300 border-slate-600/75 hover:border-slate-500'
                }`}
              >
                {activeGitAccount?.gitAvatar || workspaces?.personal.avatarUrl ? (
                  <img
                    src={activeGitAccount?.gitAvatar || workspaces?.personal.avatarUrl || ''}
                    alt=""
                    className="w-4 h-4 rounded-sm object-cover shrink-0"
                  />
                ) : (
                  <User className="w-3.5 h-3.5 text-sky-400 shrink-0" aria-hidden="true" />
                )}
                <span>
                  {activeGitAccount
                    ? `${dict.settingsModal.autoStandupPersonalScopeLabel} (@${activeGitAccount.gitUsername})`
                    : dict.settingsModal.autoStandupPersonalScopeLabel}
                </span>
                {draft.includePersonal && (
                  <Check className="w-3 h-3 text-sky-300 shrink-0" aria-hidden="true" />
                )}
              </button>

              {availableOrgs.map((org) => {
                const selected = draft.includedOrgs.includes(org.login);
                return (
                  <button
                    key={org.login}
                    type="button"
                    aria-pressed={selected}
                    disabled={isSaving}
                    onClick={() => toggleOrg(org.login)}
                    className={`inline-flex items-center gap-1.5 min-h-[30px] px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer disabled:opacity-50 ${
                      selected
                        ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
                        : 'bg-[#1B273B]/75 text-slate-300 border-slate-600/75 hover:border-slate-500'
                    }`}
                  >
                    {org.avatarUrl ? (
                      <img
                        src={org.avatarUrl}
                        alt=""
                        className="w-4 h-4 rounded-sm object-cover shrink-0"
                      />
                    ) : (
                      <Building2
                        className="w-3.5 h-3.5 text-indigo-400 shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    <span>{org.login}</span>
                    {selected && (
                      <Check className="w-3 h-3 text-sky-300 shrink-0" aria-hidden="true" />
                    )}
                  </button>
                );
              })}
            </div>

            {availableOrgs.length === 0 && (
              <p className="text-xs text-slate-400">
                {dict.settingsModal.autoStandupNoOrgsDetected}
              </p>
            )}

            <p className="text-xs text-slate-400 leading-relaxed">
              {dict.settingsModal.autoStandupOrgsAllHint}
            </p>
          </div>

          {/* AI Provider, Primary Model, Availability Check & Fallback Models */}
          <div className="rounded-xl bg-[#152033]/75 border border-slate-700/80 p-3.5 space-y-3.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
              <Sparkles className="w-3.5 h-3.5 text-sky-400 shrink-0" aria-hidden="true" />
              <span>{dict.settingsModal.autoStandupAiSection}</span>
            </div>

            <Select
              id="auto-standup-ai-provider"
              label={dict.settingsModal.autoStandupAiProviderLabel}
              value={draft.aiToolKey}
              options={aiProviderOptions}
              onChange={handleSelectAiProvider}
              disabled={isSaving}
            />

            {draft.aiToolKey !== AUTO_AI_TOOL_KEY && (
              <div className="space-y-2.5">
                <Select
                  id="auto-standup-ai-model"
                  label={dict.settingsModal.autoStandupAiModelLabel}
                  labelAction={
                    parsedPrimaryAi.connectionId ? (
                      <button
                        type="button"
                        onClick={() => void handleRefreshPrimaryModels()}
                        disabled={isSaving || isRefreshingAi}
                        className="inline-flex items-center gap-1 text-xs font-medium text-sky-400 hover:text-sky-300 transition-colors cursor-pointer disabled:opacity-45"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${isRefreshingAi ? 'animate-spin' : ''}`}
                          aria-hidden="true"
                        />
                        <span>{dict.aiConsole.refreshModelsBtn}</span>
                      </button>
                    ) : undefined
                  }
                  value={draft.aiModel}
                  options={primaryModelOptions}
                  onChange={handleSelectAiModel}
                  disabled={isSaving || primaryModelOptions.length === 0}
                />

                {/* Check Primary AI Model Button + Live Result */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isSaving || !draft.aiModel || primaryCheck.status === 'checking'}
                    onClick={() => void handleCheckPrimaryModel()}
                    className="inline-flex items-center gap-1.5 min-h-[32px] px-3 py-1 rounded-lg text-xs font-medium text-sky-300 hover:text-sky-200 bg-sky-500/10 hover:bg-sky-500/20 border border-sky-400/30 transition-colors cursor-pointer disabled:opacity-45"
                  >
                    {primaryCheck.status === 'checking' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>
                      {primaryCheck.status === 'checking'
                        ? dict.settingsModal.autoStandupCheckingModelBtn
                        : dict.settingsModal.autoStandupCheckModelBtn}
                    </span>
                  </button>

                  {primaryCheck.status === 'available' && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-300">
                      <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        {t('settingsModal.autoStandupModelAvailableMsg', {
                          ms: primaryCheck.latencyMs ?? 0,
                        })}
                      </span>
                    </span>
                  )}

                  {primaryCheck.status === 'unavailable' && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-rose-300 break-words">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        {t('settingsModal.autoStandupModelUnavailableMsg', {
                          reason: primaryCheck.reason ?? '',
                        })}
                      </span>
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Fallback AI Models */}
            <div className="space-y-2.5 pt-2.5 border-t border-slate-700/75">
              <div>
                <div className="text-xs font-medium text-slate-200">
                  {dict.settingsModal.autoStandupFallbackLabel}
                </div>
                <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                  {dict.settingsModal.autoStandupFallbackDesc}
                </p>
              </div>

              {draft.aiFallbackModels.length === 0 ? (
                <p className="text-xs text-slate-400 italic">
                  {dict.settingsModal.autoStandupFallbackEmptyHint}
                </p>
              ) : (
                <div className="space-y-2">
                  {draft.aiFallbackModels.map((item, idx) => {
                    const fbKey = getFallbackKey(item);
                    const checkState = fallbackChecks[fbKey] ?? { status: 'idle' };
                    return (
                      <div
                        key={fbKey}
                        className="rounded-lg bg-[#1B273B]/80 border border-slate-700/80 px-3 py-2 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="inline-flex items-center justify-center min-w-[22px] px-1 py-0.5 rounded bg-slate-700/80 text-xs font-mono text-sky-300 shrink-0">
                              #{idx + 1}
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs font-mono text-slate-100 truncate">
                                {item.model}
                              </div>
                              <div className="text-xs text-slate-400 truncate">
                                {formatTargetProviderName(item)}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={isSaving || checkState.status === 'checking'}
                              onClick={() => void handleCheckFallbackModel(item)}
                              title={dict.settingsModal.autoStandupCheckModelBtn}
                              aria-label={`${dict.settingsModal.autoStandupCheckModelBtn}: ${item.model}`}
                              className="inline-flex items-center justify-center w-7 h-7 rounded-md text-sky-300 hover:bg-sky-500/15 border border-sky-400/25 cursor-pointer disabled:opacity-45"
                            >
                              {checkState.status === 'checking' ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                              ) : (
                                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={isSaving || idx === 0}
                              onClick={() => handleMoveFallbackModel(idx, -1)}
                              aria-label="Move up"
                              className="inline-flex items-center justify-center w-7 h-7 rounded-md text-slate-300 hover:bg-white/[0.08] border border-white/[0.1] cursor-pointer disabled:opacity-35"
                            >
                              <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              disabled={isSaving || idx === draft.aiFallbackModels.length - 1}
                              onClick={() => handleMoveFallbackModel(idx, 1)}
                              aria-label="Move down"
                              className="inline-flex items-center justify-center w-7 h-7 rounded-md text-slate-300 hover:bg-white/[0.08] border border-white/[0.1] cursor-pointer disabled:opacity-35"
                            >
                              <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() => handleRemoveFallbackModel(idx)}
                              aria-label={dict.common.close}
                              className="inline-flex items-center justify-center w-7 h-7 rounded-md text-rose-300 hover:bg-rose-500/15 border border-rose-500/25 cursor-pointer disabled:opacity-45"
                            >
                              <X className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        {checkState.status === 'available' && (
                          <div className="text-xs text-emerald-300 flex items-center gap-1">
                            <Check className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span>
                              {t('settingsModal.autoStandupModelAvailableMsg', {
                                ms: checkState.latencyMs ?? 0,
                              })}
                            </span>
                          </div>
                        )}
                        {checkState.status === 'unavailable' && (
                          <div className="text-xs text-rose-300 flex items-center gap-1 break-words">
                            <AlertCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span>
                              {t('settingsModal.autoStandupModelUnavailableMsg', {
                                reason: checkState.reason ?? '',
                              })}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {draft.aiFallbackModels.length < MAX_FALLBACK_MODELS && (
                <div className="space-y-2 pt-1">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <Select
                      id="auto-standup-fallback-provider"
                      value={fbToolKey}
                      options={fallbackProviderOptions}
                      onChange={handleSelectFallbackProvider}
                      disabled={isSaving}
                    />
                    <Select
                      id="auto-standup-fallback-model"
                      value={fbModel}
                      options={fallbackPickerModelOptions}
                      onChange={setFbModel}
                      disabled={isSaving || fallbackPickerModelOptions.length === 0}
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={isSaving || !canAddSelectedFallback}
                      onClick={handleAddFallbackModel}
                      className="inline-flex items-center justify-center gap-1.5 min-h-[34px] px-3 rounded-lg text-xs font-medium text-sky-200 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{dict.settingsModal.autoStandupAddFallbackBtn}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Reporting Platform & Connected Account */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              id="auto-standup-platform"
              label={dict.settingsModal.autoStandupPlatformLabel}
              value={draft.reportPlatform}
              options={platformOptions}
              onChange={(reportPlatform) => setDraft((prev) => ({ ...prev, reportPlatform }))}
              disabled={isSaving}
            />
            <Select
              id="auto-standup-account"
              label={dict.settingsModal.autoStandupAccountLabel}
              value={effectiveConnectionId}
              options={accountOptions}
              onChange={handleSelectAccount}
              disabled={isSaving || accountOptions.length === 0}
              placeholder={dict.settingsModal.autoStandupAccountPlaceholder}
            />
          </div>

          {parabolConnections.length === 0 && (
            <p className="text-xs text-amber-300 leading-relaxed">
              {dict.settingsModal.autoStandupNoAccountsWarning}
            </p>
          )}

          {isSelectedAccountMissing && (
            <div className="flex items-start gap-2 p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200 leading-relaxed">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{dict.settingsModal.autoStandupAccountMissingWarning}</span>
            </div>
          )}

          {/* Target Parabol Meeting */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-300">
                {dict.settingsModal.autoStandupMeetingLabel}
              </span>
              <button
                type="button"
                disabled={!isAccountUsable || isLoadingMeetings || isSaving}
                onClick={() => void loadMeetings(effectiveConnectionId, true)}
                className="inline-flex items-center gap-1 text-xs font-medium text-sky-400 hover:text-sky-300 transition-colors cursor-pointer disabled:opacity-45"
              >
                <RefreshCw
                  className={`w-3 h-3 ${isLoadingMeetings ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{dict.settingsModal.autoStandupRefreshMeetingsBtn}</span>
              </button>
            </div>

            <Select
              id="auto-standup-parabol-meeting"
              value={draft.parabolMeetingId ?? ''}
              options={meetingOptions}
              onChange={handleSelectMeeting}
              disabled={!isAccountUsable || isSaving}
              placeholder={dict.settingsModal.autoStandupMeetingPlaceholder}
            />

            {meetingsLoaded && isAccountUsable && meetings.length === 0 && (
              <p className="text-xs text-amber-300 leading-relaxed">
                {dict.settingsModal.autoStandupNoActiveMeetings}
              </p>
            )}

            {isSelectedMeetingMissing && (
              <div className="flex items-start gap-2 p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200 leading-relaxed">
                <AlertTriangle
                  className="w-4 h-4 text-rose-400 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <span>{dict.settingsModal.autoStandupMeetingMissingWarning}</span>
              </div>
            )}
          </div>

          {/* Target Parabol Prompt */}
          {draft.parabolMeetingId && (
            <div className="space-y-2">
              <Select
                id="auto-standup-parabol-prompt"
                label={dict.settingsModal.autoStandupPromptLabel}
                value={effectivePromptId}
                options={promptOptions}
                onChange={handleSelectPrompt}
                disabled={
                  !isAccountUsable || isLoadingMeetings || promptOptions.length === 0 || isSaving
                }
                placeholder={dict.settingsModal.autoStandupPromptPlaceholder}
              />

              {meetingsLoaded &&
                isAccountUsable &&
                selectedMeeting &&
                meetingPrompts.length === 0 && (
                  <p className="text-xs text-amber-300 leading-relaxed">
                    {dict.settingsModal.autoStandupNoPrompts}
                  </p>
                )}

              {isSelectedPromptMissing && (
                <div className="flex items-start gap-2 p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200 leading-relaxed">
                  <AlertTriangle
                    className="w-4 h-4 text-rose-400 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <span>{dict.settingsModal.autoStandupPromptMissingWarning}</span>
                </div>
              )}
            </div>
          )}

          {/* Delivery Mode */}
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-slate-300">
              {dict.settingsModal.autoStandupDeliveryModeLabel}
            </span>
            <SegmentedControl
              ariaLabel={dict.settingsModal.autoStandupDeliveryModeLabel}
              size="sm"
              fullWidth
              value={draft.shareImmediately ? 'share' : 'draft'}
              onChange={(mode) =>
                setDraft((prev) => ({ ...prev, shareImmediately: mode === 'share' }))
              }
              options={[
                { value: 'draft', label: dict.settingsModal.autoStandupModeDraft },
                { value: 'share', label: dict.settingsModal.autoStandupModeShare },
              ]}
              disabled={isSaving}
            />
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 px-6 py-4 border-t border-slate-700/80 bg-[#0F172A]/65 shrink-0">
          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            className="min-h-[36px] px-4 py-1.5 rounded-lg text-xs font-medium text-slate-200 bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.15] cursor-pointer disabled:opacity-50"
          >
            {dict.common.cancel}
          </button>

          <button
            type="submit"
            disabled={isSaving}
            className="gp-cta-shimmer inline-flex items-center gap-2 min-h-[36px] px-5 py-1.5 rounded-lg text-xs font-semibold text-slate-950 bg-sky-500 hover:bg-sky-400 disabled:opacity-50 cursor-pointer"
          >
            {isSaving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>
              {isSaving
                ? dict.settingsModal.autoStandupSavingBtn
                : dict.settingsModal.autoStandupSaveBtn}
            </span>
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
