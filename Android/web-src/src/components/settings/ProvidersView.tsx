import {
  AlertCircle,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { COPY, type AppLanguage } from '../../lib/i18n';
import type { ProviderProfile } from '../../types';

interface ProvidersViewProps {
  providers: ProviderProfile[];
  activeProviderId: string;
  activeModel: string;
  hasServerGeminiKey: boolean;
  onUpdateProvider: (id: string, patch: Partial<ProviderProfile>) => void;
  onInspectProvider: (id: string) => Promise<void>;
  onAutoDetectKey: (apiKey: string) => Promise<void>;
  onAddCustomProvider: (name: string, baseUrl: string, apiKey: string, initialModel: string) => void;
  onDeleteProvider: (id: string) => void;
  onSelectModel: (providerId: string, model: string) => void;
  embedded?: boolean;
  language: AppLanguage;
}

function formatNum(n?: number): string {
  if (n === undefined || n === null) return '—';
  return n.toLocaleString();
}

export function ProvidersView({
  providers,
  activeProviderId,
  activeModel,
  hasServerGeminiKey,
  onUpdateProvider,
  onInspectProvider,
  onAutoDetectKey,
  onAddCustomProvider,
  onDeleteProvider,
  onSelectModel,
  embedded = false,
  language,
}: ProvidersViewProps) {
  const t = COPY[language].providers;
  const [selectedId, setSelectedId] = useState(activeProviderId || providers[0]?.id);
  const [showKey, setShowKey] = useState(false);
  const [newModelInput, setNewModelInput] = useState('');
  const [fetchingModels, setFetchingModels] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [universalKey, setUniversalKey] = useState('');
  const [detectingUniversal, setDetectingUniversal] = useState(false);
  const [universalMsg, setUniversalMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [showAddCustom, setShowAddCustom] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customUrl, setCustomUrl] = useState('https://');
  const [customKey, setCustomKey] = useState('');
  const [customModel, setCustomModel] = useState('');

  const debounceRef = useRef<number | null>(null);

  const selected = providers.find((p) => p.id === selectedId) ?? providers[0];

  useEffect(() => {
    setSelectedId(activeProviderId);
  }, [activeProviderId]);

  async function handleUniversalDetect(e: React.FormEvent) {
    e.preventDefault();
    const clean = universalKey.trim();
    if (!clean || detectingUniversal) return;
    setDetectingUniversal(true);
    setUniversalMsg(null);
    try {
      await onAutoDetectKey(clean);
      setUniversalKey('');
      setUniversalMsg({
        type: 'ok',
        text: t.keyVerified,
      });
    } catch (err) {
      setUniversalMsg({
        type: 'err',
        text: err instanceof Error ? err.message : t.detectErr,
      });
    } finally {
      setDetectingUniversal(false);
    }
  }

  async function handleFetchModels(targetId?: string) {
    const id = targetId || selected?.id;
    if (!id) return;
    setFetchingModels(true);
    setFetchError(null);
    try {
      await onInspectProvider(id);
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : t.inspectErr);
    } finally {
      setFetchingModels(false);
    }
  }

  function handleKeyInputChange(nextKey: string) {
    if (!selected) return;
    onUpdateProvider(selected.id, {
      apiKey: nextKey,
      verificationStatus: nextKey.trim() ? 'checking' : 'idle',
      verificationError: undefined,
    });

    if (debounceRef.current) {
      window.clearTimeout(debounceRef.current);
    }

    if (nextKey.trim().length >= 12) {
      const targetId = selected.id;
      debounceRef.current = window.setTimeout(() => {
        handleFetchModels(targetId);
      }, 750);
    }
  }

  function handleAddModel(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    const clean = newModelInput.trim();
    if (!clean) return;
    if (!selected.models.includes(clean)) {
      onUpdateProvider(selected.id, { models: [clean, ...selected.models] });
    }
    setNewModelInput('');
  }

  function handleRemoveModel(modelId: string) {
    if (!selected) return;
    onUpdateProvider(selected.id, {
      models: selected.models.filter((m) => m !== modelId),
    });
  }

  function handleCreateCustom(e: React.FormEvent) {
    e.preventDefault();
    if (!customName.trim() || !customUrl.trim() || !customModel.trim()) return;
    onAddCustomProvider(customName.trim(), customUrl.trim(), customKey.trim(), customModel.trim());
    setShowAddCustom(false);
    setCustomName('');
    setCustomUrl('https://');
    setCustomKey('');
    setCustomModel('');
  }

  const limits = selected?.rateLimits;

  const content = (
    <div className={embedded ? 'space-y-6' : 'mx-auto max-w-5xl space-y-6'}>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold tracking-tight text-slate-900 dark:text-white">
            {t.title}
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-neutral-400">
            {t.subtitle}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAddCustom((v) => !v)}
          className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white/95 px-4 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0 dark:border-white/[0.14] dark:bg-[#101115]/90 dark:text-neutral-200 dark:hover:bg-white/[0.08] dark:hover:text-white"
        >
          <Plus className="h-4 w-4" />
          <span>{t.addCustomBtn}</span>
        </button>
      </div>

      {/* Universal Smart Key Auto-Detect */}
      <form
        onSubmit={handleUniversalDetect}
        className="spotlight-dock relative overflow-hidden rounded-[24px] border border-slate-200/90 bg-white/95 p-6 backdrop-blur-xl dark:border-white/[0.14] dark:bg-[#101115]/90"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-1/2 h-[1px] w-2/3 -translate-x-1/2 bg-gradient-to-r from-transparent via-slate-300/80 to-transparent dark:via-white/50"
        />
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <KeyRound className="h-4 w-4 text-slate-700 dark:text-white" />
            <span className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              {t.smartTitle}
            </span>
          </div>
          <span className="text-xs text-slate-500 dark:text-neutral-400">
            Gemini · OpenAI · Anthropic · OpenRouter · Groq · DeepSeek
          </span>
        </div>

        <div className="mt-3.5 flex flex-col gap-2.5 sm:flex-row">
          <input
            type="password"
            value={universalKey}
            onChange={(e) => setUniversalKey(e.target.value)}
            placeholder={t.smartPlaceholder}
            className="flex-1 rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 font-mono text-xs text-slate-900 focus:border-slate-500 focus:outline-none dark:border-white/[0.12] dark:bg-black/70 dark:text-white dark:placeholder:text-neutral-500 dark:focus:border-white/40"
          />
          <button
            type="submit"
            disabled={!universalKey.trim() || detectingUniversal}
            className="rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap shrink-0 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
          >
            {detectingUniversal ? t.inspectingBtn : t.detectBtn}
          </button>
        </div>

        {universalMsg && (
          <p
            className={`mt-2.5 text-xs ${
              universalMsg.type === 'ok'
                ? 'text-slate-800 dark:text-neutral-200'
                : 'text-red-600 dark:text-red-400'
            }`}
          >
            {universalMsg.text}
          </p>
        )}
      </form>

      {showAddCustom && (
        <form
          onSubmit={handleCreateCustom}
          className="rounded-[24px] border border-slate-200/90 bg-white/95 p-6 space-y-4 backdrop-blur-xl dark:border-white/[0.12] dark:bg-[#101115]/90"
        >
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            {t.newCustomTitle}
          </h3>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-neutral-300">
                {t.displayName}
              </label>
              <input
                type="text"
                required
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="e.g. Together AI"
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none dark:border-white/[0.12] dark:bg-black/70 dark:text-white dark:placeholder:text-neutral-500 dark:focus:border-white/40"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-neutral-300">
                {t.baseUrl}
              </label>
              <input
                type="url"
                required
                value={customUrl}
                onChange={(e) => setCustomUrl(e.target.value)}
                placeholder="https://api.together.xyz/v1"
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-slate-500 focus:outline-none dark:border-white/[0.12] dark:bg-black/70 dark:text-white dark:placeholder:text-neutral-500 dark:focus:border-white/40"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-neutral-300">
                {t.apiKey}
              </label>
              <input
                type="password"
                value={customKey}
                onChange={(e) => setCustomKey(e.target.value)}
                placeholder="sk-..."
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-slate-500 focus:outline-none dark:border-white/[0.12] dark:bg-black/70 dark:text-white dark:placeholder:text-neutral-500 dark:focus:border-white/40"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-neutral-300">
                {t.initialModel}
              </label>
              <input
                type="text"
                required
                value={customModel}
                onChange={(e) => setCustomModel(e.target.value)}
                placeholder="meta-llama/Llama-3.3-70B-Instruct-Turbo"
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-slate-500 focus:outline-none dark:border-white/[0.12] dark:bg-black/70 dark:text-white dark:placeholder:text-neutral-500 dark:focus:border-white/40"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddCustom(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-white/[0.12] dark:text-neutral-300 dark:hover:bg-white/[0.06]"
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
            >
              {t.saveProvider}
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[240px_1fr]">
        {/* Provider List */}
        <div className="self-start overflow-hidden rounded-[24px] border border-slate-200/90 bg-white/95 divide-y divide-slate-200 backdrop-blur-xl dark:border-white/[0.12] dark:bg-[#101115]/90 dark:divide-white/[0.07]">
          {providers.map((p) => {
            const ready =
              p.providerType === 'ollama' ||
              p.apiKey.trim().length > 0 ||
              (p.providerType === 'gemini' && p.useWorkspaceKey && hasServerGeminiKey);
            const isSelected = selected?.id === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setSelectedId(p.id);
                  setFetchError(null);
                }}
                className={`flex w-full items-center justify-between px-4 py-3.5 text-left text-sm transition-colors ${
                  isSelected
                    ? 'bg-slate-100 text-slate-900 font-semibold dark:bg-white/[0.1] dark:text-white'
                    : 'text-slate-700 hover:bg-slate-50 dark:text-neutral-300 dark:hover:bg-white/[0.04] dark:hover:text-white'
                }`}
              >
                <span className="truncate font-medium">{p.name}</span>
                <span
                  className={`font-mono text-xs tabular-nums ${
                    p.verificationStatus === 'invalid'
                      ? 'text-red-500 dark:text-red-400'
                      : ready
                        ? 'text-slate-700 dark:text-neutral-200'
                        : 'text-slate-400 dark:text-neutral-500'
                  }`}
                >
                  {p.verificationStatus === 'checking'
                    ? '...'
                    : p.verificationStatus === 'invalid'
                      ? t.error
                      : ready
                        ? `${p.models.length}`
                        : t.noKey}
                </span>
              </button>
            );
          })}
        </div>

        {/* Provider Detail */}
        {selected && (
          <div className="rounded-[24px] border border-slate-200/90 bg-white/95 p-6 space-y-6 backdrop-blur-xl dark:border-white/[0.12] dark:bg-[#101115]/90">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-white/[0.08]">
              <div>
                <div className="flex items-center gap-2.5">
                  <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                    {selected.name}
                  </h3>
                  {selected.verificationStatus === 'valid' && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-neutral-200">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {t.verified}
                    </span>
                  )}
                  {selected.verificationStatus === 'invalid' && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-red-600 dark:text-red-400">
                      <AlertCircle className="h-3.5 w-3.5" />
                      {t.checkFailed}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 font-mono text-xs text-slate-500 dark:text-neutral-400">
                  {selected.baseUrl}
                </p>
              </div>
              {selected.providerType === 'custom' && (
                <button
                  type="button"
                  onClick={() => onDeleteProvider(selected.id)}
                  className="flex items-center gap-1.5 text-xs font-medium text-red-600 hover:underline dark:text-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {t.deleteProvider}
                </button>
              )}
            </div>

            <div className="space-y-4">
              {(selected.providerType === 'ollama' || selected.providerType === 'custom') && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-neutral-300">
                    {t.apiBaseUrl}
                  </label>
                  <input
                    type="text"
                    value={selected.baseUrl}
                    onChange={(e) => onUpdateProvider(selected.id, { baseUrl: e.target.value })}
                    className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-slate-500 focus:outline-none dark:border-white/[0.12] dark:bg-black/70 dark:text-white dark:focus:border-white/40"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-neutral-300">
                  {t.apiKey} {selected.providerType === 'ollama' ? t.optionalOllama : ''}
                </label>
                <div className="mt-1.5 flex items-center gap-2">
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={selected.apiKey}
                    onChange={(e) => handleKeyInputChange(e.target.value)}
                    placeholder={
                      selected.providerType === 'ollama'
                        ? t.ollamaPlaceholder
                        : t.keyPlaceholder
                    }
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-slate-500 focus:outline-none dark:border-white/[0.12] dark:bg-black/70 dark:text-white dark:placeholder:text-neutral-500 dark:focus:border-white/40"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((s) => !s)}
                    aria-label={showKey ? t.hideKey : t.showKey}
                    className="rounded-xl border border-slate-200 p-2 text-slate-600 transition-colors hover:bg-slate-100 dark:border-white/[0.12] dark:text-neutral-300 dark:hover:bg-white/[0.08] dark:hover:text-white"
                  >
                    {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>

                {selected.verificationError && (
                  <p className="mt-1.5 text-xs text-red-600 dark:text-red-400">
                    {selected.verificationError}
                  </p>
                )}

                {selected.providerType === 'gemini' && hasServerGeminiKey && (
                  <label className="mt-2.5 flex items-center gap-2 text-xs text-slate-600 dark:text-neutral-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(selected.useWorkspaceKey)}
                      onChange={(e) =>
                        onUpdateProvider(selected.id, { useWorkspaceKey: e.target.checked })
                      }
                      className="h-3.5 w-3.5 accent-slate-900 dark:accent-white"
                    />
                    <span>{t.useWorkspaceKey}</span>
                  </label>
                )}
              </div>
            </div>

            {/* Live Rate Limits & Quota Summary */}
            <div className="border-t border-slate-200 pt-5 dark:border-white/[0.08]">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                  {t.limitsTitle}
                </h4>
                {limits?.source && (
                  <span className="font-mono text-xs text-slate-500 dark:text-neutral-400">
                    {limits.source}
                  </span>
                )}
              </div>
              <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4">
                <div className="border-t border-slate-200 pt-3 dark:border-white/[0.1]">
                  <div className="text-[11px] text-slate-500 dark:text-neutral-400">
                    {t.requestsLimit}
                  </div>
                  <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                    {formatNum(limits?.requestsLimit)}
                  </div>
                </div>
                <div className="border-t border-slate-200 pt-3 dark:border-white/[0.1]">
                  <div className="text-[11px] text-slate-500 dark:text-neutral-400">
                    {t.requestsLeft}
                  </div>
                  <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                    {formatNum(limits?.requestsRemaining)}
                  </div>
                </div>
                <div className="border-t border-slate-200 pt-3 dark:border-white/[0.1]">
                  <div className="text-[11px] text-slate-500 dark:text-neutral-400">
                    {t.tokensLeft}
                  </div>
                  <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                    {formatNum(limits?.tokensRemaining)}
                  </div>
                </div>
                <div className="border-t border-slate-200 pt-3 dark:border-white/[0.1]">
                  <div className="text-[11px] text-slate-500 dark:text-neutral-400">
                    {t.creditsTier}
                  </div>
                  <div className="mt-1 truncate font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                    {typeof limits?.creditsRemainingUsd === 'number'
                      ? `$${limits.creditsRemainingUsd.toFixed(2)}`
                      : limits?.tierLabel || t.unverified}
                  </div>
                </div>
              </div>
            </div>

            {/* Models Section */}
            <div className="border-t border-slate-200 pt-5 space-y-4 dark:border-white/[0.08]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                  {t.availableModels} ({selected.models.length})
                </h4>
                <button
                  type="button"
                  onClick={() => handleFetchModels()}
                  disabled={fetchingModels}
                  className="flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-white/[0.12] dark:text-neutral-200 dark:hover:bg-white/[0.08]"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${fetchingModels ? 'animate-spin' : ''}`} />
                  <span>{fetchingModels ? t.inspecting : t.refreshModels}</span>
                </button>
              </div>

              {fetchError && (
                <p className="text-xs text-red-600 dark:text-red-400">{fetchError}</p>
              )}

              <form onSubmit={handleAddModel} className="flex items-center gap-2">
                <input
                  type="text"
                  value={newModelInput}
                  onChange={(e) => setNewModelInput(e.target.value)}
                  placeholder={t.addModelPlaceholder}
                  className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-slate-500 focus:outline-none dark:border-white/[0.12] dark:bg-black/70 dark:text-white dark:placeholder:text-neutral-500 dark:focus:border-white/40"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
                >
                  {t.addModel}
                </button>
              </form>

              <div className="max-h-80 overflow-y-auto divide-y divide-slate-200 rounded-xl border border-slate-200 dark:divide-white/[0.06] dark:border-white/[0.08] dark:bg-black/40">
                {selected.models.map((modelId) => {
                  const isActive =
                    activeProviderId === selected.id && activeModel === modelId;
                  const meta = selected.modelDetails?.[modelId];
                  const inLim = meta?.inputTokenLimit || meta?.contextWindow;
                  const outLim = meta?.outputTokenLimit;
                  return (
                    <div
                      key={modelId}
                      className="flex items-center justify-between gap-4 px-3.5 py-2.5 text-xs transition-colors hover:bg-slate-50/70 dark:hover:bg-white/[0.03]"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-mono text-slate-800 dark:text-neutral-200">
                          {modelId}
                        </div>
                        {(inLim || outLim) && (
                          <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500 dark:text-neutral-400">
                            {inLim ? `${formatNum(inLim)} ${t.inTok}` : ''}
                            {inLim && outLim ? ' · ' : ''}
                            {outLim ? `${formatNum(outLim)} ${t.outTok}` : ''}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        {isActive ? (
                          <span className="inline-flex items-center gap-1 font-medium text-slate-900 dark:text-white">
                            <Check className="h-3.5 w-3.5" />
                            {t.active}
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onSelectModel(selected.id, modelId)}
                            className="font-medium text-slate-500 transition-colors hover:text-slate-900 dark:text-neutral-400 dark:hover:text-white"
                          >
                            {t.useModel}
                          </button>
                        )}
                        {selected.models.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveModel(modelId)}
                            aria-label={`Remove ${modelId}`}
                            className="text-slate-400 transition-colors hover:text-red-500 dark:text-neutral-500 dark:hover:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  if (embedded) return content;

  return (
    <div className="spotlight-canvas h-full overflow-y-auto px-4 sm:px-6 pt-6 sm:pt-20 pb-12 pb-safe">
      {content}
    </div>
  );
}
