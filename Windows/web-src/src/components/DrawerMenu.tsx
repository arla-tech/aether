import {
  Globe,
  MessageSquare,
  Minimize2,
  NotebookPen,
  PanelTop,
  Pause,
  Play,
  Plus,
  QrCode,
  RefreshCw,
  Settings,
  ShieldCheck,
  ShieldOff,
  Smartphone,
  Trash2,
  Unlink,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { COPY, type AppLanguage } from '../lib/i18n';
import type {
  ApprovedApp,
  AppView,
  AuditEntry,
  ConversationThread,
  PairedPcState,
  PcState,
  SystemPermissions,
} from '../types';

interface DrawerMenuProps {
  open: boolean;
  onClose: () => void;
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  threads: ConversationThread[];
  activeThreadId: string;
  onSelectThread: (id: string) => void;
  onNewThread: () => void;
  onDeleteThread: (id: string) => void;
  apps: ApprovedApp[];
  permissions: SystemPermissions;
  pcState: PcState;
  auditLog: AuditEntry[];
  onManualAction: (
    kind: 'open_app' | 'pause_music' | 'unpause_music' | 'vpn_on' | 'vpn_off',
    arg?: string
  ) => void;
  onRefreshPcState: () => Promise<void>;
  hideWebsiteLink?: boolean;
  isAndroidApp?: boolean;
  showOpenApps?: boolean;
  onMinimizeToOverlay?: () => void;
  onFoldToTopBar?: () => void;
  onSendChatToNotes?: () => void;
  onOpenAddPhone?: () => void;
  pairedPc?: PairedPcState | null;
  onOpenPairPc?: () => void;
  onDisconnectPairedPc?: () => void;
  onSyncPairedPc?: () => Promise<void>;
  language: AppLanguage;
}

export function DrawerMenu({
  open,
  onClose,
  activeView,
  onSelectView,
  threads,
  activeThreadId,
  onSelectThread,
  onNewThread,
  onDeleteThread,
  apps,
  permissions,
  pcState,
  auditLog,
  onManualAction,
  onRefreshPcState,
  hideWebsiteLink = false,
  isAndroidApp = false,
  showOpenApps = false,
  onMinimizeToOverlay,
  onFoldToTopBar,
  onSendChatToNotes,
  onOpenAddPhone,
  pairedPc,
  onOpenPairPc,
  onDisconnectPairedPc,
  onSyncPairedPc,
  language,
}: DrawerMenuProps) {
  const [syncing, setSyncing] = useState(false);

  if (!open) return null;

  const t = COPY[language].drawer;
  const navT = COPY[language].nav;

  async function handleSyncClick() {
    setSyncing(true);
    try {
      await onRefreshPcState();
    } finally {
      setSyncing(false);
    }
  }

  const navItems: Array<{
    id: AppView;
    label: string;
    icon: typeof MessageSquare;
  }> = [
    { id: 'assistant', label: navT.assistant, icon: MessageSquare },
    ...(!hideWebsiteLink
      ? [{ id: 'website' as AppView, label: navT.website, icon: Globe }]
      : []),
    {
      id: 'settings',
      label: navT.settings,
      icon: Settings,
    },
  ];

  const musicLabel =
    pcState.mediaStatus === 'playing'
      ? `${t.playing} · ${pcState.currentTrack}${pcState.mediaArtist ? ` — ${pcState.mediaArtist}` : ''}`
      : pcState.mediaStatus === 'paused'
        ? `${t.paused} · ${pcState.currentTrack}${pcState.mediaPlayer ? ` (${pcState.mediaPlayer})` : ''}`
        : t.noMedia;

  return (
    <div className="fixed inset-0 z-50 flex">
      <div
        className="fixed inset-0 bg-black/65 backdrop-blur-xs"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className="pt-safe pb-safe relative z-10 flex h-full w-[min(308px,86vw)] flex-col border-r border-slate-200 bg-white dark:border-white/[0.1] dark:bg-[#0B0C0E]">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-white/[0.08]">
          <div className="flex items-baseline gap-2">
            <span className="font-display text-base font-semibold tracking-tight text-slate-900 dark:text-white">
              Aether
            </span>
            <span className="font-mono text-[11px] text-slate-500 dark:text-neutral-500">
              {isAndroidApp ? '1.0.000' : showOpenApps ? '1.0.000' : '1.0.000'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.closeMenu}
            className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-neutral-400 dark:hover:bg-white/[0.08] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4">
          <button
            type="button"
            onClick={() => {
              onNewThread();
              onSelectView('assistant');
              onClose();
            }}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-slate-800 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
          >
            <Plus className="h-4 w-4" />
            <span>{t.newChat}</span>
          </button>
        </div>

        <nav className="space-y-1 px-3" aria-label="Primary">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectView(item.id);
                  onClose();
                }}
                className={`flex min-h-[44px] w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-slate-100 text-slate-900 dark:bg-white/[0.1] dark:text-white'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-neutral-400 dark:hover:bg-white/[0.05] dark:hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
              </button>
            );
          })}
        </nav>

        {/* Android Floating Bar Action vs Desktop PC Controls */}
        {isAndroidApp ? (
          <div className="mt-5 border-t border-slate-200 px-4 pt-4 space-y-2.5 dark:border-white/[0.08]">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-medium text-slate-500 dark:text-neutral-400">
                {pairedPc?.connected ? `${t.pairedPc} · ${pairedPc.pcName}` : t.phoneControls}
              </div>
              {pairedPc?.connected && onSyncPairedPc && (
                <button
                  type="button"
                  disabled={syncing}
                  onClick={() => {
                    setSyncing(true);
                    void onSyncPairedPc().finally(() => setSyncing(false));
                  }}
                  aria-label={t.syncPairedPc}
                  title={t.syncPairedPcTitle}
                  className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 dark:text-neutral-400 dark:hover:bg-white/[0.08] dark:hover:text-white"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                </button>
              )}
            </div>

            {pairedPc?.connected ? (
              <div className="space-y-2">
                <div className="truncate text-[11px] text-slate-600 dark:text-neutral-400" title={musicLabel}>
                  {musicLabel} · {pairedPc.apps.filter((a) => a.enabled).length}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onManualAction(pcState.musicPlaying ? 'pause_music' : 'unpause_music')
                    }
                    className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-2.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-white/[0.12] dark:bg-white/[0.04] dark:text-neutral-100 dark:hover:bg-white/[0.08]"
                  >
                    {pcState.musicPlaying ? (
                      <>
                        <Pause className="h-3.5 w-3.5" />
                        <span>{t.pause}</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5" />
                        <span>{t.play}</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDisconnectPairedPc?.()}
                    className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/[0.12] dark:bg-white/[0.04] dark:text-neutral-300 dark:hover:bg-white/[0.08]"
                  >
                    <Unlink className="h-3.5 w-3.5" />
                    <span>{t.unpair}</span>
                  </button>
                </div>
              </div>
            ) : (
              onOpenPairPc && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenPairPc();
                  }}
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-3 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
                >
                  <QrCode className="h-4 w-4" />
                  <span>{t.pairPcQr}</span>
                </button>
              )
            )}

            <button
              type="button"
              onClick={() => {
                onClose();
                onMinimizeToOverlay?.();
              }}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 px-3 py-2.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 dark:border-white/[0.12] dark:bg-white/[0.04] dark:text-neutral-100 dark:hover:bg-white/[0.08]"
            >
              <Minimize2 className="h-4 w-4" />
              <span>{t.minToBar}</span>
            </button>
            {onSendChatToNotes && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onSendChatToNotes();
                }}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 px-3 py-2.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 dark:border-white/[0.12] dark:bg-white/[0.04] dark:text-neutral-100 dark:hover:bg-white/[0.08]"
              >
                <NotebookPen className="h-4 w-4" />
                <span>{t.sendChatNotes}</span>
              </button>
            )}
          </div>
        ) : showOpenApps ? (
          <div className="mt-5 border-t border-slate-200 px-4 pt-4 space-y-2.5 dark:border-white/[0.08]">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-medium text-slate-500 dark:text-neutral-400">
                {t.pcState} ·{' '}
                {permissions.bridgeMode === 'native_pc'
                  ? t.nativePc
                  : permissions.bridgeMode === 'local_bridge'
                    ? t.bridge
                    : t.sandbox}
              </div>
              <button
                type="button"
                onClick={handleSyncClick}
                disabled={syncing}
                aria-label={t.syncPcStatus}
                title={t.syncPcStatusTitle}
                className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 dark:text-neutral-400 dark:hover:bg-white/[0.08] dark:hover:text-white"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
              </button>
            </div>

            <div className="space-y-1 text-[11px] text-slate-600 dark:text-neutral-400">
              <div className="truncate" title={musicLabel}>
                {musicLabel}
              </div>
              {pcState.vpnDetail && (
                <div className="truncate font-mono text-[10px] text-slate-500 dark:text-neutral-500" title={pcState.vpnDetail}>
                  {pcState.vpnDetail}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!permissions.allowMusic}
                onClick={() =>
                  onManualAction(pcState.musicPlaying ? 'pause_music' : 'unpause_music')
                }
                className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-2.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-40 dark:border-white/[0.1] dark:bg-white/[0.04] dark:text-neutral-200 dark:hover:bg-white/[0.08]"
              >
                {pcState.musicPlaying ? (
                  <>
                    <Pause className="h-3.5 w-3.5" />
                    <span>{t.pause}</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5" />
                    <span>{t.play}</span>
                  </>
                )}
              </button>
              <button
                type="button"
                disabled={!permissions.allowVpn}
                onClick={() => onManualAction(pcState.vpnConnected ? 'vpn_off' : 'vpn_on')}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-2.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-40 dark:border-white/[0.1] dark:bg-white/[0.04] dark:text-neutral-200 dark:hover:bg-white/[0.08]"
              >
                {pcState.vpnConnected ? (
                  <>
                    <ShieldCheck className="h-3.5 w-3.5 text-slate-900 dark:text-white" />
                    <span>{t.vpnOn}</span>
                  </>
                ) : (
                  <>
                    <ShieldOff className="h-3.5 w-3.5" />
                    <span>{t.vpnOff}</span>
                  </>
                )}
              </button>
            </div>
            {onFoldToTopBar && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onFoldToTopBar();
                }}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 dark:border-white/[0.12] dark:bg-white/[0.04] dark:text-neutral-100 dark:hover:bg-white/[0.08]"
              >
                <PanelTop className="h-3.5 w-3.5" />
                <span>{t.foldTopBar}</span>
              </button>
            )}
            {showOpenApps && onOpenAddPhone && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAddPhone();
                }}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 dark:border-white/[0.12] dark:bg-white/[0.04] dark:text-neutral-100 dark:hover:bg-white/[0.08]"
              >
                <Smartphone className="h-3.5 w-3.5" />
                <span>{t.addPhoneQr}</span>
              </button>
            )}
          </div>
        ) : null}

        {/* Conversations + Recent Commands */}
        <div className="mt-4 flex min-h-0 flex-1 flex-col border-t border-slate-200 pt-3 dark:border-white/[0.08]">
          <div className="px-4 pb-2 text-xs font-medium text-slate-500 dark:text-neutral-400">
            {t.conversations}
          </div>
          <div className="flex-1 space-y-0.5 overflow-y-auto px-3 pb-3">
            {threads.map((thread) => {
              const isSelected = thread.id === activeThreadId && activeView === 'assistant';
              return (
                <div
                  key={thread.id}
                  className={`group flex min-h-[44px] items-center justify-between rounded-xl px-3 py-2 text-sm transition-colors ${
                    isSelected
                      ? 'bg-slate-100 text-slate-900 dark:bg-white/[0.1] dark:text-white'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-neutral-400 dark:hover:bg-white/[0.05] dark:hover:text-white'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectThread(thread.id);
                      onSelectView('assistant');
                      onClose();
                    }}
                    className="min-w-0 flex-1 truncate text-left font-medium"
                  >
                    {thread.title}
                  </button>
                  {threads.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onDeleteThread(thread.id)}
                      aria-label={`${language === 'ru' ? 'Удалить' : 'Delete'} ${thread.title}`}
                      className={`ml-2 flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-opacity hover:text-red-500 ${
                        isAndroidApp ? 'opacity-70' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
                      }`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {showOpenApps && auditLog.length > 0 && (
            <div className="border-t border-slate-200 px-4 py-3 dark:border-white/[0.08]">
              <div className="text-xs font-medium text-slate-500 dark:text-neutral-400">
                {t.latestAction}
              </div>
              <div className="mt-1 truncate font-mono text-[11px] text-slate-700 dark:text-neutral-300">
                {auditLog[0].rawCommand} · {auditLog[0].outcome}
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
