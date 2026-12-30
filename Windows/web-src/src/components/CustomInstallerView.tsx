import {
  CheckCircle2,
  FolderOpen,
  Monitor,
  Power,
  RefreshCw,
  Rocket,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { loadLanguage, saveLanguage, type AppLanguage } from '../lib/i18n';
import { LICENSE_NAME, LICENSE_OWNER, LICENSE_URL } from '../lib/license';

interface InstallerInfo {
  canInstallLocally: boolean;
  platform: string;
  defaultInstallDir: string;
  alreadyInstalled: boolean;
  version: string;
}

interface CustomInstallerViewProps {
  standaloneWindow?: boolean;
  onClosePreview?: () => void;
}

export function CustomInstallerView({
  standaloneWindow = false,
  onClosePreview,
}: CustomInstallerViewProps) {
  const [info, setInfo] = useState<InstallerInfo>({
    canInstallLocally: false,
    platform: 'win32',
    defaultInstallDir: 'C:\\Users\\User\\AppData\\Local\\Programs\\Aether',
    alreadyInstalled: false,
    version: '0.5.500',
  });
  const [installDir, setInstallDir] = useState(
    'C:\\Users\\User\\AppData\\Local\\Programs\\Aether'
  );
  const [desktopShortcut, setDesktopShortcut] = useState(true);
  const [startMenuShortcut, setStartMenuShortcut] = useState(true);
  const [launchOnStartup, setLaunchOnStartup] = useState(false);

  const [language, setLanguage] = useState<AppLanguage>(() => loadLanguage());
  const isRu = language === 'ru';

  const [step, setStep] = useState<'configure' | 'installing' | 'done' | 'error'>('configure');
  const [progress, setProgress] = useState(0);
  const [statusLabel, setStatusLabel] = useState(() =>
    loadLanguage() === 'ru' ? 'Готово к установке' : 'Ready to install'
  );
  const [installedExePath, setInstalledExePath] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    saveLanguage(language);
  }, [language]);

  useEffect(() => {
    fetch('/api/installer/info')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: InstallerInfo | null) => {
        if (!data) return;
        setInfo(data);
        if (data.defaultInstallDir) {
          setInstallDir(data.defaultInstallDir);
        }
      })
      .catch(() => {});
  }, []);

  async function handleStartInstall() {
    setStep('installing');
    setErrorMsg('');
    setWarnings([]);
    setProgress(12);
    setStatusLabel(isRu ? 'Подготовка установочного пакета...' : 'Preparing installation package...');

    if (!info.canInstallLocally) {
      // Interactive UI preview in browser when not running inside the Windows .exe
      const stages = isRu
        ? [
            { p: 32, text: 'Копирование файлов Aether и локального сервера...' },
            { p: 64, text: 'Создание ярлыков Windows и иконки...' },
            { p: 88, text: 'Регистрация удаления приложения...' },
            { p: 100, text: 'Предпросмотр установки завершён' },
          ]
        : [
            { p: 32, text: 'Copying Aether runtime and local server...' },
            { p: 64, text: 'Writing Windows shortcuts and monochrome icon...' },
            { p: 88, text: 'Registering uninstaller entry...' },
            { p: 100, text: 'Preview installation complete' },
          ];
      for (const s of stages) {
        await new Promise((r) => setTimeout(r, 480));
        setProgress(s.p);
        setStatusLabel(s.text);
      }
      setInstalledExePath(`${installDir}\\Aether.exe`);
      setStep('done');
      return;
    }

    const ticker = window.setInterval(() => {
      setProgress((prev) => (prev < 86 ? prev + 6 : prev));
    }, 220);

    try {
      setStatusLabel(isRu ? 'Копирование файлов Aether...' : 'Copying Aether binary and assets...');
      const res = await fetch('/api/installer/install', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          installDir,
          desktopShortcut,
          startMenuShortcut,
          launchOnStartup,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        installedExePath?: string;
        warnings?: string[];
        error?: string;
      };
      window.clearInterval(ticker);

      if (!res.ok || !data.ok) {
        setErrorMsg(data.error || (isRu ? 'Ошибка установки.' : 'Installation failed.'));
        setStep('error');
        return;
      }

      setProgress(100);
      setStatusLabel(isRu ? 'Установка завершена' : 'Installation complete');
      setInstalledExePath(data.installedExePath || `${installDir}\\Aether.exe`);
      setWarnings(Array.isArray(data.warnings) ? data.warnings : []);
      setStep('done');
    } catch (err) {
      window.clearInterval(ticker);
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isRu
            ? 'Непредвиденная ошибка установки.'
            : 'Unexpected installation error.'
      );
      setStep('error');
    }
  }

  async function handleLaunchInstalled() {
    if (!info.canInstallLocally) {
      onClosePreview?.();
      return;
    }
    try {
      await fetch('/api/installer/launch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ exePath: installedExePath }),
      });
    } catch {
      // Electron will exit once spawned
    }
  }

  async function handleCloseWindow() {
    if (standaloneWindow) {
      try {
        await fetch('/api/installer/close', { method: 'POST' });
      } catch {
        // Ignore
      }
    } else {
      onClosePreview?.();
    }
  }

  return (
    <div className="dark relative flex h-screen w-screen flex-col justify-between overflow-hidden bg-black text-white spotlight-canvas select-none">
      {/* Top Drag Strip + Window Close */}
      <div className="app-drag relative z-10 flex items-center justify-between px-5 pt-4">
        <div className="flex items-center gap-2.5">
          <svg
            className="h-5 w-5 text-white"
            viewBox="0 0 32 32"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M16 5L7.5 21.5M16 5L24.5 21.5M8.5 25.5H23.5"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          </svg>
          <span className="font-display text-sm font-semibold tracking-tight text-white">
            {isRu ? 'Установка Aether' : 'Aether Setup'}
          </span>
          <span aria-hidden="true" className="text-neutral-600">
            ·
          </span>
          <span className="font-mono text-xs tabular-nums text-neutral-400">
            v{info.version}
          </span>
        </div>

        <div className="app-no-drag flex items-center gap-2">
          <div className="flex items-center rounded-lg border border-white/[0.12] bg-black/50 p-0.5 text-[11px] font-medium">
            <button
              type="button"
              onClick={() => setLanguage('en')}
              className={`rounded-md px-2 py-0.5 transition-colors ${
                language === 'en' ? 'bg-white text-black' : 'text-neutral-400 hover:text-white'
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => setLanguage('ru')}
              className={`rounded-md px-2 py-0.5 transition-colors ${
                language === 'ru' ? 'bg-white text-black' : 'text-neutral-400 hover:text-white'
              }`}
            >
              RU
            </button>
          </div>
          <button
            type="button"
            onClick={handleCloseWindow}
            aria-label={isRu ? 'Закрыть установщик' : 'Close installer'}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-400 transition-colors hover:bg-white/[0.1] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Center Card */}
      <div className="relative z-10 mx-auto w-full max-w-[540px] px-6">
        <div className="spotlight-dock relative overflow-hidden rounded-[24px] border border-white/[0.15] bg-[#101115]/90 p-6 backdrop-blur-2xl">
          {/* Overhead Subtle Luminous Strip */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-1/2 h-[2px] w-3/4 -translate-x-1/2 bg-gradient-to-r from-transparent via-white/80 to-transparent"
          />

          {step === 'configure' && (
            <div className="space-y-5">
              <div>
                <h1 className="font-display text-xl font-semibold tracking-tight text-white">
                  {info.alreadyInstalled
                    ? isRu
                      ? 'Обновить или переустановить Aether'
                      : 'Update or Reinstall Aether'
                    : isRu
                      ? 'Установить Aether на ПК'
                      : 'Install Aether on your PC'}
                </h1>
                <p className="mt-1 text-xs leading-relaxed text-neutral-400">
                  {isRu
                    ? 'Мультимодельный ИИ-ассистент с плавающей панелью, режимом постоянного ожидания голоса и управлением ПК.'
                    : 'Full multi-model AI workspace with Always-Waiting voice mode, folded top bar, and allowlisted Windows PC controls.'}
                </p>
              </div>

              <div>
                <label className="flex items-center gap-2 text-xs font-medium text-neutral-300">
                  <FolderOpen className="h-3.5 w-3.5 text-neutral-400" />
                  <span>{isRu ? 'Папка установки' : 'Install Location'}</span>
                </label>
                <input
                  type="text"
                  value={installDir}
                  onChange={(e) => setInstallDir(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-white/[0.12] bg-black/70 px-3 py-2 font-mono text-xs text-white focus:border-white/40 focus:outline-none"
                />
              </div>

              <div className="space-y-2.5 border-t border-white/[0.08] pt-4 text-xs">
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <span className="flex items-center gap-2 text-neutral-200">
                    <Monitor className="h-3.5 w-3.5 text-neutral-400" />
                    <span>{isRu ? 'Создать ярлык на рабочем столе' : 'Create Desktop shortcut'}</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={desktopShortcut}
                    onChange={(e) => setDesktopShortcut(e.target.checked)}
                    className="h-4 w-4 accent-white"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <span className="flex items-center gap-2 text-neutral-200">
                    <ShieldCheck className="h-3.5 w-3.5 text-neutral-400" />
                    <span>{isRu ? 'Добавить в меню «Пуск»' : 'Add to Start Menu'}</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={startMenuShortcut}
                    onChange={(e) => setStartMenuShortcut(e.target.checked)}
                    className="h-4 w-4 accent-white"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <span className="flex items-center gap-2 text-neutral-200">
                    <Power className="h-3.5 w-3.5 text-neutral-400" />
                    <span>{isRu ? 'Запускать вместе с Windows' : 'Start automatically on Windows login'}</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={launchOnStartup}
                    onChange={(e) => setLaunchOnStartup(e.target.checked)}
                    className="h-4 w-4 accent-white"
                  />
                </label>
              </div>

              {!info.canInstallLocally && (
                <p className="text-[11px] text-neutral-400">
                  {isRu
                    ? 'Интерактивный предпросмотр — скачайте `.exe`, чтобы установить на Windows.'
                    : 'Interactive installer preview — download the `.exe` package to install onto your Windows PC.'}
                </p>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={handleCloseWindow}
                  className="rounded-xl border border-white/[0.12] px-4 py-2 text-xs font-medium text-neutral-300 transition-colors hover:bg-white/[0.06]"
                >
                  {isRu ? 'Отмена' : 'Cancel'}
                </button>
                <button
                  type="button"
                  onClick={handleStartInstall}
                  className="rounded-xl bg-white px-5 py-2 text-xs font-semibold text-black transition-colors hover:bg-neutral-200"
                >
                  {info.alreadyInstalled
                    ? isRu
                      ? 'Обновить Aether'
                      : 'Update Aether'
                    : isRu
                      ? 'Установить Aether'
                      : 'Install Aether'}
                </button>
              </div>
            </div>
          )}

          {step === 'installing' && (
            <div className="space-y-5 py-4">
              <div className="flex items-center gap-3">
                <RefreshCw className="h-5 w-5 animate-spin text-white" />
                <div>
                  <h2 className="font-display text-lg font-semibold text-white">
                    {isRu ? 'Установка Aether...' : 'Installing Aether...'}
                  </h2>
                  <p className="mt-0.5 text-xs text-neutral-400">{statusLabel}</p>
                </div>
              </div>

              <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.1]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-neutral-400 via-white to-white transition-all duration-300 shadow-[0_0_18px_rgba(255,255,255,0.65)]"
                  style={{ width: `${progress}%` }}
                />
              </div>

              <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-neutral-400">
                <span className="truncate max-w-[380px]">{installDir}</span>
                <span>{progress}%</span>
              </div>
            </div>
          )}

          {step === 'done' && (
            <div className="space-y-5 py-2">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="h-6 w-6 text-white" />
                <div>
                  <h2 className="font-display text-lg font-semibold text-white">
                    {isRu ? 'Aether установлен' : 'Aether is Installed'}
                  </h2>
                  <p className="mt-0.5 text-xs text-neutral-400">
                    {isRu ? (
                      <>
                        Нажмите <code className="font-mono text-neutral-200">Ctrl+Shift+Space</code>, чтобы открыть или свернуть в верхнюю панель.
                      </>
                    ) : (
                      <>
                        Press <code className="font-mono text-neutral-200">Ctrl+Shift+Space</code> anytime to summon or fold to the top lighting bar.
                      </>
                    )}
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-white/[0.1] bg-black/50 p-3 font-mono text-[11px] text-neutral-300 break-all">
                {installedExePath}
              </div>

              {warnings.length > 0 && (
                <div className="space-y-1 rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-[11px] text-amber-200">
                  {warnings.map((w, idx) => (
                    <p key={idx}>{w}</p>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={handleCloseWindow}
                  className="rounded-xl border border-white/[0.12] px-4 py-2 text-xs font-medium text-neutral-300 transition-colors hover:bg-white/[0.06]"
                >
                  {isRu ? 'Закрыть' : 'Close'}
                </button>
                <button
                  type="button"
                  onClick={handleLaunchInstalled}
                  className="flex items-center gap-2 rounded-xl bg-white px-5 py-2 text-xs font-semibold text-black transition-colors hover:bg-neutral-200"
                >
                  <Rocket className="h-3.5 w-3.5" />
                  <span>
                    {info.canInstallLocally
                      ? isRu
                        ? 'Запустить Aether'
                        : 'Launch Aether'
                      : isRu
                        ? 'Готово'
                        : 'Done'}
                  </span>
                </button>
              </div>
            </div>
          )}

          {step === 'error' && (
            <div className="space-y-4 py-2">
              <h2 className="font-display text-lg font-semibold text-red-400">
                {isRu ? 'Ошибка установки' : 'Installation Failed'}
              </h2>
              <p className="text-xs text-neutral-300">{errorMsg}</p>
              <div className="flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setStep('configure')}
                  className="rounded-xl bg-white px-4 py-2 text-xs font-semibold text-black hover:bg-neutral-200"
                >
                  {isRu ? 'Назад' : 'Back'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Subtle Bottom Footer */}
      <div className="relative z-10 flex flex-wrap items-center justify-center gap-2 px-6 pb-4 text-center text-[11px] text-neutral-500">
        <span>
          {isRu
            ? 'Aether Desktop · Автономный пакет для Windows x64'
            : 'Aether Desktop · Windows x64 Standalone Package'}
        </span>
        <span aria-hidden="true">·</span>
        <a
          href={LICENSE_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="text-neutral-400 transition-colors hover:text-white hover:underline"
        >
          {LICENSE_NAME} ({LICENSE_OWNER})
        </a>
      </div>
    </div>
  );
}
