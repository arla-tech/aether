import { Check, Copy, Download, Eye, EyeOff, Laptop, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { generateBridgeScript } from '../../lib/bridgeScript';
import { generateRandomToken } from '../../lib/defaults';
import {
  downloadDesktopExeChunked,
  fetchDesktopExeInfo,
  type DesktopExeInfo,
} from '../../lib/desktopDownload';
import { COPY, type AppLanguage } from '../../lib/i18n';
import type { ApprovedApp, PcState, SystemPermissions, VpnBackend } from '../../types';

interface BridgeSettingsViewProps {
  language: AppLanguage;
  permissions: SystemPermissions;
  apps: ApprovedApp[];
  pcState: PcState;
  nativePcAvailable: boolean;
  nativePcPlatform?: string;
  hideVoiceControls?: boolean;
  onUpdatePermissions: (patch: Partial<SystemPermissions>) => void;
  onPingBridge: () => Promise<void>;
  embedded?: boolean;
}

const VPN_BACKENDS: Array<{ id: VpnBackend; label: string }> = [
  { id: 'happ', label: 'Happ (Proxy / VPN)' },
  { id: 'v2raytun', label: 'V2RayTun' },
  { id: 'incy', label: 'INCY' },
  { id: 'hiddify', label: 'Hiddify' },
  { id: 'v2rayn', label: 'v2rayN / Nekoray / Clash' },
  { id: 'amnezia', label: 'AmneziaVPN' },
  { id: 'tailscale', label: 'Tailscale CLI' },
  { id: 'wireguard', label: 'WireGuard' },
  { id: 'openvpn', label: 'OpenVPN' },
  { id: 'windows_ras', label: 'Windows Built-in VPN (rasdial)' },
  { id: 'macos_scutil', label: 'macOS Network Service (scutil)' },
  { id: 'linux_nmcli', label: 'Linux NetworkManager (nmcli)' },
];

export function BridgeSettingsView({
  language,
  permissions,
  apps,
  pcState,
  nativePcAvailable,
  nativePcPlatform,
  hideVoiceControls = false,
  onUpdatePermissions,
  onPingBridge,
  embedded = false,
}: BridgeSettingsViewProps) {
  const t = COPY[language].settings;
  const [showToken, setShowToken] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [pinging, setPinging] = useState(false);
  const [downloadingType, setDownloadingType] = useState<'installer' | 'portable' | 'android' | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<number>(0);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [exeInfo, setExeInfo] = useState<DesktopExeInfo>({
    available: false,
    pcVersion: '0.5.500',
    androidVersion: '0.4.500',
    webVersion: '0.2.150',
  });

  useEffect(() => {
    void fetchDesktopExeInfo().then(setExeInfo);
  }, []);

  async function handleDownloadExe(kind: 'installer' | 'portable' | 'android') {
    if (downloadingType) return;
    setDownloadingType(kind);
    setDownloadProgress(0);
    setDownloadError(null);

    try {
      await downloadDesktopExeChunked(kind, setDownloadProgress);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Failed to download package.');
    } finally {
      setDownloadingType(null);
    }
  }

  function handleDownloadScript() {
    const code = generateBridgeScript(apps, permissions);
    const blob = new Blob([code], { type: 'text/javascript;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'pc-bridge.mjs';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function handleCopyCommand(cmd: string) {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // Clipboard may be unavailable
    }
  }

  async function handlePing() {
    setPinging(true);
    try {
      await onPingBridge();
    } finally {
      setPinging(false);
    }
  }

  const content = (
    <div className={embedded ? 'space-y-6' : 'mx-auto max-w-4xl space-y-8'}>
      <div>
        <h2 className="font-display text-lg font-semibold tracking-tight text-slate-900 dark:text-white">
          {t.title}
        </h2>
        <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-neutral-400">
          {t.subtitle}
        </p>
      </div>

      {/* Execution Mode Selector */}
      <div className="rounded-[24px] border border-slate-200/90 bg-white/95 p-6 space-y-4 backdrop-blur-xl dark:border-white/[0.12] dark:bg-[#101115]/90">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Laptop className="h-4 w-4 text-slate-700 dark:text-neutral-200" />
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              {t.targetTitle}
            </h3>
          </div>
          <span className="font-mono text-xs text-slate-500 dark:text-neutral-400">
            {nativePcAvailable
              ? `${t.targetLocalReady} (${nativePcPlatform || 'OS'})`
              : t.targetCloud}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => onUpdatePermissions({ bridgeMode: 'native_pc' })}
            className={`rounded-xl border px-3.5 py-2.5 text-left text-xs transition-colors ${
              permissions.bridgeMode === 'native_pc'
                ? 'border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-black'
                : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-white/[0.1] dark:text-neutral-300 dark:hover:bg-white/[0.05]'
            }`}
          >
            <div className="font-semibold">{t.modeNative}</div>
            <div className="mt-0.5 opacity-80">{t.modeNativeDesc}</div>
          </button>

          <button
            type="button"
            onClick={() => onUpdatePermissions({ bridgeMode: 'local_bridge' })}
            className={`rounded-xl border px-3.5 py-2.5 text-left text-xs transition-colors ${
              permissions.bridgeMode === 'local_bridge'
                ? 'border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-black'
                : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-white/[0.1] dark:text-neutral-300 dark:hover:bg-white/[0.05]'
            }`}
          >
            <div className="font-semibold">{t.modeBridge}</div>
            <div className="mt-0.5 opacity-80">{t.modeBridgeDesc}</div>
          </button>

          <button
            type="button"
            onClick={() => onUpdatePermissions({ bridgeMode: 'sandbox' })}
            className={`rounded-xl border px-3.5 py-2.5 text-left text-xs transition-colors ${
              permissions.bridgeMode === 'sandbox'
                ? 'border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-black'
                : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-white/[0.1] dark:text-neutral-300 dark:hover:bg-white/[0.05]'
            }`}
          >
            <div className="font-semibold">{t.modeSandbox}</div>
            <div className="mt-0.5 opacity-80">{t.modeSandboxDesc}</div>
          </button>
        </div>
      </div>

      {/* Permission Switches */}
      <div className="rounded-[24px] border border-slate-200/90 bg-white/95 divide-y divide-slate-200 backdrop-blur-xl dark:border-white/[0.12] dark:bg-[#101115]/90 dark:divide-white/[0.08]">
        {nativePcAvailable && (
          <div className="flex items-center justify-between gap-4 p-5">
            <div>
              <div className="text-sm font-medium text-slate-900 dark:text-white">
                {t.allowOpenApp}
              </div>
              <div className="mt-0.5 text-xs text-slate-500 dark:text-neutral-400">
                {t.allowOpenAppDesc}
              </div>
            </div>
            <input
              type="checkbox"
              checked={permissions.allowOpenApp}
              onChange={(e) => onUpdatePermissions({ allowOpenApp: e.target.checked })}
              className="h-4 w-4 accent-white"
            />
          </div>
        )}

        <div className="flex items-center justify-between gap-4 p-5">
          <div>
            <div className="text-sm font-medium text-slate-900 dark:text-white">
              {t.allowMusic}
            </div>
            <div className="mt-0.5 text-xs text-slate-500 dark:text-neutral-400">
              {t.allowMusicDesc}
            </div>
          </div>
          <input
            type="checkbox"
            checked={permissions.allowMusic}
            onChange={(e) => onUpdatePermissions({ allowMusic: e.target.checked })}
            className="h-4 w-4 accent-white"
          />
        </div>

        <div className="flex items-center justify-between gap-4 p-5">
          <div>
            <div className="text-sm font-medium text-slate-900 dark:text-white">
              {t.allowVpn}
            </div>
            <div className="mt-0.5 text-xs text-slate-500 dark:text-neutral-400">
              {t.allowVpnDesc}
            </div>
          </div>
          <input
            type="checkbox"
            checked={permissions.allowVpn}
            onChange={(e) => onUpdatePermissions({ allowVpn: e.target.checked })}
            className="h-4 w-4 accent-white"
          />
        </div>

        <div className="flex items-center justify-between gap-4 p-5">
          <div>
            <div className="text-sm font-medium text-slate-900 dark:text-white">
              {t.requireConfirm}
            </div>
            <div className="mt-0.5 text-xs text-slate-500 dark:text-neutral-400">
              {t.requireConfirmDesc}
            </div>
          </div>
          <input
            type="checkbox"
            checked={permissions.requireConfirmation}
            onChange={(e) => onUpdatePermissions({ requireConfirmation: e.target.checked })}
            className="h-4 w-4 accent-white"
          />
        </div>

        {!hideVoiceControls && (
          <>
            <div className="flex items-center justify-between gap-4 p-5">
              <div>
                <div className="text-sm font-medium text-slate-900 dark:text-white">
                  {t.alwaysWaiting}
                </div>
                <div className="mt-0.5 text-xs text-slate-500 dark:text-neutral-400">
                  {t.alwaysWaitingDesc}
                </div>
              </div>
              <input
                type="checkbox"
                checked={permissions.alwaysWaitingMode}
                onChange={(e) => onUpdatePermissions({ alwaysWaitingMode: e.target.checked })}
                className="h-4 w-4 accent-white"
              />
            </div>

            <div className="flex items-center justify-between gap-4 p-5">
              <div>
                <div className="text-sm font-medium text-slate-900 dark:text-white">
                  {t.wakeWord}
                </div>
                <div className="mt-0.5 text-xs text-slate-500 dark:text-neutral-400">
                  {t.wakeWordDesc}
                </div>
              </div>
              <input
                type="checkbox"
                checked={permissions.wakeWordOnly}
                disabled={!permissions.alwaysWaitingMode}
                onChange={(e) => onUpdatePermissions({ wakeWordOnly: e.target.checked })}
                className="h-4 w-4 accent-white disabled:opacity-40"
              />
            </div>
          </>
        )}
      </div>

      {/* Desktop Electron App & Local PC Bridge */}
      <div className="spotlight-dock relative overflow-hidden rounded-[24px] border border-slate-200/90 bg-white/95 p-6 space-y-5 backdrop-blur-xl dark:border-white/[0.12] dark:bg-[#101115]/90">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-1/2 h-[1px] w-2/3 -translate-x-1/2 bg-gradient-to-r from-transparent via-slate-300/80 to-transparent dark:via-white/50"
        />
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              {t.downloadsTitle}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-neutral-400">
              PC v{exeInfo.pcVersion || '0.5.500'} · Android v{exeInfo.androidVersion || '0.4.500'} · Web v{exeInfo.webVersion || '0.2.150'} · <code className="font-mono">Ctrl+Shift+Space</code>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {(exeInfo.installerAvailable || (exeInfo.available && !exeInfo.portableAvailable && !exeInfo.androidAvailable)) && (
              <button
                type="button"
                disabled={Boolean(downloadingType)}
                onClick={() => void handleDownloadExe('installer')}
                className="flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap shrink-0 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
              >
                <Download className="h-4 w-4" />
                <span>
                  {downloadingType === 'installer'
                    ? `${downloadProgress}%`
                    : `${t.installer} v${exeInfo.pcVersion || '0.5.500'}${
                        exeInfo.installerSizeBytes || exeInfo.sizeBytes
                          ? ` (${Math.round((exeInfo.installerSizeBytes || exeInfo.sizeBytes || 0) / (1024 * 1024))} MB)`
                          : ''
                      }`}
                </span>
              </button>
            )}
            {exeInfo.androidAvailable && (
              <button
                type="button"
                disabled={Boolean(downloadingType)}
                onClick={() => void handleDownloadExe('android')}
                className="flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap shrink-0 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
              >
                <Download className="h-4 w-4" />
                <span>
                  {downloadingType === 'android'
                    ? `${downloadProgress}%`
                    : `${t.androidApk} v${exeInfo.androidVersion || '0.4.500'}${
                        exeInfo.androidSizeBytes
                          ? ` (${(exeInfo.androidSizeBytes / (1024 * 1024)).toFixed(1)} MB)`
                          : ''
                      }`}
                </span>
              </button>
            )}
            {exeInfo.portableAvailable && (
              <button
                type="button"
                disabled={Boolean(downloadingType)}
                onClick={() => void handleDownloadExe('portable')}
                className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0 dark:border-white/[0.14] dark:bg-transparent dark:text-neutral-200 dark:hover:bg-white/[0.06]"
              >
                <Download className="h-4 w-4" />
                <span>
                  {downloadingType === 'portable' ? `${downloadProgress}%` : t.portable}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={handleDownloadScript}
              className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-white/[0.14] dark:bg-transparent dark:text-neutral-200 dark:hover:bg-white/[0.06]"
            >
              <Download className="h-4 w-4" />
              <span>{t.downloadScript}</span>
            </button>
          </div>
        </div>

        {downloadingType && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-600 dark:text-neutral-300">
              <span>{t.streamingChunks}</span>
              <span className="font-mono tabular-nums">{downloadProgress}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/[0.1]">
              <div
                className="h-full rounded-full bg-slate-900 transition-all duration-150 dark:bg-white"
                style={{ width: `${downloadProgress}%` }}
              />
            </div>
          </div>
        )}

        {downloadError && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-600 dark:text-red-300">
            {downloadError}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-neutral-300">
              {t.bridgeUrl}
            </label>
            <input
              type="text"
              value={permissions.bridgeUrl}
              onChange={(e) => onUpdatePermissions({ bridgeUrl: e.target.value })}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:outline-none dark:border-white/[0.12] dark:bg-black dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-neutral-300">
              {t.bridgeToken}
            </label>
            <div className="mt-1.5 flex items-center gap-2">
              <input
                type={showToken ? 'text' : 'password'}
                value={permissions.bridgeToken}
                onChange={(e) => onUpdatePermissions({ bridgeToken: e.target.value })}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:outline-none dark:border-white/[0.12] dark:bg-black dark:text-white"
              />
              <button
                type="button"
                onClick={() => setShowToken((s) => !s)}
                aria-label={showToken ? t.hideToken : t.showToken}
                className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 dark:border-white/[0.12] dark:text-neutral-300 dark:hover:bg-white/[0.05]"
              >
                {showToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => onUpdatePermissions({ bridgeToken: generateRandomToken() })}
                aria-label={t.regenerateToken}
                className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 dark:border-white/[0.12] dark:text-neutral-300 dark:hover:bg-white/[0.05]"
              >
                <RefreshCw className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-neutral-300">
              {t.vpnClient}
            </label>
            <select
              value={permissions.vpnBackend}
              onChange={(e) =>
                onUpdatePermissions({ vpnBackend: e.target.value as VpnBackend })
              }
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none dark:border-white/[0.12] dark:bg-black dark:text-white"
            >
              {VPN_BACKENDS.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-neutral-300">
              {t.vpnProfile}
            </label>
            <input
              type="text"
              value={permissions.vpnProfileName}
              onChange={(e) => onUpdatePermissions({ vpnProfileName: e.target.value })}
              placeholder="e.g. Happ, wg0, or Home-VPN"
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none dark:border-white/[0.12] dark:bg-black dark:text-white"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 dark:text-neutral-300">
              {t.vpnPath}
            </label>
            <input
              type="text"
              value={permissions.vpnAppPath || ''}
              onChange={(e) => onUpdatePermissions({ vpnAppPath: e.target.value })}
              placeholder="e.g. C:\Program Files\Happ\Happ.exe or /Applications/V2RayTun.app"
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:outline-none dark:border-white/[0.12] dark:bg-black dark:text-white"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-4 dark:border-white/[0.08]">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-800 dark:border-white/[0.12] dark:bg-black dark:text-neutral-200">
              <span>node pc-bridge.mjs</span>
              <button
                type="button"
                onClick={() => handleCopyCommand('node pc-bridge.mjs')}
                aria-label={t.copyCommand}
                className="text-slate-500 hover:text-slate-900 dark:hover:text-white"
              >
                {copiedCmd ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>
            <span className="text-xs text-slate-500 dark:text-neutral-400">
              {pcState.bridgeConnected
                ? `${t.bridgeConnected} (${pcState.bridgePlatform || 'PC'})`
                : pcState.liveHardwareSynced
                  ? `${t.liveSynced} · ${pcState.vpnDetail || 'OK'}`
                  : t.bridgeDisconnected}
            </span>
          </div>

          <button
            type="button"
            onClick={handlePing}
            disabled={pinging}
            className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-white/[0.12] dark:text-neutral-200 dark:hover:bg-white/[0.06]"
          >
            {pinging ? t.checking : t.testBridge}
          </button>
        </div>
      </div>
    </div>
  );

  if (embedded) return content;

  return <div className="spotlight-canvas h-full overflow-y-auto px-6 pt-20 pb-12">{content}</div>;
}
