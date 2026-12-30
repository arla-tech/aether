import {
  AlertCircle,
  ArrowUp,
  AudioLines,
  Check,
  CheckCircle2,
  Clock,
  Mic,
  NotebookPen,
  RefreshCw,
  ShieldAlert,
  Square,
  Terminal,
  XCircle,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { COPY, type AppLanguage } from '../lib/i18n';
import type {
  ChatMessage,
  ParsedSystemCommand,
  ProviderProfile,
} from '../types';
import { MarkdownMessage } from './MarkdownMessage';

export interface VoiceStateView {
  listening: boolean;
  transcribing: boolean;
  interimText: string;
  voiceError: string | null;
  audioLevel: number;
  autoSendVoice: boolean;
  setAutoSendVoice: (v: boolean) => void;
  toggleVoice: () => void;
}

interface AssistantViewProps {
  messages: ChatMessage[];
  sending: boolean;
  providers: ProviderProfile[];
  activeProvider: ProviderProfile;
  activeModel: string;
  hasActiveKey: boolean;
  hasServerGeminiKey: boolean;
  alwaysWaitingMode: boolean;
  hideVoiceControls?: boolean;
  isAndroidApp?: boolean;
  isWeb?: boolean;
  voice: VoiceStateView;
  voiceDraft?: { id: number; text: string } | null;
  onToggleAlwaysWaiting: () => void;
  onSendMessage: (text: string) => void;
  onSelectModel: (providerId: string, model: string) => void;
  onAutoDetectKey: (apiKey: string) => Promise<void>;
  onRefreshProviderLimits: () => Promise<void>;
  onApproveCommand: (messageId: string, commandId: string) => void;
  onDenyCommand: (messageId: string, commandId: string) => void;
  onOpenProviders: () => void;
  onSendMessageToNotes?: (title: string, content: string) => void;
  language: AppLanguage;
}

function commandLabel(cmd: ParsedSystemCommand, language: AppLanguage): string {
  const t = COPY[language].assistant;
  switch (cmd.kind) {
    case 'open_app':
      return `${t.cmdOpenApp} · ${cmd.arg || 'Unknown'}`;
    case 'pause_music':
      return t.cmdPauseMusic;
    case 'unpause_music':
      return t.cmdUnpauseMusic;
    case 'toggle_music':
      return t.cmdToggleMusic;
    case 'vpn_on':
      return t.cmdVpnOn;
    case 'vpn_off':
      return t.cmdVpnOff;
  }
}

function formatCompactTokens(n?: number): string {
  if (!n) return '';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K`;
  return String(n);
}

function formatNum(n?: number): string {
  if (n === undefined || n === null) return '—';
  return n.toLocaleString();
}

function StatusIndicator({ status, language }: { status: ParsedSystemCommand['status']; language: AppLanguage }) {
  const t = COPY[language].assistant;
  if (status === 'executed') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
        <CheckCircle2 className="h-3.5 w-3.5" />
        {t.statusExecuted}
      </span>
    );
  }
  if (status === 'blocked') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 dark:text-red-400">
        <ShieldAlert className="h-3.5 w-3.5" />
        {t.statusBlocked}
      </span>
    );
  }
  if (status === 'denied') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-neutral-400">
        <XCircle className="h-3.5 w-3.5" />
        {t.statusDenied}
      </span>
    );
  }
  if (status === 'error') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 dark:text-red-400">
        <AlertCircle className="h-3.5 w-3.5" />
        {t.statusError}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
      <Clock className="h-3.5 w-3.5" />
      {t.statusPending}
    </span>
  );
}

export function AssistantView({
  messages,
  sending,
  providers,
  activeProvider,
  activeModel,
  hasActiveKey,
  hasServerGeminiKey,
  alwaysWaitingMode,
  hideVoiceControls = false,
  isAndroidApp = false,
  isWeb = false,
  voice,
  voiceDraft,
  onToggleAlwaysWaiting,
  onSendMessage,
  onSelectModel,
  onAutoDetectKey,
  onRefreshProviderLimits,
  onApproveCommand,
  onDenyCommand,
  onOpenProviders,
  onSendMessageToNotes,
  language,
}: AssistantViewProps) {
  const t = COPY[language].assistant;
  const showAlwaysWaiting = !hideVoiceControls && !isWeb;
  const [input, setInput] = useState('');
  const [modelPopoverOpen, setModelPopoverOpen] = useState(false);
  const [limitsPopoverOpen, setLimitsPopoverOpen] = useState(false);
  const [sentNoteMsgId, setSentNoteMsgId] = useState<string | null>(null);
  const [inlineKey, setInlineKey] = useState('');
  const [detectingKey, setDetectingKey] = useState(false);
  const [detectError, setDetectError] = useState<string | null>(null);
  const [refreshingLimits, setRefreshingLimits] = useState(false);

  const modelMenuRef = useRef<HTMLDivElement>(null);
  const limitsMenuRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const {
    listening,
    transcribing,
    interimText,
    voiceError,
    audioLevel,
    autoSendVoice,
    setAutoSendVoice,
    toggleVoice,
  } = voice;

  useEffect(() => {
    if (!voiceDraft?.text) return;
    setInput((prev) => (prev.trim() ? `${prev.trim()} ${voiceDraft.text}` : voiceDraft.text));
  }, [voiceDraft]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (modelMenuRef.current && !modelMenuRef.current.contains(e.target as Node)) {
        setModelPopoverOpen(false);
      }
      if (limitsMenuRef.current && !limitsMenuRef.current.contains(e.target as Node)) {
        setLimitsPopoverOpen(false);
      }
    }
    if (modelPopoverOpen || limitsPopoverOpen) {
      document.addEventListener('mousedown', handleOutside);
    }
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [modelPopoverOpen, limitsPopoverOpen]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || sending || !hasActiveKey) return;
    setInput('');
    onSendMessage(trimmed);
  }

  async function handleInlineAutoDetect(e: React.FormEvent) {
    e.preventDefault();
    const clean = inlineKey.trim();
    if (!clean || detectingKey) return;
    setDetectingKey(true);
    setDetectError(null);
    try {
      await onAutoDetectKey(clean);
      setInlineKey('');
      setModelPopoverOpen(false);
    } catch (err) {
      setDetectError(err instanceof Error ? err.message : 'Unable to detect API key.');
    } finally {
      setDetectingKey(false);
    }
  }

  async function handleRefreshLimits() {
    setRefreshingLimits(true);
    try {
      await onRefreshProviderLimits();
    } finally {
      setRefreshingLimits(false);
    }
  }

  const isProviderReady = (p: ProviderProfile) => {
    if (p.providerType === 'ollama') return true;
    if (p.providerType === 'gemini' && p.useWorkspaceKey && hasServerGeminiKey) return true;
    return p.apiKey.trim().length > 0;
  };

  // Compute remaining ratio for the bottom-right circular gauge ring
  const limits = activeProvider.rateLimits;
  const activeMeta = activeProvider.modelDetails?.[activeModel];
  let quotaRatio = hasActiveKey ? 0.78 : 0.25;
  if (limits?.requestsLimit && limits.requestsRemaining !== undefined) {
    quotaRatio = Math.max(0.05, Math.min(1, limits.requestsRemaining / limits.requestsLimit));
  } else if (limits?.tokensLimit && limits.tokensRemaining !== undefined) {
    quotaRatio = Math.max(0.05, Math.min(1, limits.tokensRemaining / limits.tokensLimit));
  } else if (
    typeof limits?.creditsLimitUsd === 'number' &&
    limits.creditsLimitUsd > 0 &&
    typeof limits?.creditsRemainingUsd === 'number'
  ) {
    quotaRatio = Math.max(0.05, Math.min(1, limits.creditsRemainingUsd / limits.creditsLimitUsd));
  }

  const ringRadius = 10;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - quotaRatio);

  const isEmpty = messages.length === 0;

  const promptDock = (
    <div className="w-full max-w-[660px] mx-auto">
      {!hideVoiceControls && ((showAlwaysWaiting && alwaysWaitingMode) || listening || transcribing || interimText || voiceError) && (
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 px-3 text-xs">
          {voiceError ? (
            <span className="text-red-500 dark:text-red-400">{voiceError}</span>
          ) : transcribing ? (
            <span className="flex items-center gap-2 text-slate-700 dark:text-neutral-200">
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              {t.transcribing}
            </span>
          ) : (
            <div className="flex min-w-0 flex-1 items-center gap-2.5 text-slate-700 dark:text-neutral-200">
              <div className="flex items-end gap-0.5 h-3.5" aria-hidden="true">
                {[0.4, 0.85, 0.6, 1.0, 0.5].map((scale, idx) => (
                  <span
                    key={idx}
                    className="w-0.5 rounded-full bg-slate-900 dark:bg-white transition-transform duration-75"
                    style={{
                      height: '14px',
                      transform: `scaleY(${Math.max(0.25, audioLevel * scale)})`,
                    }}
                  />
                ))}
              </div>
              <span className="truncate">
                {interimText
                  ? `“${interimText}”`
                  : showAlwaysWaiting && alwaysWaitingMode
                    ? t.alwaysWaitingHint
                    : t.listening}
              </span>
            </div>
          )}

          {!(showAlwaysWaiting && alwaysWaitingMode) && (
            <label className="flex items-center gap-1.5 text-slate-500 dark:text-neutral-400 shrink-0">
              <input
                type="checkbox"
                checked={autoSendVoice}
                onChange={(e) => setAutoSendVoice(e.target.checked)}
                className="h-3.5 w-3.5 accent-white"
              />
              <span>{t.autoSend}</span>
            </label>
          )}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className={`spotlight-dock relative rounded-[24px] border border-slate-200/90 bg-white/95 px-4 pt-3.5 pb-3 backdrop-blur-2xl dark:border-white/[0.15] dark:bg-[#222429]/85 ${
          listening ? 'spotlight-dock-listening' : ''
        }`}
      >
        {/* Row 1: Prompt Input + Voice Circle + White Send Circle */}
        <div className="flex items-start gap-3">
          <textarea
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit(e);
              }
            }}
            placeholder={isWeb ? t.placeholderWeb : t.placeholder}
            className="max-h-36 min-h-[36px] flex-1 resize-none bg-transparent py-1 text-[15px] text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-white dark:placeholder:text-neutral-400/90"
          />

          <div className="flex items-center gap-2 shrink-0">
            {!hideVoiceControls && (
              <button
                type="button"
                onClick={toggleVoice}
                disabled={transcribing}
                aria-label={listening ? t.stopVoice : t.voiceToText}
                title={listening ? t.stopVoice : t.voiceToText}
                className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
                  listening
                    ? 'bg-red-600 text-white hover:bg-red-500'
                    : 'bg-slate-200 text-slate-700 hover:bg-slate-300 dark:bg-[#121316] dark:text-neutral-300 dark:hover:bg-[#1A1C20] dark:hover:text-white'
                }`}
              >
                {listening ? <Square className="h-3.5 w-3.5" /> : <Mic className="h-4 w-4" />}
              </button>
            )}

            <button
              type="submit"
              disabled={!input.trim() || sending || !hasActiveKey}
              aria-label={t.sendMessage}
              className="flex h-10 w-10 sm:h-9 sm:w-9 items-center justify-center rounded-full bg-slate-900 text-white transition-all hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-35 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
            >
              <ArrowUp className="h-4 w-4 stroke-[2.25]" />
            </button>
          </div>
        </div>

        {/* Row 2: Choose Model Capsule + Always Waiting Toggle + Bottom-Right Circular Limit Gauge */}
        <div className="mt-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {/* Choose Model Pill Trigger */}
            <div className="relative" ref={modelMenuRef}>
              <button
                type="button"
                onClick={() => {
                  setModelPopoverOpen((o) => !o);
                  setLimitsPopoverOpen(false);
                }}
                className="inline-flex min-h-[36px] items-center gap-2 rounded-full border border-slate-200 bg-slate-100 px-3.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-200/80 whitespace-nowrap dark:border-white/[0.08] dark:bg-[#141518]/90 dark:text-neutral-300 dark:hover:bg-[#1A1C20] dark:hover:text-white"
              >
                <span className="max-w-[52vw] sm:max-w-48 truncate">
                  {hasActiveKey ? activeModel : t.chooseModel}
                </span>
              </button>

            {modelPopoverOpen && (
              <div className="fixed inset-x-3 bottom-28 z-50 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:absolute sm:inset-x-auto sm:bottom-full sm:left-0 sm:z-40 sm:mb-3 sm:w-88 dark:border-white/[0.12] dark:bg-[#141519]">
                <div className="border-b border-slate-200 p-3 dark:border-white/[0.08]">
                  <form onSubmit={handleInlineAutoDetect} className="flex items-center gap-2">
                    <input
                      type="password"
                      value={inlineKey}
                      onChange={(e) => setInlineKey(e.target.value)}
                      placeholder={t.inlineKeyPlaceholder}
                      className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:outline-none dark:border-white/[0.1] dark:bg-black/60 dark:text-white"
                    />
                    <button
                      type="submit"
                      disabled={!inlineKey.trim() || detectingKey}
                      className="rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white disabled:opacity-40 dark:bg-white dark:text-black"
                    >
                      {detectingKey ? '...' : t.add}
                    </button>
                  </form>
                  {detectError && (
                    <p className="mt-1.5 text-[11px] text-red-500">{detectError}</p>
                  )}
                </div>

                <div className="max-h-72 overflow-y-auto py-1">
                  {providers
                    .filter((p) => p.enabled)
                    .map((provider) => {
                      const ready = isProviderReady(provider);
                      return (
                        <div
                          key={provider.id}
                          className="border-b border-slate-100 last:border-b-0 dark:border-white/[0.06]"
                        >
                          <div className="flex items-center justify-between px-3.5 py-1.5 text-[11px] text-slate-500 dark:text-neutral-400">
                            <span className="font-semibold text-slate-800 dark:text-neutral-200">
                              {provider.name}
                            </span>
                            <span>{ready ? `${provider.models.length} ${t.modelsCount}` : t.noKey}</span>
                          </div>
                          <div className="pb-1">
                            {provider.models.map((modelId) => {
                              const isCurrent =
                                provider.id === activeProvider.id && modelId === activeModel;
                              const meta = provider.modelDetails?.[modelId];
                              const ctx = formatCompactTokens(
                                meta?.contextWindow || meta?.inputTokenLimit
                              );
                              return (
                                <button
                                  key={`${provider.id}-${modelId}`}
                                  type="button"
                                  onClick={() => {
                                    onSelectModel(provider.id, modelId);
                                    setModelPopoverOpen(false);
                                  }}
                                  className={`flex w-full items-center justify-between gap-2 px-3.5 py-1.5 text-left font-mono text-xs transition-colors ${
                                    isCurrent
                                      ? 'bg-slate-100 font-semibold text-slate-900 dark:bg-white/[0.12] dark:text-white'
                                      : 'text-slate-700 hover:bg-slate-50 dark:text-neutral-300 dark:hover:bg-white/[0.06]'
                                  }`}
                                >
                                  <span className="truncate">{modelId}</span>
                                  <span className="flex items-center gap-2 shrink-0">
                                    {ctx && (
                                      <span className="text-[11px] text-slate-400 dark:text-neutral-500">
                                        {ctx}
                                      </span>
                                    )}
                                    {isCurrent && <Check className="h-3.5 w-3.5" />}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                </div>

                <div className="border-t border-slate-200 px-3.5 py-2 text-right dark:border-white/[0.08]">
                  <button
                    type="button"
                    onClick={() => {
                      setModelPopoverOpen(false);
                      onOpenProviders();
                    }}
                    className="text-xs font-medium text-slate-600 hover:underline dark:text-neutral-300"
                  >
                    {t.manageKeys}
                  </button>
                </div>
              </div>
            )}
          </div>

          {showAlwaysWaiting && (
            <button
              type="button"
              onClick={onToggleAlwaysWaiting}
              title={
                alwaysWaitingMode
                  ? t.alwaysWaitingTitleOn
                  : t.alwaysWaitingTitleOff
              }
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-all whitespace-nowrap shrink-0 ${
                alwaysWaitingMode
                  ? 'border-slate-900 bg-slate-900 text-white shadow-[0_0_20px_rgba(255,255,255,0.22)] dark:border-white/70 dark:bg-white dark:text-black'
                  : 'border-slate-200 bg-slate-100 text-slate-600 hover:bg-slate-200/80 dark:border-white/[0.08] dark:bg-[#141518]/90 dark:text-neutral-400 dark:hover:bg-[#1A1C20] dark:hover:text-white'
              }`}
            >
              <AudioLines className="h-3.5 w-3.5" />
              <span>{t.alwaysWaiting}</span>
            </button>
          )}
        </div>

          {/* Circular API Limit Ring Gauge */}
          <div className="relative" ref={limitsMenuRef}>
            <button
              type="button"
              onClick={() => {
                setLimitsPopoverOpen((o) => !o);
                setModelPopoverOpen(false);
              }}
              aria-label={language === 'ru' ? 'Посмотреть лимиты модели и API-квоту' : 'Inspect model limits and API quota'}
              title={language === 'ru' ? 'Лимиты API' : 'API Limits & Capacity'}
              className="flex h-9 w-9 items-center justify-center rounded-full transition-opacity hover:opacity-85"
            >
              <svg className="h-7 w-7 -rotate-90" viewBox="0 0 28 28" aria-hidden="true">
                <circle
                  cx="14"
                  cy="14"
                  r={ringRadius}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  className="text-slate-200 dark:text-white/15"
                />
                <circle
                  cx="14"
                  cy="14"
                  r={ringRadius}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                  className={
                    hasActiveKey
                      ? 'text-slate-700 dark:text-neutral-200 transition-all duration-300'
                      : 'text-slate-400 dark:text-neutral-500'
                  }
                />
              </svg>
            </button>

            {limitsPopoverOpen && (
              <div className="fixed inset-x-3 bottom-28 z-50 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl sm:absolute sm:inset-x-auto sm:right-0 sm:bottom-full sm:z-40 sm:mb-3 sm:w-72 dark:border-white/[0.12] dark:bg-[#141519]">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2.5 dark:border-white/[0.08]">
                  <span className="text-xs font-semibold text-slate-900 dark:text-white">
                    {activeProvider.name} {t.apiLimitsTitle}
                  </span>
                  <button
                    type="button"
                    disabled={!hasActiveKey || refreshingLimits}
                    onClick={handleRefreshLimits}
                    className="text-xs font-medium text-slate-600 hover:underline disabled:opacity-40 dark:text-neutral-300"
                  >
                    {refreshingLimits ? t.checking : t.refresh}
                  </button>
                </div>

                <div className="mt-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 dark:text-neutral-400">{t.modelContext}</span>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-white">
                      {activeMeta?.contextWindow || activeMeta?.inputTokenLimit
                        ? `${formatNum(activeMeta.contextWindow || activeMeta.inputTokenLimit)} tok`
                        : '—'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 dark:text-neutral-400">{t.maxOutput}</span>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-white">
                      {activeMeta?.outputTokenLimit ? `${formatNum(activeMeta.outputTokenLimit)} tok` : '—'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 dark:text-neutral-400">{t.requestsLeft}</span>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-white">
                      {limits?.requestsRemaining !== undefined
                        ? `${formatNum(limits.requestsRemaining)}${limits.requestsLimit ? ` / ${formatNum(limits.requestsLimit)}` : ''}`
                        : '—'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 dark:text-neutral-400">{t.tokensLeft}</span>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-white">
                      {limits?.tokensRemaining !== undefined
                        ? `${formatNum(limits.tokensRemaining)}${limits.tokensLimit ? ` / ${formatNum(limits.tokensLimit)}` : ''}`
                        : '—'}
                    </span>
                  </div>
                  {typeof limits?.creditsRemainingUsd === 'number' && (
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500 dark:text-neutral-400">{t.creditsLeft}</span>
                      <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                        ${limits.creditsRemainingUsd.toFixed(2)}
                      </span>
                    </div>
                  )}
                  {limits?.tierLabel && (
                    <div className="pt-1 text-[11px] text-slate-500 dark:text-neutral-500">
                      {limits.tierLabel} · {limits.source}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </form>
    </div>
  );

  return (
    <div className="spotlight-canvas relative flex h-full w-full flex-col overflow-hidden">
      {isEmpty ? (
        isAndroidApp ? (
          <div className="flex flex-1 flex-col justify-between px-3.5 pt-6 pb-4 pb-safe">
            <div className="flex flex-1 flex-col items-center justify-center px-4 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-200 bg-white/90 font-display text-lg font-semibold text-slate-900 shadow-lg dark:border-white/[0.18] dark:bg-[#111216] dark:text-white">
                A
              </div>
              <h1 className="mt-5 font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
                {t.emptyTitle}
              </h1>
              <p className="mt-2 max-w-xs text-sm leading-relaxed text-slate-500 dark:text-neutral-400">
                {t.emptySubtitle}
              </p>
              {!hasActiveKey && (
                <button
                  type="button"
                  onClick={onOpenProviders}
                  className="mt-6 min-h-[44px] rounded-xl border border-slate-200 bg-white/90 px-4 py-2.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-100 dark:border-white/[0.16] dark:bg-white/[0.06] dark:text-white"
                >
                  {t.addKey}
                </button>
              )}
            </div>
            <div className="pt-2">{promptDock}</div>
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-end px-4 sm:px-6 pb-[14vh] sm:pb-[20vh] pb-safe">
            <div className="mb-8 text-center px-4">
              <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-slate-900 dark:text-white">
                {t.emptyTitle}
              </h1>
              <p className="mt-2 text-sm text-slate-500 dark:text-neutral-400">
                {isWeb ? t.emptySubtitleWeb : t.emptySubtitle}
              </p>
            </div>
            {promptDock}
            {!hasActiveKey && (
              <button
                type="button"
                onClick={onOpenProviders}
                className="mt-5 text-xs text-slate-500 transition-colors hover:text-slate-900 dark:text-neutral-400 dark:hover:text-white"
              >
                {t.noKeyHint}
              </button>
            )}
          </div>
        )
      ) : (
        <>
          <div
            className={`flex-1 overflow-y-auto px-4 sm:px-6 pb-5 ${
              isAndroidApp ? 'pt-4' : 'pt-16'
            }`}
          >
            <div className="mx-auto max-w-[660px] space-y-5 sm:space-y-6">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`message-enter flex flex-col ${
                    msg.role === 'user' ? 'items-end' : 'items-start'
                  }`}
                >
                  <div className="mb-1.5 flex items-center gap-2 text-xs text-slate-500 dark:text-neutral-400">
                    <span className="font-medium text-slate-700 dark:text-neutral-300">
                      {msg.role === 'user' ? t.you : msg.providerName || t.assistant}
                    </span>
                    {msg.model && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="max-w-40 truncate font-mono">{msg.model}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{msg.timestamp}</span>
                  </div>

                  <div
                    className={`max-w-[88%] sm:max-w-xl rounded-2xl px-4 py-3 text-[15px] sm:text-sm leading-relaxed ${
                      msg.role === 'user'
                        ? 'whitespace-pre-wrap bg-slate-900 text-white dark:bg-white/15 dark:text-white dark:border dark:border-white/15'
                        : 'border border-slate-200 bg-white/95 text-slate-800 dark:border-white/[0.1] dark:bg-[#141519]/90 dark:text-neutral-100'
                    }`}
                  >
                    {msg.error ? (
                      <div className="flex items-start gap-2 text-red-600 dark:text-red-400">
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>{msg.error}</span>
                      </div>
                    ) : msg.role === 'assistant' ? (
                      <MarkdownMessage content={msg.content} language={language} />
                    ) : (
                      msg.content
                    )}
                  </div>

                  {isAndroidApp && !msg.error && msg.content.trim() && onSendMessageToNotes && (
                    <button
                      type="button"
                      onClick={() => {
                        const clean = msg.content
                          .replace(/\{\{\s*[A-Za-z0-9_]+(?:\s*[:\s]\s*.+?)?\s*\}\}/g, '')
                          .trim();
                        const title =
                          msg.role === 'user'
                            ? language === 'ru'
                              ? 'Запрос Aether'
                              : 'Aether Prompt'
                            : language === 'ru'
                              ? 'Заметка Aether'
                              : 'Aether Note';
                        onSendMessageToNotes(title, clean || msg.content.trim());
                        setSentNoteMsgId(msg.id);
                        window.setTimeout(() => {
                          setSentNoteMsgId((cur) => (cur === msg.id ? null : cur));
                        }, 1800);
                      }}
                      className="mt-1.5 inline-flex min-h-[32px] items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:text-neutral-400 dark:hover:bg-white/[0.08] dark:hover:text-white"
                    >
                      {sentNoteMsgId === msg.id ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          <span>{t.openedNotes}</span>
                        </>
                      ) : (
                        <>
                          <NotebookPen className="h-3.5 w-3.5" />
                          <span>{t.sendToNotes}</span>
                        </>
                      )}
                    </button>
                  )}

                  {msg.commands && msg.commands.length > 0 && (
                    <div className="mt-2.5 w-full max-w-xl space-y-2">
                      {msg.commands.map((cmd) => (
                        <div
                          key={cmd.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white/95 px-3.5 py-2.5 dark:border-white/[0.1] dark:bg-[#111216]/95"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 text-xs font-medium text-slate-900 dark:text-white">
                              <Terminal className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-neutral-400" />
                              <span>{commandLabel(cmd, language)}</span>
                            </div>
                            <div className="mt-0.5 font-mono text-xs text-slate-500 dark:text-neutral-400">
                              {cmd.rawToken}
                            </div>
                            {cmd.reason && (
                              <div className="mt-1 text-xs text-slate-600 dark:text-neutral-400">
                                {cmd.reason}
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-2">
                            <StatusIndicator status={cmd.status} language={language} />
                            {cmd.status === 'pending' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => onApproveCommand(msg.id, cmd.id)}
                                  className="rounded-lg bg-slate-900 px-3 py-1 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap dark:bg-white dark:text-black dark:hover:bg-neutral-200"
                                >
                                  {t.approve}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDenyCommand(msg.id, cmd.id)}
                                  className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap dark:border-white/[0.12] dark:text-neutral-300 dark:hover:bg-white/[0.06]"
                                >
                                  {t.deny}
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}

              {sending && (
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-neutral-400">
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  <span>{t.thinking} {activeModel}...</span>
                </div>
              )}
              <div ref={bottomRef} />
            </div>
          </div>

          <div className={`px-3.5 sm:px-6 pt-2 pb-safe ${isAndroidApp ? 'pb-3.5' : 'pb-7'}`}>
            {promptDock}
          </div>
        </>
      )}
    </div>
  );
}
