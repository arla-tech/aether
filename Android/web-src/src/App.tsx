import { Globe, Maximize2, Menu, Minimize2, Minus, PanelTop, QrCode, Smartphone, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { AssistantView } from './components/AssistantView';
import { CustomInstallerView } from './components/CustomInstallerView';
import { DrawerMenu } from './components/DrawerMenu';
import { LicenseModal } from './components/LicenseModal';
import { PairPcModal } from './components/PairPcModal';
import { PhonePairModal } from './components/PhonePairModal';
import { SettingsView } from './components/settings/SettingsView';
import { TopSpotlightBar, type OverlayTelemetryState } from './components/TopSpotlightBar';
import { WebsiteView } from './components/WebsiteView';
import { useVoiceToText } from './hooks/useVoiceToText';
import {
  autoDetectApiKey,
  inspectProviderModels,
  sendAiChat,
} from './lib/aiClient';
import {
  checkNativePcStatus,
  executeOnLocalBridge,
  executeOnNativePc,
  executeOnPairedPc,
  pingLocalBridge,
  pingPairedPc,
  type MediaTelemetry,
  type VpnTelemetry,
} from './lib/bridgeClient';
import {
  buildSystemInstruction,
  parseCommandsFromText,
  validateCommand,
} from './lib/commandParser';
import {
  getDeviceType,
  isStandaloneAndroidApp,
  sendTextToAndroidNotes,
} from './lib/platform';
import { COPY, loadLanguage, saveLanguage, type AppLanguage } from './lib/i18n';
import {
  DEFAULT_APPROVED_APPS,
  DEFAULT_PERMISSIONS,
  DEFAULT_PROVIDERS,
  INITIAL_PC_STATE,
} from './lib/defaults';
import type {
  ApprovedApp,
  AppView,
  AuditEntry,
  ChatMessage,
  CommandKind,
  ConversationThread,
  PairedPcState,
  ParsedSystemCommand,
  PcState,
  ProviderProfile,
  SettingsTab,
  SystemPermissions,
} from './types';

const STORAGE_KEYS = {
  providers: 'relaypc_providers_v1',
  apps: 'relaypc_apps_v2',
  permissions: 'relaypc_permissions_v1',
  threads: 'relaypc_threads_v1',
  activeSelection: 'relaypc_active_model_v1',
  darkMode: 'relaypc_dark_v1',
  pairedPc: 'relaypc_paired_pc_v1',
};

function nowTimeLabel(): string {
  return new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function createEmptyThread(lang: AppLanguage = 'en'): ConversationThread {
  return {
    id: `thread-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: lang === 'ru' ? 'Новый чат' : 'New Chat',
    updatedAt: new Date().toISOString(),
    messages: [],
  };
}

function stripCommandTokens(text: string): string {
  return text.replace(/\{\{\s*[A-Za-z0-9_]+(?:\s*[:\s]\s*.+?)?\s*\}\}/g, '').replace(/\s{2,}/g, ' ').trim();
}

function StandaloneOverlayScreen() {
  const [state, setState] = useState<OverlayTelemetryState>({
    alwaysWaiting: true,
    listening: false,
    transcribing: false,
    sending: false,
    audioLevel: 0,
    liveTranscript: '',
    lastUserPrompt: '',
    lastAiAnswer: '',
    actionSummary: '',
    voiceError: null,
  });

  useEffect(() => {
    document.documentElement.classList.add('dark');
    document.body.style.background = 'transparent';
    document.documentElement.style.background = 'transparent';

    let active = true;
    const poll = async () => {
      try {
        const res = await fetch('/api/overlay/state');
        if (res.ok && active) {
          const data = (await res.json()) as OverlayTelemetryState;
          if (typeof data.darkMode === 'boolean') {
            document.documentElement.classList.toggle('dark', data.darkMode);
          }
          setState(data);
        }
      } catch {
        // Ignore transient local server poll errors
      }
    };

    void poll();
    const timer = window.setInterval(poll, 120);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  async function sendOverlayAction(
    action: 'unfold' | 'toggle_mic' | 'submit_prompt' | 'set_expanded',
    extra?: { prompt?: string; expanded?: boolean }
  ) {
    try {
      await fetch('/api/overlay/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...extra }),
      });
    } catch {
      // Ignore transient errors
    }
  }

  return (
    <TopSpotlightBar
      state={state}
      standaloneOverlay
      onUnfold={() => void sendOverlayAction('unfold')}
      onToggleAlwaysWaiting={() => void sendOverlayAction('toggle_mic')}
      onSendPrompt={(text) => {
        setState((prev) => ({
          ...prev,
          lastUserPrompt: text,
          sending: true,
        }));
        void sendOverlayAction('submit_prompt', { prompt: text });
      }}
      onExpandedChange={(expanded) => {
        void sendOverlayAction('set_expanded', { expanded });
      }}
    />
  );
}

export default function App() {
  const params =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const isStandaloneOverlay = params?.get('overlay') === '1';
  const isStandaloneInstaller = params?.get('installer') === '1';

  if (isStandaloneOverlay) {
    return <StandaloneOverlayScreen />;
  }

  if (isStandaloneInstaller) {
    return <CustomInstallerView standaloneWindow />;
  }

  return <MainApp />;
}

function MainApp() {
  const [darkMode, setDarkMode] = useState<boolean>(() =>
    loadJson<boolean>(STORAGE_KEYS.darkMode, true)
  );
  const isAndroidApp = isStandaloneAndroidApp();
  const [activeView, setActiveView] = useState<AppView>(() => {
    if (
      !isAndroidApp &&
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('site') === '1'
    ) {
      return 'website';
    }
    return 'assistant';
  });
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general');
  const [folded, setFolded] = useState(false);
  const [language, setLanguage] = useState<AppLanguage>(() => loadLanguage());
  const [phonePairOpen, setPhonePairOpen] = useState(false);
  const [pairPcOpen, setPairPcOpen] = useState(false);
  const [licenseOpen, setLicenseOpen] = useState(false);
  const [pairedPc, setPairedPc] = useState<PairedPcState | null>(() =>
    loadJson<PairedPcState | null>(STORAGE_KEYS.pairedPc, null)
  );

  const [providers, setProviders] = useState<ProviderProfile[]>(() =>
    loadJson<ProviderProfile[]>(STORAGE_KEYS.providers, DEFAULT_PROVIDERS)
  );
  const [apps, setApps] = useState<ApprovedApp[]>(() =>
    loadJson<ApprovedApp[]>(STORAGE_KEYS.apps, DEFAULT_APPROVED_APPS)
  );
  const [permissions, setPermissions] = useState<SystemPermissions>(() => ({
    ...DEFAULT_PERMISSIONS,
    ...loadJson<Partial<SystemPermissions>>(STORAGE_KEYS.permissions, DEFAULT_PERMISSIONS),
  }));
  const [threads, setThreads] = useState<ConversationThread[]>(() => {
    const saved = loadJson<ConversationThread[]>(STORAGE_KEYS.threads, []);
    return saved.length > 0 ? saved : [createEmptyThread(loadLanguage())];
  });

  const [activeThreadId, setActiveThreadId] = useState<string>(() => threads[0]?.id || '');
  const [activeSelection, setActiveSelection] = useState<{ providerId: string; model: string }>(() =>
    loadJson(STORAGE_KEYS.activeSelection, {
      providerId: DEFAULT_PROVIDERS[0].id,
      model: DEFAULT_PROVIDERS[0].models[0],
    })
  );

  const [hasServerGeminiKey, setHasServerGeminiKey] = useState(false);
  const [nativePcAvailable, setNativePcAvailable] = useState(false);
  const [nativePcPlatform, setNativePcPlatform] = useState<string | undefined>(undefined);
  const [windowState, setWindowState] = useState<{ maximized: boolean; fullscreen: boolean }>({
    maximized: false,
    fullscreen: false,
  });
  const deviceType = getDeviceType(nativePcAvailable);
  const [sending, setSending] = useState(false);
  const [pcState, setPcState] = useState<PcState>(INITIAL_PC_STATE);
  const [auditLog, setAuditLog] = useState<AuditEntry[]>([]);

  useEffect(() => {
    if (
      !nativePcAvailable &&
      activeView === 'settings' &&
      (settingsTab === 'apps' || settingsTab === 'pc')
    ) {
      setSettingsTab('general');
    }
  }, [nativePcAvailable, activeView, settingsTab]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    localStorage.setItem(STORAGE_KEYS.darkMode, JSON.stringify(darkMode));
  }, [darkMode]);

  useEffect(() => {
    saveLanguage(language);
    document.documentElement.lang = language;
    window.AetherAndroid?.setLanguage?.(language);
  }, [language]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.providers, JSON.stringify(providers));
  }, [providers]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.apps, JSON.stringify(apps));
  }, [apps]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.permissions, JSON.stringify(permissions));
  }, [permissions]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.threads, JSON.stringify(threads));
  }, [threads]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.activeSelection, JSON.stringify(activeSelection));
  }, [activeSelection]);

  useEffect(() => {
    if (pairedPc) {
      localStorage.setItem(STORAGE_KEYS.pairedPc, JSON.stringify(pairedPc));
    } else {
      localStorage.removeItem(STORAGE_KEYS.pairedPc);
    }
  }, [pairedPc]);

  useEffect(() => {
    if (!nativePcAvailable) return;
    fetch('/api/pair/sync-apps', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apps }),
    }).catch(() => {});
  }, [nativePcAvailable, apps]);

  function buildNextPcState(
    prev: PcState,
    media?: MediaTelemetry,
    vpn?: VpnTelemetry,
    extra?: Partial<PcState>
  ): PcState {
    const nextMediaStatus = media ? media.status : prev.mediaStatus;
    const nextMusicPlaying = media ? media.isPlaying : prev.musicPlaying;
    const nextTrack = media
      ? media.title || (media.status === 'none' ? 'No active media session' : prev.currentTrack)
      : prev.currentTrack;

    return {
      ...prev,
      ...extra,
      mediaStatus: nextMediaStatus,
      musicPlaying: nextMusicPlaying,
      currentTrack: nextTrack,
      mediaArtist: media ? media.artist : prev.mediaArtist,
      mediaPlayer: media ? media.player : prev.mediaPlayer,
      vpnConnected: vpn ? vpn.connected : prev.vpnConnected,
      vpnDetail: vpn ? vpn.detail : prev.vpnDetail,
      liveHardwareSynced: Boolean(media || vpn) || prev.liveHardwareSynced,
      lastCheckedAt: nowTimeLabel(),
    };
  }

  async function syncPairedPc(target?: PairedPcState | null): Promise<PcState> {
    const activePair = target === undefined ? pairedPc : target;
    if (!isAndroidApp || !activePair?.host || !activePair?.token) return pcState;
    const res = await pingPairedPc(activePair.host, activePair.token);
    if (res.connected) {
      const nextPair: PairedPcState = {
        ...activePair,
        connected: true,
        pcName: res.pcName || activePair.pcName,
        version: res.version || activePair.version,
        platform: res.platform || activePair.platform,
        apps: res.apps || activePair.apps,
        lastSyncedAt: nowTimeLabel(),
      };
      setPairedPc(nextPair);
      if (res.media) {
        const nextState = buildNextPcState(pcState, res.media, undefined, {
          bridgeConnected: true,
          bridgePlatform: res.platform,
        });
        setPcState((prev) =>
          buildNextPcState(prev, res.media, undefined, {
            bridgeConnected: true,
            bridgePlatform: res.platform,
          })
        );
        return nextState;
      }
    }
    return pcState;
  }

  async function refreshPcState(overrideMode?: SystemPermissions['bridgeMode']): Promise<PcState> {
    if (isAndroidApp && pairedPc?.connected) {
      return syncPairedPc(pairedPc);
    }

    const mode = overrideMode ?? permissions.bridgeMode;
    if (mode === 'native_pc') {
      const status = await checkNativePcStatus(permissions);
      setNativePcAvailable(status.nativePcAvailable);
      setNativePcPlatform(status.platform);
      if (status.nativePcAvailable && (status.media || status.vpn)) {
        const extra = {
          bridgePlatform: status.platform,
          vpnProfile: permissions.vpnProfileName || permissions.vpnBackend,
        };
        const nextState = buildNextPcState(pcState, status.media, status.vpn, extra);
        setPcState((prev) => buildNextPcState(prev, status.media, status.vpn, extra));
        return nextState;
      }
      return pcState;
    }

    if (mode === 'local_bridge') {
      const res = await pingLocalBridge(permissions);
      const extra = {
        bridgeConnected: res.connected,
        bridgePlatform: res.platform,
        vpnProfile: permissions.vpnProfileName || permissions.vpnBackend,
      };
      const nextState = buildNextPcState(pcState, res.media, res.vpn, extra);
      setPcState((prev) => buildNextPcState(prev, res.media, res.vpn, extra));
      return nextState;
    }

    return pcState;
  }

  useEffect(() => {
    fetch('/api/health')
      .then((res) => res.json())
      .then((data: { hasServerGeminiKey?: boolean }) => {
        setHasServerGeminiKey(Boolean(data.hasServerGeminiKey));
      })
      .catch(() => {
        setHasServerGeminiKey(false);
      });

    checkNativePcStatus(permissions).then((status) => {
      setNativePcAvailable(status.nativePcAvailable);
      setNativePcPlatform(status.platform);
      if (status.nativePcAvailable) {
        setActiveView((v) => (v === 'website' ? 'assistant' : v));
        setPermissions((prev) =>
          prev.bridgeMode === 'sandbox' ? { ...prev, bridgeMode: 'native_pc' } : prev
        );
        if (status.media || status.vpn) {
          setPcState((prev) =>
            buildNextPcState(prev, status.media, status.vpn, {
              bridgePlatform: status.platform,
              vpnProfile: permissions.vpnProfileName || permissions.vpnBackend,
            })
          );
        }
      } else if (isAndroidApp && pairedPc?.host && pairedPc?.token) {
        void syncPairedPc(pairedPc);
      } else if (permissions.bridgeMode === 'local_bridge') {
        void refreshPcState('local_bridge');
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeProvider =
    providers.find((p) => p.id === activeSelection.providerId) ?? providers[0];
  const activeModel = activeSelection.model || activeProvider?.models[0] || '';

  const hasActiveKey =
    activeProvider.providerType === 'ollama' ||
    activeProvider.apiKey.trim().length > 0 ||
    (activeProvider.providerType === 'gemini' &&
      Boolean(activeProvider.useWorkspaceKey) &&
      hasServerGeminiKey);

  const activeThread = threads.find((t) => t.id === activeThreadId) ?? threads[0];

  const [voiceDraft, setVoiceDraft] = useState<{ id: number; text: string } | null>(null);
  const handleSendRef = useRef<(text: string) => Promise<void>>(async () => {});
  const hasActiveKeyRef = useRef(hasActiveKey);
  const sendingRef = useRef(sending);
  hasActiveKeyRef.current = hasActiveKey;
  sendingRef.current = sending;

  const voice = useVoiceToText({
    activeProvider,
    providers,
    hasServerGeminiKey,
    enabled: !isAndroidApp,
    alwaysWaiting: nativePcAvailable && permissions.alwaysWaitingMode,
    wakeWordOnly: nativePcAvailable && permissions.wakeWordOnly,
    onTranscriptReady: (transcript, shouldAutoSend) => {
      if (isAndroidApp) return;
      if ((shouldAutoSend || (nativePcAvailable && permissions.alwaysWaitingMode)) && hasActiveKeyRef.current && !sendingRef.current) {
        void handleSendRef.current(transcript);
      } else {
        setVoiceDraft({ id: Date.now(), text: transcript });
      }
    },
  });

  function appendAudit(entry: Omit<AuditEntry, 'id' | 'timestamp'>) {
    setAuditLog((prev) => [
      {
        ...entry,
        id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: nowTimeLabel(),
      },
      ...prev.slice(0, 49),
    ]);
  }

  async function handleInspectProvider(providerId: string) {
    const target = providers.find((p) => p.id === providerId);
    if (!target) return;

    setProviders((prev) =>
      prev.map((p) =>
        p.id === providerId
          ? { ...p, verificationStatus: 'checking', verificationError: undefined }
          : p
      )
    );

    try {
      const result = await inspectProviderModels(target);
      const mergedModels =
        result.models.length > 0
          ? Array.from(new Set([...result.models, ...target.models]))
          : target.models;

      setProviders((prev) =>
        prev.map((p) =>
          p.id === providerId
            ? {
                ...p,
                models: mergedModels,
                modelDetails: { ...(p.modelDetails || {}), ...result.modelDetails },
                rateLimits: result.rateLimits || p.rateLimits,
                verificationStatus: 'valid',
                verificationError: undefined,
                lastVerifiedAt: nowTimeLabel(),
              }
            : p
        )
      );

      if (
        activeSelection.providerId === providerId &&
        result.models.length > 0 &&
        !result.models.includes(activeSelection.model)
      ) {
        setActiveSelection({ providerId, model: result.models[0] });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Verification failed.';
      setProviders((prev) =>
        prev.map((p) =>
          p.id === providerId
            ? { ...p, verificationStatus: 'invalid', verificationError: msg }
            : p
        )
      );
      throw err;
    }
  }

  async function handleAutoDetectKey(apiKey: string) {
    const result = await autoDetectApiKey({ apiKey });
    let matchedProviderId = '';
    let chosenModel = result.models[0] || '';

    setProviders((prev) => {
      const idx = prev.findIndex((p) => p.providerType === result.providerType);
      if (idx === -1) return prev;
      const existing = prev[idx];
      matchedProviderId = existing.id;
      const mergedModels =
        result.models.length > 0
          ? Array.from(new Set([...result.models, ...existing.models]))
          : existing.models;

      const preferred =
        mergedModels.find((m) => m === 'gemini-4-hydrogen') ||
        mergedModels.find((m) => m.includes('gpt-4o') && !m.includes('audio')) ||
        mergedModels.find((m) => m.includes('claude-sonnet')) ||
        mergedModels.find((m) => m.includes('llama-3.3-70b')) ||
        mergedModels[0];
      if (preferred) chosenModel = preferred;

      const updated = [...prev];
      updated[idx] = {
        ...existing,
        apiKey: apiKey.trim(),
        models: mergedModels,
        modelDetails: { ...(existing.modelDetails || {}), ...result.modelDetails },
        rateLimits: result.rateLimits || existing.rateLimits,
        verificationStatus: 'valid',
        verificationError: undefined,
        lastVerifiedAt: nowTimeLabel(),
      };
      return updated;
    });

    if (matchedProviderId && chosenModel) {
      setActiveSelection({ providerId: matchedProviderId, model: chosenModel });
    }
  }

  function applyStateMutation(
    kind: CommandKind,
    matchedAppName?: string,
    media?: MediaTelemetry,
    vpn?: VpnTelemetry
  ) {
    setPcState((prev) => {
      let next = { ...prev };
      if (kind === 'open_app' && matchedAppName) {
        const exists = prev.runningApps.includes(matchedAppName);
        next.runningApps = exists ? prev.runningApps : [...prev.runningApps, matchedAppName];
      }
      if (kind === 'pause_music') {
        next.musicPlaying = false;
        next.mediaStatus = next.mediaStatus === 'none' ? 'paused' : 'paused';
      }
      if (kind === 'unpause_music') {
        next.musicPlaying = true;
        next.mediaStatus = 'playing';
      }
      if (kind === 'toggle_music') {
        next.musicPlaying = !prev.musicPlaying;
        next.mediaStatus = next.musicPlaying ? 'playing' : 'paused';
      }
      if (kind === 'vpn_on') {
        next.vpnConnected = true;
      }
      if (kind === 'vpn_off') {
        next.vpnConnected = false;
      }

      if (media || vpn) {
        next = buildNextPcState(next, media, vpn);
      }
      return next;
    });
  }

  async function executeSingleCommand(
    cmd: ParsedSystemCommand
  ): Promise<ParsedSystemCommand> {
    const check = validateCommand(cmd, apps, permissions, deviceType, pairedPc);
    if (!check.allowed) {
      const reason = check.reason || 'Blocked by security policy.';
      appendAudit({
        rawCommand: cmd.rawToken,
        kind: cmd.kind,
        target: cmd.arg || cmd.kind,
        outcome: 'blocked',
        mode: permissions.bridgeMode,
        detail: reason,
      });
      return { ...cmd, status: 'blocked', reason };
    }

    const targetLabel =
      cmd.kind === 'open_app'
        ? check.matchedApp?.name || cmd.arg || 'App'
        : cmd.kind === 'vpn_on' || cmd.kind === 'vpn_off'
          ? permissions.vpnProfileName || permissions.vpnBackend || 'VPN'
          : 'Music Player';

    if (isAndroidApp && pairedPc?.connected) {
      const res = await executeOnPairedPc(pairedPc.host, pairedPc.token, {
        kind: cmd.kind,
        appName: check.matchedApp?.name || cmd.arg,
        target: check.matchedApp?.target,
      });
      if (!res.ok) {
        appendAudit({
          rawCommand: cmd.rawToken,
          kind: cmd.kind,
          target: targetLabel,
          outcome: 'error',
          mode: 'local_bridge',
          detail: res.detail,
        });
        return {
          ...cmd,
          status: 'error',
          reason: res.detail,
          executionTarget: 'local_bridge',
        };
      }
      applyStateMutation(cmd.kind, check.matchedApp?.name, res.media, res.vpn);
      appendAudit({
        rawCommand: cmd.rawToken,
        kind: cmd.kind,
        target: targetLabel,
        outcome: 'executed',
        mode: 'local_bridge',
        detail: res.detail,
      });
      return {
        ...cmd,
        status: 'executed',
        reason: res.detail,
        executionTarget: 'local_bridge',
      };
    }

    if (permissions.bridgeMode === 'native_pc') {
      const res = await executeOnNativePc(permissions, {
        kind: cmd.kind,
        appName: check.matchedApp?.name || cmd.arg,
        target: check.matchedApp?.target,
      });
      if (!res.ok) {
        appendAudit({
          rawCommand: cmd.rawToken,
          kind: cmd.kind,
          target: targetLabel,
          outcome: 'error',
          mode: 'native_pc',
          detail: res.detail,
        });
        return {
          ...cmd,
          status: 'error',
          reason: res.detail,
          executionTarget: 'native_pc',
        };
      }
      applyStateMutation(cmd.kind, check.matchedApp?.name, res.media, res.vpn);
      appendAudit({
        rawCommand: cmd.rawToken,
        kind: cmd.kind,
        target: targetLabel,
        outcome: 'executed',
        mode: 'native_pc',
        detail: res.detail,
      });
      return {
        ...cmd,
        status: 'executed',
        reason: res.detail,
        executionTarget: 'native_pc',
      };
    }

    if (permissions.bridgeMode === 'local_bridge') {
      const res = await executeOnLocalBridge(permissions, {
        kind: cmd.kind,
        appName: check.matchedApp?.name || cmd.arg,
        target: check.matchedApp?.target,
      });
      if (!res.ok) {
        appendAudit({
          rawCommand: cmd.rawToken,
          kind: cmd.kind,
          target: targetLabel,
          outcome: 'error',
          mode: 'local_bridge',
          detail: res.detail,
        });
        return {
          ...cmd,
          status: 'error',
          reason: res.detail,
          executionTarget: 'local_bridge',
        };
      }
      applyStateMutation(cmd.kind, check.matchedApp?.name, res.media, res.vpn);
      appendAudit({
        rawCommand: cmd.rawToken,
        kind: cmd.kind,
        target: targetLabel,
        outcome: 'executed',
        mode: 'local_bridge',
        detail: res.detail,
      });
      return {
        ...cmd,
        status: 'executed',
        reason: res.detail,
        executionTarget: 'local_bridge',
      };
    }

    applyStateMutation(cmd.kind, check.matchedApp?.name);
    const detail =
      cmd.kind === 'open_app'
        ? `Opened ${check.matchedApp?.name} in Sandbox.`
        : cmd.kind === 'pause_music'
          ? 'Paused music in Sandbox.'
          : cmd.kind === 'unpause_music'
            ? 'Unpaused music in Sandbox.'
            : cmd.kind === 'toggle_music'
              ? 'Toggled music in Sandbox.'
              : cmd.kind === 'vpn_on'
                ? `Connected VPN (${permissions.vpnProfileName || 'Default'}) in Sandbox.`
                : 'Disconnected VPN in Sandbox.';

    appendAudit({
      rawCommand: cmd.rawToken,
      kind: cmd.kind,
      target: targetLabel,
      outcome: 'executed',
      mode: 'sandbox',
      detail,
    });

    return {
      ...cmd,
      status: 'executed',
      reason: detail,
      executionTarget: 'sandbox',
    };
  }

  async function processAssistantReply(
    threadId: string,
    replyText: string,
    providerName: string,
    model: string
  ) {
    const parsed = parseCommandsFromText(replyText);
    const resolvedCommands: ParsedSystemCommand[] = [];

    for (const cmd of parsed) {
      const check = validateCommand(cmd, apps, permissions, deviceType, pairedPc);
      if (!check.allowed) {
        const blockedCmd: ParsedSystemCommand = {
          ...cmd,
          status: 'blocked',
          reason: check.reason || 'Blocked by allowlist.',
        };
        appendAudit({
          rawCommand: cmd.rawToken,
          kind: cmd.kind,
          target: cmd.arg || cmd.kind,
          outcome: 'blocked',
          mode: permissions.bridgeMode,
          detail: blockedCmd.reason || 'Blocked',
        });
        resolvedCommands.push(blockedCmd);
      } else if (permissions.requireConfirmation) {
        resolvedCommands.push({
          ...cmd,
          status: 'pending',
          reason: 'Waiting for user approval.',
        });
      } else {
        const executed = await executeSingleCommand(cmd);
        resolvedCommands.push(executed);
      }
    }

    const assistantMessage: ChatMessage = {
      id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role: 'assistant',
      content: replyText,
      timestamp: nowTimeLabel(),
      model,
      providerName,
      commands: resolvedCommands,
    };

    setThreads((prev) =>
      prev.map((t) =>
        t.id === threadId
          ? {
              ...t,
              updatedAt: new Date().toISOString(),
              messages: [...t.messages, assistantMessage],
            }
          : t
      )
    );
  }

  async function handleSendMessage(text: string) {
    if (!activeThread || sending) return;

    const userMsg: ChatMessage = {
      id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role: 'user',
      content: text,
      timestamp: nowTimeLabel(),
    };

    const nextTitle =
      activeThread.messages.length === 0
        ? text.slice(0, 40) + (text.length > 40 ? '...' : '')
        : activeThread.title;

    const priorHistory = activeThread.messages
      .filter((m) => !m.error)
      .map((m) => ({ role: m.role, content: m.content }));

    setThreads((prev) =>
      prev.map((t) =>
        t.id === activeThread.id
          ? {
              ...t,
              title: nextTitle,
              updatedAt: new Date().toISOString(),
              messages: [...t.messages, userMsg],
            }
          : t
      )
    );

    setSending(true);
    try {
      const latestPcState = await refreshPcState();
      const systemInstruction = buildSystemInstruction(
        apps,
        permissions,
        latestPcState,
        deviceType,
        nativePcPlatform,
        pairedPc
      );
      const { text: reply, rateLimits } = await sendAiChat({
        provider: activeProvider,
        model: activeModel,
        systemInstruction,
        messages: [...priorHistory, { role: 'user', content: text }],
      });

      if (rateLimits) {
        setProviders((prev) =>
          prev.map((p) =>
            p.id === activeProvider.id
              ? { ...p, rateLimits: { ...(p.rateLimits || {}), ...rateLimits } }
              : p
          )
        );
      }

      await processAssistantReply(
        activeThread.id,
        reply || '(Empty response)',
        activeProvider.name,
        activeModel
      );
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Failed to reach AI provider.';
      const errChat: ChatMessage = {
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'assistant',
        content: '',
        error: errorMsg,
        timestamp: nowTimeLabel(),
        model: activeModel,
        providerName: activeProvider.name,
      };
      setThreads((prev) =>
        prev.map((t) =>
          t.id === activeThread.id
            ? { ...t, messages: [...t.messages, errChat] }
            : t
        )
      );
    } finally {
      setSending(false);
    }
  }

  handleSendRef.current = handleSendMessage;

  async function handleApproveCommand(messageId: string, commandId: string) {
    if (!activeThread) return;
    const targetMsg = activeThread.messages.find((m) => m.id === messageId);
    const targetCmd = targetMsg?.commands?.find((c) => c.id === commandId);
    if (!targetCmd) return;

    const updated = await executeSingleCommand(targetCmd);
    setThreads((prev) =>
      prev.map((t) =>
        t.id === activeThread.id
          ? {
              ...t,
              messages: t.messages.map((m) =>
                m.id === messageId
                  ? {
                      ...m,
                      commands: (m.commands || []).map((c) =>
                        c.id === commandId ? updated : c
                      ),
                    }
                  : m
              ),
            }
          : t
      )
    );
  }

  function handleDenyCommand(messageId: string, commandId: string) {
    if (!activeThread) return;
    const targetMsg = activeThread.messages.find((m) => m.id === messageId);
    const targetCmd = targetMsg?.commands?.find((c) => c.id === commandId);

    if (targetCmd) {
      appendAudit({
        rawCommand: targetCmd.rawToken,
        kind: targetCmd.kind,
        target: targetCmd.arg || targetCmd.kind,
        outcome: 'denied',
        mode: permissions.bridgeMode,
        detail: 'Denied by user confirmation gate.',
      });
    }

    setThreads((prev) =>
      prev.map((t) =>
        t.id === activeThread.id
          ? {
              ...t,
              messages: t.messages.map((m) =>
                m.id === messageId
                  ? {
                      ...m,
                      commands: (m.commands || []).map((c) =>
                        c.id === commandId
                          ? { ...c, status: 'denied', reason: 'Denied by user.' }
                          : c
                      ),
                    }
                  : m
              ),
            }
          : t
      )
    );
  }

  async function handleManualAction(
    kind: 'open_app' | 'pause_music' | 'unpause_music' | 'vpn_on' | 'vpn_off',
    arg?: string
  ) {
    if (kind === 'open_app' && deviceType !== 'pc' && !(isAndroidApp && pairedPc?.connected)) {
      return;
    }
    const rawToken =
      kind === 'open_app'
        ? `{{OPEN_APP (${arg || ''})}}`
        : kind === 'pause_music'
          ? '{{PAUSE_MUSIC}}'
          : kind === 'unpause_music'
            ? '{{UNPAUSE_MUSIC}}'
            : kind === 'vpn_on'
              ? '{{VPN_ON}}'
              : '{{VPN_OFF}}';

    await executeSingleCommand({
      id: `manual-${Date.now()}`,
      rawToken,
      kind,
      arg,
      status: 'pending',
    });
  }

  async function handlePingBridge() {
    const res = await pingLocalBridge(permissions);
    setPcState((prev) =>
      buildNextPcState(prev, res.media, res.vpn, {
        bridgeConnected: res.connected,
        bridgePlatform: res.platform,
      })
    );
  }

  function handleSelectModel(providerId: string, model: string) {
    setActiveSelection({ providerId, model });
  }

  function handleNewThread() {
    const next = createEmptyThread(language);
    setThreads((prev) => [next, ...prev]);
    setActiveThreadId(next.id);
  }

  function handleDeleteThread(id: string) {
    setThreads((prev) => {
      const remaining = prev.filter((t) => t.id !== id);
      if (remaining.length === 0) {
        const fresh = createEmptyThread(language);
        setActiveThreadId(fresh.id);
        return [fresh];
      }
      if (activeThreadId === id) {
        setActiveThreadId(remaining[0].id);
      }
      return remaining;
    });
  }

  const configuredProvidersCount = providers.filter(
    (p) =>
      p.providerType === 'ollama' ||
      p.apiKey.trim().length > 0 ||
      (p.providerType === 'gemini' && p.useWorkspaceKey && hasServerGeminiKey)
  ).length;

  const lastUserMsg = [...activeThread.messages].reverse().find((m) => m.role === 'user');
  const lastAiMsg = [...activeThread.messages].reverse().find((m) => m.role === 'assistant');

  const lastCommandAction = (() => {
    const cmd = lastAiMsg?.commands?.[0];
    if (!cmd) return '';
    const isRu = language === 'ru';
    if (cmd.status === 'executed') {
      if (cmd.kind === 'pause_music') return isRu ? 'Музыка на паузе' : 'Music paused';
      if (cmd.kind === 'unpause_music') return isRu ? 'Музыка играет' : 'Music playing';
      if (cmd.kind === 'toggle_music') return isRu ? 'Музыка переключена' : 'Music toggled';
      if (cmd.kind === 'vpn_on') return isRu ? 'VPN включён' : 'VPN connected';
      if (cmd.kind === 'vpn_off') return isRu ? 'VPN выключен' : 'VPN disconnected';
      if (cmd.kind === 'open_app') return isRu ? `Открыто: ${cmd.arg || 'приложение'}` : `Opened ${cmd.arg || 'app'}`;
    }
    if (cmd.status === 'blocked' || cmd.status === 'error') {
      return cmd.reason || (isRu ? 'Действие заблокировано' : 'Action blocked');
    }
    return '';
  })();

  const overlayTelemetry: OverlayTelemetryState = {
    alwaysWaiting: permissions.alwaysWaitingMode,
    listening: voice.listening,
    transcribing: voice.transcribing,
    sending,
    audioLevel: voice.audioLevel,
    liveTranscript: voice.interimText,
    lastUserPrompt: lastUserMsg?.content || '',
    lastAiAnswer: lastAiMsg
      ? lastAiMsg.error
        ? lastAiMsg.error
        : stripCommandTokens(lastAiMsg.content) || lastCommandAction
      : '',
    actionSummary: lastCommandAction,
    voiceError: voice.voiceError,
    activeModel,
    folded,
    darkMode,
    language,
  };

  const lastOverlaySyncRef = useRef(0);
  const lastUnfoldNonceRef = useRef(0);
  const lastToggleMicNonceRef = useRef(0);
  const lastPromptNonceRef = useRef(0);

  function applyOverlayNonceResponse(
    data: {
      unfoldNonce?: number;
      toggleMicNonce?: number;
      promptNonce?: number;
      pendingPrompt?: string;
    } | null
  ) {
    if (!data) return;
    if (typeof data.unfoldNonce === 'number' && data.unfoldNonce > lastUnfoldNonceRef.current) {
      lastUnfoldNonceRef.current = data.unfoldNonce;
      setFolded(false);
    }
    if (
      typeof data.toggleMicNonce === 'number' &&
      data.toggleMicNonce > lastToggleMicNonceRef.current
    ) {
      lastToggleMicNonceRef.current = data.toggleMicNonce;
      setPermissions((prev) => ({
        ...prev,
        alwaysWaitingMode: !prev.alwaysWaitingMode,
      }));
    }
    if (
      typeof data.promptNonce === 'number' &&
      data.promptNonce > lastPromptNonceRef.current &&
      data.pendingPrompt &&
      data.pendingPrompt.trim()
    ) {
      lastPromptNonceRef.current = data.promptNonce;
      const clean = data.pendingPrompt.trim();
      if (hasActiveKeyRef.current && !sendingRef.current) {
        void handleSendRef.current(clean);
      }
    }
  }

  useEffect(() => {
    if (!nativePcAvailable) return;
    const now = Date.now();
    const minGap = voice.listening && !voice.interimText && !sending ? 140 : 0;
    if (minGap > 0 && now - lastOverlaySyncRef.current < minGap) return;
    lastOverlaySyncRef.current = now;

    fetch('/api/overlay/state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(overlayTelemetry),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => applyOverlayNonceResponse(data))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    nativePcAvailable,
    folded,
    darkMode,
    language,
    permissions.alwaysWaitingMode,
    voice.listening,
    voice.transcribing,
    voice.interimText,
    voice.audioLevel,
    voice.voiceError,
    sending,
    lastUserMsg?.id,
    lastAiMsg?.id,
    lastAiMsg?.content,
    lastCommandAction,
    activeModel,
  ]);

  useEffect(() => {
    if (!nativePcAvailable) return;
    let active = true;
    const timer = window.setInterval(() => {
      fetch('/api/overlay/state')
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (active) applyOverlayNonceResponse(data);
        })
        .catch(() => {});
    }, 240);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nativePcAvailable, folded]);

  useEffect(() => {
    if (!isAndroidApp) return;
    window.__aetherSubmitFromOverlay = (prompt: string) => {
      const clean = (prompt || '').trim();
      if (!clean) return;
      if (!hasActiveKeyRef.current) {
        window.AetherAndroid?.updateOverlayState?.(
          clean,
          language === 'ru'
            ? 'API-ключ не настроен. Нажмите ↗, чтобы добавить его в Настройках.'
            : 'No API key configured. Tap ↗ to add one in Settings.',
          activeModel || '',
          false
        );
        return;
      }
      if (sendingRef.current) return;
      void handleSendRef.current(clean);
    };
    return () => {
      delete window.__aetherSubmitFromOverlay;
    };
  }, [isAndroidApp, activeModel, language]);

  useEffect(() => {
    if (!isAndroidApp || !window.AetherAndroid?.updateOverlayState) return;
    window.AetherAndroid.updateOverlayState(
      overlayTelemetry.lastUserPrompt || '',
      overlayTelemetry.lastAiAnswer || '',
      activeModel || '',
      Boolean(sending)
    );
  }, [
    isAndroidApp,
    overlayTelemetry.lastUserPrompt,
    overlayTelemetry.lastAiAnswer,
    activeModel,
    sending,
  ]);

  const hideWebsiteLink = nativePcAvailable || isAndroidApp;

  async function sendWindowAction(
    action: 'minimize' | 'toggle_maximize' | 'toggle_fullscreen' | 'close'
  ) {
    if (action === 'toggle_maximize') {
      setWindowState((prev) => ({
        maximized: prev.fullscreen ? prev.maximized : !prev.maximized,
        fullscreen: false,
      }));
    } else if (action === 'toggle_fullscreen') {
      setWindowState((prev) => ({ ...prev, fullscreen: !prev.fullscreen }));
    }
    try {
      await fetch('/api/window/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
    } catch {
      // Ignore outside Electron desktop shell
    }
  }

  useEffect(() => {
    if (!nativePcAvailable) return;
    const sync = async () => {
      try {
        const res = await fetch('/api/window/state', { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as { maximized?: boolean; fullscreen?: boolean };
        setWindowState({
          maximized: Boolean(data.maximized),
          fullscreen: Boolean(data.fullscreen),
        });
      } catch {
        // Ignore
      }
    };
    void sync();
    window.addEventListener('resize', sync);
    return () => window.removeEventListener('resize', sync);
  }, [nativePcAvailable]);

  function handleSendChatToNotes() {
    if (!activeThread || activeThread.messages.length === 0) return;
    const isRu = language === 'ru';
    const formatted = activeThread.messages
      .filter((m) => !m.error && m.content.trim())
      .map((m) => {
        const clean = stripCommandTokens(m.content) || m.content.trim();
        const sender = m.role === 'user' ? (isRu ? 'Вы' : 'You') : m.providerName || 'Aether';
        return `${sender}:\n${clean}`;
      })
      .join('\n\n');
    if (!formatted) return;
    sendTextToAndroidNotes(
      activeThread.title || (isRu ? 'Диалог Aether' : 'Aether Conversation'),
      formatted
    );
  }

  function handleFoldToTopBar() {
    if (isAndroidApp && window.AetherAndroid?.minimizeToOverlay) {
      window.AetherAndroid.minimizeToOverlay();
      return;
    }
    if (!nativePcAvailable) return;
    setFolded(true);
  }

  function handleFoldOrMinimize() {
    if (isAndroidApp && window.AetherAndroid?.minimizeToOverlay) {
      window.AetherAndroid.minimizeToOverlay();
      return;
    }
    if (!nativePcAvailable) return;
    setFolded(true);
  }

  useEffect(() => {
    if (!nativePcAvailable && !isAndroidApp) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        if (isAndroidApp && window.AetherAndroid?.minimizeToOverlay) {
          window.AetherAndroid.minimizeToOverlay();
        } else if (nativePcAvailable) {
          setFolded((f) => !f);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isAndroidApp, nativePcAvailable]);

  const chromeText = COPY[language].pcTitlebar;

  return (
    <div className="relative flex h-dvh w-screen flex-col overflow-hidden bg-slate-50 text-slate-900 dark:bg-black dark:text-white">
      {nativePcAvailable && folded ? (
        <div
          className="h-full w-full bg-slate-950/15 dark:bg-black/95 transition-colors"
          onDoubleClick={() => setFolded(false)}
        >
          <TopSpotlightBar
            state={overlayTelemetry}
            language={language}
            hasActiveKey={hasActiveKey}
            onUnfold={() => setFolded(false)}
            onToggleAlwaysWaiting={() =>
              setPermissions((prev) => ({
                ...prev,
                alwaysWaitingMode: !prev.alwaysWaitingMode,
              }))
            }
            onSendPrompt={(text) => void handleSendMessage(text)}
          />
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 px-6 text-center">
            <p className="text-xs text-slate-500 dark:text-neutral-600 select-none">
              {chromeText.foldedNotice}
            </p>
          </div>
        </div>
      ) : (
        <>
          {isAndroidApp ? (
            <header className="pt-safe shrink-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-xl dark:border-white/[0.08] dark:bg-black/85">
              <div className="flex h-14 items-center justify-between gap-3 px-2.5">
                <button
                  type="button"
                  onClick={() => setDrawerOpen(true)}
                  aria-label={chromeText.openMenu}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-700 transition-colors hover:bg-slate-200/70 dark:text-white dark:hover:bg-white/[0.1]"
                >
                  <Menu className="h-5 w-5 stroke-[2]" />
                </button>

                <div className="min-w-0 flex-1 text-center">
                  <div className="font-display text-sm font-semibold tracking-tight text-slate-900 dark:text-white">
                    {activeView === 'settings' ? COPY[language].settings.hubTitle : 'Aether'}
                  </div>
                  {activeView === 'assistant' && hasActiveKey && (
                    <div className="truncate font-mono text-[11px] text-slate-500 dark:text-neutral-400">
                      {activeModel}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setPairPcOpen(true)}
                    aria-label={
                      pairedPc?.connected
                        ? `${chromeText.pairedWith} ${pairedPc.pcName}`
                        : chromeText.pairPc
                    }
                    title={
                      pairedPc?.connected
                        ? `${chromeText.pairedWith} ${pairedPc.pcName}`
                        : chromeText.pairPcTitle
                    }
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-colors ${
                      pairedPc?.connected
                        ? 'bg-slate-900 text-white hover:bg-slate-800 dark:bg-white dark:text-black dark:hover:bg-neutral-200'
                        : 'text-slate-700 hover:bg-slate-200/70 dark:text-neutral-200 dark:hover:bg-white/[0.1]'
                    }`}
                  >
                    <QrCode className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleFoldOrMinimize}
                    aria-label={chromeText.minToBar}
                    title={chromeText.minToBar}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-700 transition-colors hover:bg-slate-200/70 dark:text-neutral-200 dark:hover:bg-white/[0.1]"
                  >
                    <Minimize2 className="h-5 w-5" />
                  </button>
                </div>
              </div>
            </header>
          ) : nativePcAvailable ? (
            <header
              onDoubleClick={() => void sendWindowAction('toggle_maximize')}
              className="app-drag shrink-0 z-40 flex h-11 w-full items-center justify-between border-b border-slate-200/75 bg-white/90 px-2 backdrop-blur-xl select-none dark:border-white/[0.08] dark:bg-[#060607]/90"
            >
              <div className="app-no-drag flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setDrawerOpen(true)}
                  aria-label={chromeText.openMenu}
                  title={chromeText.menu}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-700 transition-colors hover:bg-slate-200/80 dark:text-neutral-200 dark:hover:bg-white/[0.1] dark:hover:text-white"
                >
                  <Menu className="h-4.5 w-4.5 stroke-[2]" />
                </button>
                <div className="pointer-events-none flex items-baseline gap-2 pl-1">
                  <span className="font-display text-xs font-semibold tracking-tight text-slate-900 dark:text-white">
                    Aether
                  </span>
                  <span className="font-mono text-[10px] text-slate-400 dark:text-neutral-500">
                    v1.0.000
                  </span>
                </div>
              </div>

              <div className="app-no-drag flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setPhonePairOpen(true)}
                  aria-label={chromeText.addPhone}
                  title={chromeText.addPhoneTitle}
                  className="mr-1 flex h-7 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:border-white/[0.12] dark:bg-white/[0.04] dark:text-neutral-200 dark:hover:bg-white/[0.1] dark:hover:text-white"
                >
                  <Smartphone className="h-3.5 w-3.5" />
                  <span>{chromeText.addPhone}</span>
                </button>
                <button
                  type="button"
                  onClick={handleFoldOrMinimize}
                  aria-label={chromeText.foldTopBar}
                  title={chromeText.foldTopBarTitle}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-200/80 hover:text-slate-900 dark:text-neutral-400 dark:hover:bg-white/[0.1] dark:hover:text-white"
                >
                  <PanelTop className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void sendWindowAction('minimize')}
                  aria-label={chromeText.minimizeLabel}
                  title={chromeText.minimize}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-200/80 hover:text-slate-900 dark:text-neutral-400 dark:hover:bg-white/[0.1] dark:hover:text-white"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void sendWindowAction('toggle_maximize')}
                  aria-label={
                    windowState.maximized || windowState.fullscreen
                      ? chromeText.exitFullscreen
                      : chromeText.maximize
                  }
                  title={
                    windowState.maximized || windowState.fullscreen
                      ? chromeText.restoreTitle
                      : chromeText.maximizeTitle
                  }
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-200/80 hover:text-slate-900 dark:text-neutral-400 dark:hover:bg-white/[0.1] dark:hover:text-white"
                >
                  {windowState.maximized || windowState.fullscreen ? (
                    <Minimize2 className="h-3.5 w-3.5" />
                  ) : (
                    <Maximize2 className="h-3.5 w-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void sendWindowAction('close')}
                  aria-label={chromeText.closeLabel}
                  title={chromeText.close}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-red-500/15 hover:text-red-600 dark:text-neutral-400 dark:hover:bg-red-500/20 dark:hover:text-red-400"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </header>
          ) : (
            <>
              {/* Minimalist Top-Left Hamburger Menu Button (hidden on website landing view) */}
              {activeView !== 'website' && (
                <button
                  type="button"
                  onClick={() => setDrawerOpen(true)}
                  aria-label={chromeText.openMenu}
                  className="fixed top-4 left-4 z-40 flex h-10 w-10 items-center justify-center rounded-xl text-slate-700 transition-colors hover:bg-slate-200/70 dark:text-white dark:hover:bg-white/[0.1]"
                >
                  <Menu className="h-6 w-6 stroke-[2]" />
                </button>
              )}

              {/* Minimalist Top-Right Website Button (web-only, hidden on website landing view) */}
              {activeView !== 'website' && !hideWebsiteLink && (
                <div className="fixed top-4 right-4 z-40 flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setActiveView('website')}
                    aria-label={chromeText.openWebsite}
                    title={chromeText.websiteDownload}
                    className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-700 transition-colors hover:bg-slate-200/70 dark:text-neutral-300 dark:hover:bg-white/[0.1] dark:hover:text-white"
                  >
                    <Globe className="h-5 w-5" />
                  </button>
                </div>
              )}
            </>
          )}

          <DrawerMenu
            open={drawerOpen}
            onClose={() => setDrawerOpen(false)}
            activeView={activeView}
            onSelectView={setActiveView}
            threads={threads}
            activeThreadId={activeThread.id}
            onSelectThread={setActiveThreadId}
            onNewThread={handleNewThread}
            onDeleteThread={handleDeleteThread}
            apps={apps}
            permissions={permissions}
            pcState={pcState}
            auditLog={auditLog}
            onManualAction={handleManualAction}
            onRefreshPcState={() => refreshPcState().then(() => undefined)}
            hideWebsiteLink={false}
            isAndroidApp={isAndroidApp}
            showOpenApps={nativePcAvailable}
            onMinimizeToOverlay={isAndroidApp ? handleFoldOrMinimize : undefined}
            onFoldToTopBar={nativePcAvailable ? handleFoldToTopBar : undefined}
            onSendChatToNotes={
              isAndroidApp && activeThread.messages.some((m) => !m.error && m.content.trim())
                ? handleSendChatToNotes
                : undefined
            }
            onOpenAddPhone={nativePcAvailable ? () => setPhonePairOpen(true) : undefined}
            pairedPc={pairedPc}
            onOpenPairPc={isAndroidApp ? () => setPairPcOpen(true) : undefined}
            onDisconnectPairedPc={
              isAndroidApp
                ? () => {
                    setPairedPc(null);
                  }
                : undefined
            }
            onSyncPairedPc={
              isAndroidApp && pairedPc?.connected ? () => syncPairedPc(pairedPc).then(() => undefined) : undefined
            }
            language={language}
          />

          <main className="min-h-0 flex-1 w-full">
            {activeView === 'website' && (
              <WebsiteView
                language={language}
                onChangeLanguage={setLanguage}
                onOpenAssistant={() => setActiveView('assistant')}
                onOpenProviders={() => {
                  setSettingsTab('providers');
                  setActiveView('settings');
                }}
              />
            )}

            {activeView === 'assistant' && (
              <AssistantView
                language={language}
                messages={activeThread.messages}
                sending={sending}
                providers={providers}
                activeProvider={activeProvider}
                activeModel={activeModel}
                hasActiveKey={hasActiveKey}
                hasServerGeminiKey={hasServerGeminiKey}
                alwaysWaitingMode={nativePcAvailable && permissions.alwaysWaitingMode}
                hideVoiceControls={isAndroidApp}
                isAndroidApp={isAndroidApp}
                isWeb={!nativePcAvailable && !isAndroidApp}
                voice={voice}
                voiceDraft={voiceDraft}
                onToggleAlwaysWaiting={() =>
                  setPermissions((prev) => ({
                    ...prev,
                    alwaysWaitingMode: !prev.alwaysWaitingMode,
                  }))
                }
                onSendMessage={handleSendMessage}
                onSelectModel={handleSelectModel}
                onAutoDetectKey={handleAutoDetectKey}
                onRefreshProviderLimits={() => handleInspectProvider(activeProvider.id)}
                onApproveCommand={handleApproveCommand}
                onDenyCommand={handleDenyCommand}
                onOpenProviders={() => {
                  setSettingsTab('providers');
                  setActiveView('settings');
                }}
                onSendMessageToNotes={isAndroidApp ? sendTextToAndroidNotes : undefined}
              />
            )}

            {activeView === 'settings' && (
              <SettingsView
                activeTab={settingsTab}
                onSelectTab={setSettingsTab}
                language={language}
                onChangeLanguage={setLanguage}
                darkMode={darkMode}
                onToggleDarkMode={() => setDarkMode((d) => !d)}
                onOpenLicense={() => setLicenseOpen(true)}
                isAndroidApp={isAndroidApp}
                nativePcAvailable={nativePcAvailable}
                nativePcPlatform={nativePcPlatform}
                providers={providers}
                activeProviderId={activeProvider.id}
                activeModel={activeModel}
                hasServerGeminiKey={hasServerGeminiKey}
                configuredProvidersCount={configuredProvidersCount}
                onUpdateProvider={(id, patch) =>
                  setProviders((prev) =>
                    prev.map((p) => (p.id === id ? { ...p, ...patch } : p))
                  )
                }
                onInspectProvider={handleInspectProvider}
                onAutoDetectKey={handleAutoDetectKey}
                onAddCustomProvider={(name, baseUrl, apiKey, initialModel) => {
                  const newProv: ProviderProfile = {
                    id: `prov-custom-${Date.now()}`,
                    name,
                    providerType: 'custom',
                    apiKey,
                    baseUrl,
                    models: [initialModel],
                    enabled: true,
                  };
                  setProviders((prev) => [...prev, newProv]);
                  setActiveSelection({ providerId: newProv.id, model: initialModel });
                }}
                onDeleteProvider={(id) => {
                  setProviders((prev) => prev.filter((p) => p.id !== id));
                  if (activeSelection.providerId === id) {
                    setActiveSelection({
                      providerId: providers[0].id,
                      model: providers[0].models[0],
                    });
                  }
                }}
                onSelectModel={handleSelectModel}
                permissions={permissions}
                apps={apps}
                pcState={pcState}
                onUpdatePermissions={(patch) =>
                  setPermissions((prev) => ({ ...prev, ...patch }))
                }
                onPingBridge={handlePingBridge}
                onAddApp={(app) =>
                  setApps((prev) => [
                    ...prev,
                    { ...app, id: `app-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` },
                  ])
                }
                onToggleApp={(id) =>
                  setApps((prev) =>
                    prev.map((a) => (a.id === id ? { ...a, enabled: !a.enabled } : a))
                  )
                }
                onDeleteApp={(id) => setApps((prev) => prev.filter((a) => a.id !== id))}
              />
            )}
          </main>
        </>
      )}

      <PhonePairModal
        open={phonePairOpen}
        onClose={() => setPhonePairOpen(false)}
        approvedAppsCount={apps.filter((a) => a.enabled).length}
        language={language}
      />

      <PairPcModal
        open={pairPcOpen}
        onClose={() => setPairPcOpen(false)}
        language={language}
        onPaired={(nextPair, media) => {
          setPairedPc(nextPair);
          if (media) {
            setPcState((prev) =>
              buildNextPcState(prev, media, undefined, {
                bridgeConnected: true,
                bridgePlatform: nextPair.platform,
              })
            );
          }
        }}
      />
      <LicenseModal open={licenseOpen} onClose={() => setLicenseOpen(false)} language={language} />
    </div>
  );
}
