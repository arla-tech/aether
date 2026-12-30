import {
  ArrowRight,
  ArrowUp,
  AudioLines,
  Check,
  CheckCircle2,
  Copy,
  Download,
  GripHorizontal,
  Laptop,
  Maximize2,
  Menu,
  Mic,
  Minimize2,
  Minus,
  PanelTop,
  QrCode,
  RefreshCw,
  Smartphone,
  Terminal,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  downloadDesktopExeChunked,
  fetchDesktopExeInfo,
  type DesktopExeInfo,
} from '../lib/desktopDownload';
import { COPY, type AppLanguage } from '../lib/i18n';
import { LICENSE_NAME, LICENSE_OWNER, LICENSE_URL } from '../lib/license';

interface WebsiteViewProps {
  language: AppLanguage;
  onChangeLanguage: (lang: AppLanguage) => void;
  onOpenAssistant: () => void;
  onOpenProviders: () => void;
}

interface ReticleFrameProps {
  children: React.ReactNode;
  className?: string;
}

function ReticleFrame({ children, className = '' }: ReticleFrameProps) {
  return (
    <div className={`relative ${className}`}>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -top-px -left-px z-10 h-3 w-3 border-t border-l border-slate-900/45 dark:border-white/55"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -top-px -right-px z-10 h-3 w-3 border-t border-r border-slate-900/45 dark:border-white/55"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-px -left-px z-10 h-3 w-3 border-b border-l border-slate-900/45 dark:border-white/55"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-px -right-px z-10 h-3 w-3 border-b border-r border-slate-900/45 dark:border-white/55"
      />
      {children}
    </div>
  );
}

interface PreviewLabels {
  userPrompt: string;
  replyBefore: string;
  replyAfter: string;
  replyEnd: string;
  atRest: string;
  onHover: string;
  restYou: string;
  restReply: string;
  actionSummary: string;
  listening: string;
  placeholder: string;
  allowed: string;
  colApp: string;
  colTarget: string;
  colStatus: string;
  pairedWith: string;
  sendToNotes: string;
  qrAppsCount: string;
  qrHint: string;
}

const PREVIEW_LABELS: Record<AppLanguage, PreviewLabels> = {
  en: {
    userPrompt: 'Pause Spotify and open Discord',
    replyBefore: 'Done — ',
    replyAfter: ' is paused and ',
    replyEnd: ' is open.',
    atRest: 'At rest',
    onHover: 'On hover',
    restYou: 'Pause Spotify',
    restReply: 'Paused Spotify.',
    actionSummary: 'Music paused',
    listening: 'Listening',
    placeholder: 'What do you want to do?',
    allowed: 'Enabled',
    colApp: 'Application',
    colTarget: 'Target',
    colStatus: 'Status',
    pairedWith: 'Paired · DESKTOP-PC',
    sendToNotes: 'Send to Notes',
    qrAppsCount: 'Approved apps shared with phone',
    qrHint: 'Keep phone and PC on the same Wi-Fi.',
  },
  ru: {
    userPrompt: 'Поставь Spotify на паузу и открой Discord',
    replyBefore: 'Готово — ',
    replyAfter: ' на паузе, а ',
    replyEnd: ' открыт.',
    atRest: 'В покое',
    onHover: 'При наведении',
    restYou: 'Поставь Spotify на паузу',
    restReply: 'Spotify на паузе.',
    actionSummary: 'Музыка на паузе',
    listening: 'Слушаю',
    placeholder: 'Что нужно сделать?',
    allowed: 'Включено',
    colApp: 'Приложение',
    colTarget: 'Путь',
    colStatus: 'Статус',
    pairedWith: 'Связан · DESKTOP-PC',
    sendToNotes: 'В Заметки',
    qrAppsCount: 'Разрешённых приложений доступно',
    qrHint: 'Телефон и ПК в одной сети Wi-Fi.',
  },
};

/* ─── Hero Preview: Exact Frameless Windows App Window (App.tsx + AssistantView.tsx) ─── */
function HeroAppWindowPreview({ language, pcVersion }: { language: AppLanguage; pcVersion: string }) {
  const t = COPY[language];
  const l = PREVIEW_LABELS[language];

  const ringRadius = 10;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - 0.78);

  return (
    <ReticleFrame className="overflow-hidden border border-white/[0.14] bg-black shadow-[0_32px_90px_-20px_rgba(255,255,255,0.16)]">
      {/* Exact Frameless Title Bar from App.tsx */}
      <div className="flex h-11 w-full items-center justify-between border-b border-white/[0.08] bg-[#060607]/95 px-2 select-none">
        <div className="flex items-center gap-1.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-200">
            <Menu className="h-4 w-4 stroke-[2]" />
          </span>
          <div className="flex items-baseline gap-2 pl-0.5">
            <span className="font-display text-xs font-semibold tracking-tight text-white">
              Aether
            </span>
            <span className="font-mono text-[10px] text-neutral-500">v{pcVersion}</span>
          </div>
        </div>

        <div className="flex items-center gap-0.5 text-neutral-400">
          <span className="mr-1 hidden h-7 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] px-2.5 text-[11px] font-medium text-neutral-200 sm:inline-flex">
            <Smartphone className="h-3.5 w-3.5" />
            <span>{t.pcTitlebar.addPhone}</span>
          </span>
          <span className="flex h-8 w-8 items-center justify-center rounded-lg">
            <PanelTop className="h-4 w-4" />
          </span>
          <span className="flex h-8 w-8 items-center justify-center rounded-lg">
            <Minus className="h-4 w-4" />
          </span>
          <span className="hidden h-8 w-8 items-center justify-center rounded-lg sm:flex">
            <Maximize2 className="h-3.5 w-3.5" />
          </span>
          <span className="flex h-8 w-8 items-center justify-center rounded-lg">
            <X className="h-4 w-4" />
          </span>
        </div>
      </div>

      {/* Exact Rising White Spotlight Canvas */}
      <div
        className="relative flex min-h-[340px] flex-col justify-between bg-black px-4 pt-5 pb-5 sm:px-6"
        style={{
          backgroundImage:
            'radial-gradient(ellipse 80% 62% at 50% 102%, rgba(255,255,255,0.3) 0%, rgba(165,168,175,0.14) 36%, rgba(45,47,52,0.28) 64%, rgba(0,0,0,0.96) 86%, #000000 100%)',
        }}
      >
        <div className="space-y-4">
          {/* User Message (exact AssistantView markup) */}
          <div className="flex flex-col items-end">
            <div className="mb-1 flex items-center gap-1.5 text-[11px] text-neutral-400">
              <span className="font-medium text-neutral-300">{t.assistant.you}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">14:22:08</span>
            </div>
            <div className="max-w-[88%] rounded-2xl border border-white/15 bg-white/15 px-4 py-2.5 text-[13px] leading-relaxed text-white">
              {l.userPrompt}
            </div>
          </div>

          {/* Assistant Message + Command Execution Card (exact AssistantView markup) */}
          <div className="flex flex-col items-start">
            <div className="mb-1 flex items-center gap-1.5 text-[11px] text-neutral-400">
              <span className="font-medium text-neutral-300">Gemini</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">gemini-2.5-flash</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">14:22:09</span>
            </div>
            <div className="max-w-[92%] rounded-2xl border border-white/[0.1] bg-[#141519]/90 px-4 py-2.5 text-[13px] leading-relaxed text-neutral-100">
              {l.replyBefore}
              <strong className="font-semibold text-white">Spotify</strong>
              {l.replyAfter}
              <strong className="font-semibold text-white">Discord</strong>
              {l.replyEnd}
            </div>

            <div className="mt-2 w-full max-w-[92%] rounded-xl border border-white/[0.1] bg-[#111216]/95 px-3.5 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs font-medium text-white">
                    <Terminal className="h-3.5 w-3.5 shrink-0 text-neutral-400" />
                    <span className="truncate">{t.assistant.cmdPauseMusic}</span>
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-neutral-400">
                    {'{{PAUSE_MUSIC}}'}
                  </div>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {t.assistant.statusExecuted}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Exact spotlight-dock Prompt Composer from AssistantView.tsx */}
        <div
          className="mt-6 rounded-[24px] border border-white/[0.15] bg-[#222429]/85 px-4 pt-3 pb-2.5 backdrop-blur-2xl"
          style={{
            boxShadow: '0 0 60px 4px rgba(255,255,255,0.18), 0 16px 40px rgba(0,0,0,0.65)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="truncate py-1 text-[13.5px] text-neutral-400/90">
              {t.assistant.placeholder}
            </span>
            <div className="flex shrink-0 items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#121316] text-neutral-300">
                <Mic className="h-4 w-4" />
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-black">
                <ArrowUp className="h-4 w-4 stroke-[2.25]" />
              </span>
            </div>
          </div>

          <div className="mt-2.5 flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="inline-flex h-8 items-center rounded-full border border-white/[0.08] bg-[#141518]/90 px-3 text-[11px] font-medium text-neutral-300 whitespace-nowrap">
                gemini-2.5-flash
              </span>
              <span className="hidden h-8 items-center gap-1.5 rounded-full border border-white/70 bg-white px-3 text-[11px] font-medium text-black shadow-[0_0_20px_rgba(255,255,255,0.22)] whitespace-nowrap sm:inline-flex">
                <AudioLines className="h-3.5 w-3.5" />
                <span>{t.assistant.alwaysWaiting}</span>
              </span>
            </div>

            <svg className="h-7 w-7 shrink-0 -rotate-90" viewBox="0 0 28 28" aria-hidden="true">
              <circle
                cx="14"
                cy="14"
                r={ringRadius}
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                className="text-white/15"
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
                className="text-neutral-200"
              />
            </svg>
          </div>
        </div>
      </div>
    </ReticleFrame>
  );
}

/* ─── Pillar 01: Exact TopSpotlightBar.tsx (Idle + Hover-Expanded) ─── */
function FloatingBarPreview({ language }: { language: AppLanguage }) {
  const t = COPY[language].overlay;
  const l = PREVIEW_LABELS[language];

  return (
    <ReticleFrame className="border border-slate-200 bg-[#050608] dark:border-white/[0.12]">
      <div className="relative flex aspect-[16/9] w-full flex-col items-center justify-between overflow-hidden bg-[#06070A] p-5 sm:p-7">
        {/* Subtle simulated desktop backdrop behind translucent glass */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage:
              'radial-gradient(ellipse 65% 45% at 50% 0%, rgba(255,255,255,0.12), transparent 70%), linear-gradient(to right, rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.03) 1px, transparent 1px)',
            backgroundSize: '100% 100%, 40px 40px, 40px 40px',
          }}
        />

        {/* At Rest: Exact TopSpotlightBar Idle Pill */}
        <div className="relative flex w-full flex-col items-center gap-2">
          <span className="font-mono text-[10px] tracking-[0.14em] text-neutral-500 uppercase">
            {l.atRest}
          </span>
          <div
            className="relative w-fit min-w-[230px] max-w-[330px] overflow-hidden rounded-[20px] border border-white/[0.15] bg-[#222429]/58 backdrop-blur-2xl"
            style={{
              boxShadow:
                '0 0 28px 2px rgba(255,255,255,0.1), 0 8px 24px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,255,255,0.22)',
            }}
          >
            <div
              aria-hidden="true"
              className="mx-auto h-[1.5px] w-2/3 rounded-full bg-gradient-to-r from-transparent via-white/75 to-transparent"
            />
            <div className="px-4 py-2 text-center">
              <p className="truncate text-[10.5px] leading-tight text-neutral-300/90">
                <span>{t.you}: </span>
                <span>{l.restYou}</span>
              </p>
              <p className="mt-0.5 truncate text-[12px] font-medium leading-snug text-white">
                <span>{t.aether}: </span>
                <span>{l.restReply}</span>
              </p>
            </div>
          </div>
        </div>

        <div
          aria-hidden="true"
          className="relative h-5 w-px bg-gradient-to-b from-white/10 via-white/40 to-white/10"
        />

        {/* On Hover: Exact TopSpotlightBar Expanded Pill */}
        <div className="relative flex w-full flex-col items-center gap-2">
          <span className="font-mono text-[10px] tracking-[0.14em] text-neutral-400 uppercase">
            {l.onHover}
          </span>
          <div
            className="relative w-full max-w-[420px] overflow-hidden rounded-[20px] border border-white/[0.2] bg-[#222429]/92 backdrop-blur-2xl"
            style={{
              boxShadow:
                '0 0 44px 6px rgba(255,255,255,0.18), 0 14px 36px rgba(0,0,0,0.8), inset 0 1px 0 rgba(255,255,255,0.42)',
            }}
          >
            <div
              aria-hidden="true"
              className="mx-auto h-[1.5px] w-2/3 rounded-full bg-gradient-to-r from-transparent via-white to-transparent"
            />
            <div className="px-3.5 pt-2 pb-2.5">
              {/* Top Drag & Controls Row */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <GripHorizontal className="h-3.5 w-3.5 shrink-0 text-neutral-500" />
                  <div className="flex h-3 shrink-0 items-end gap-[1.5px]" aria-hidden="true">
                    <span className="h-[4px] w-[1.5px] rounded-full bg-white" />
                    <span className="h-[9px] w-[1.5px] rounded-full bg-white" />
                    <span className="h-[6px] w-[1.5px] rounded-full bg-white" />
                    <span className="h-[11px] w-[1.5px] rounded-full bg-white" />
                  </div>
                  <span className="font-display text-[11.5px] font-semibold tracking-tight text-white whitespace-nowrap shrink-0">
                    Aether
                  </span>
                  <span aria-hidden="true" className="text-[10px] text-neutral-500">
                    ·
                  </span>
                  <span className="truncate text-[10.5px] text-neutral-300">{l.listening}</span>
                  <span aria-hidden="true" className="hidden text-[10px] text-neutral-600 sm:inline">
                    ·
                  </span>
                  <span className="hidden truncate font-mono text-[10px] text-emerald-400 sm:inline">
                    {l.actionSummary}
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-black">
                    <Mic className="h-3.5 w-3.5" />
                  </span>
                  <span className="flex h-7 items-center gap-1 rounded-full border border-white/[0.16] bg-white/[0.06] px-2.5 text-[11px] font-medium text-neutral-100 whitespace-nowrap">
                    <Maximize2 className="h-2.5 w-2.5" />
                    <span>{t.unfold}</span>
                  </span>
                </div>
              </div>

              {/* You / Aether Lines */}
              <div className="mt-2 space-y-1.5 border-t border-white/[0.1] pt-2">
                <div className="flex items-baseline gap-2 text-[11.5px]">
                  <span className="w-11 shrink-0 font-medium text-neutral-400">{t.you}</span>
                  <span className="truncate text-neutral-300">{l.restYou}</span>
                </div>
                <div className="flex items-baseline gap-2 text-[11.5px]">
                  <span className="w-11 shrink-0 font-medium text-white">{t.aether}</span>
                  <span className="truncate text-neutral-100">{l.restReply}</span>
                </div>
              </div>

              {/* Dock-Style Input Pill */}
              <div className="mt-2 flex items-center gap-2 rounded-full border border-white/[0.15] bg-[#121316]/85 py-1 pr-1 pl-3.5">
                <span className="min-w-0 flex-1 truncate py-0.5 text-[12px] text-neutral-400/90">
                  {t.placeholder}
                </span>
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white text-black">
                  <ArrowUp className="h-3.5 w-3.5 stroke-[2.25]" />
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </ReticleFrame>
  );
}

/* ─── Pillar 02: Exact BridgeSettingsView.tsx + ApprovedAppsView.tsx ─── */
function PcControlsPreview({ language }: { language: AppLanguage }) {
  const s = COPY[language].settings;
  const a = COPY[language].apps;
  const l = PREVIEW_LABELS[language];

  const rows = [
    { label: s.allowOpenApp, desc: s.allowOpenAppDesc, checked: true },
    { label: s.allowMusic, desc: s.allowMusicDesc, checked: true },
    { label: s.allowVpn, desc: s.allowVpnDesc, checked: true },
    { label: s.requireConfirm, desc: s.requireConfirmDesc, checked: false },
  ];

  const apps = [
    { name: 'Spotify', target: 'spotify' },
    { name: 'Discord', target: 'discord' },
    { name: 'Happ VPN', target: 'happ' },
  ];

  return (
    <ReticleFrame className="border border-slate-200 bg-[#050608] dark:border-white/[0.12]">
      <div className="relative flex aspect-[16/9] w-full items-center justify-center overflow-hidden bg-black p-4 sm:p-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage:
              'radial-gradient(ellipse 80% 60% at 50% 105%, rgba(255,255,255,0.16), transparent 72%)',
          }}
        />

        <div className="relative grid w-full grid-cols-1 gap-3 sm:grid-cols-12 sm:gap-4">
          {/* Exact Execution Mode + Permission Checkbox Card from BridgeSettingsView.tsx */}
          <div className="flex flex-col gap-2.5 sm:col-span-7">
            <div className="rounded-[20px] border border-white/[0.12] bg-[#101115]/95 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 font-display text-[11px] font-semibold text-white">
                  <Laptop className="h-3.5 w-3.5 text-neutral-200" />
                  <span>{s.targetTitle}</span>
                </span>
              </div>
              <div className="mt-2.5 grid grid-cols-3 gap-1.5">
                <span className="rounded-lg border border-white bg-white px-2 py-1.5 text-center text-[10px] font-semibold text-black truncate">
                  {s.modeNative}
                </span>
                <span className="rounded-lg border border-white/[0.1] px-2 py-1.5 text-center text-[10px] font-medium text-neutral-300 truncate">
                  {s.modeBridge}
                </span>
                <span className="rounded-lg border border-white/[0.1] px-2 py-1.5 text-center text-[10px] font-medium text-neutral-300 truncate">
                  {s.modeSandbox}
                </span>
              </div>
            </div>

            <div className="divide-y divide-white/[0.08] rounded-[20px] border border-white/[0.12] bg-[#101115]/95">
              {rows.map((item) => (
                <div key={item.label} className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <div className="min-w-0">
                    <div className="truncate text-[11.5px] font-medium text-white">
                      {item.label}
                    </div>
                    <div className="truncate text-[9.5px] text-neutral-400">{item.desc}</div>
                  </div>
                  <span
                    aria-hidden="true"
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border ${
                      item.checked
                        ? 'border-white bg-white text-black'
                        : 'border-white/30 bg-black/50'
                    }`}
                  >
                    {item.checked && <Check className="h-3 w-3 stroke-[3]" />}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Exact Approved Apps Table from ApprovedAppsView.tsx */}
          <div className="flex flex-col overflow-hidden rounded-[20px] border border-white/[0.12] bg-[#101115]/95 sm:col-span-5">
            <div className="border-b border-white/[0.08] bg-black/40 px-3.5 py-2.5">
              <div className="font-display text-[11px] font-semibold text-white">{s.tabs.apps}</div>
            </div>
            <div className="grid grid-cols-[1fr_auto_auto] gap-2 border-b border-white/[0.08] bg-black/25 px-3.5 py-2 text-[9.5px] font-medium text-neutral-400">
              <span>{l.colApp}</span>
              <span>{l.colStatus}</span>
              <span className="w-4" aria-hidden="true" />
            </div>
            <div className="flex-1 divide-y divide-white/[0.06]">
              {apps.map((app) => (
                <div
                  key={app.name}
                  className="grid grid-cols-[1fr_auto_auto] items-center gap-2 px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="truncate text-[11.5px] font-medium text-white">{app.name}</div>
                    <div className="truncate font-mono text-[9.5px] text-neutral-400">
                      {app.target}
                    </div>
                  </div>
                  <span className="text-[10.5px] font-medium text-white underline decoration-white/40 underline-offset-4">
                    {l.allowed}
                  </span>
                  <Trash2 className="h-3.5 w-3.5 text-neutral-500" aria-hidden="true" />
                </div>
              ))}
            </div>
            <div className="border-t border-white/[0.08] px-3.5 py-2 text-right">
              <span className="inline-flex items-center rounded-lg bg-white px-2.5 py-1 text-[10px] font-semibold text-black">
                + {a.addBtn}
              </span>
            </div>
          </div>
        </div>
      </div>
    </ReticleFrame>
  );
}

/* ─── Pillar 03: Exact PhonePairModal.tsx + Android App Screen ─── */
const QR_MATRIX = [
  '111111101010101111111',
  '100000100101001000001',
  '101110101110101011101',
  '101110100011001011101',
  '101110101010101011101',
  '100000100110001000001',
  '111111101010101111111',
  '000000001101100000000',
  '101101110010110101101',
  '010010001101001010010',
  '111010110110101101110',
  '001101001001010010101',
  '101011110111011110011',
  '000000001010100101100',
  '111111100101110110101',
  '100000101100010011010',
  '101110101011101100111',
  '101110100110010110100',
  '101110101101101001011',
  '100000100010010101100',
  '111111101101011010111',
];

function MiniQrSvg() {
  const size = QR_MATRIX.length;
  return (
    <svg
      viewBox={`0 0 ${size + 2} ${size + 2}`}
      className="h-24 w-24 rounded-md bg-white sm:h-[108px] sm:w-[108px]"
      role="img"
      aria-label="QR pairing code preview"
    >
      {QR_MATRIX.map((row, y) =>
        row.split('').map((cell, x) =>
          cell === '1' ? (
            <rect key={`${x}-${y}`} x={x + 1} y={y + 1} width="1" height="1" fill="#000000" />
          ) : null
        )
      )}
    </svg>
  );
}

function PhonePairPreview({ language }: { language: AppLanguage }) {
  const p = COPY[language].pairPhone;
  const a = COPY[language].assistant;
  const l = PREVIEW_LABELS[language];

  return (
    <ReticleFrame className="border border-slate-200 bg-[#050608] dark:border-white/[0.12]">
      <div className="relative flex aspect-[16/9] w-full items-center justify-center overflow-hidden bg-black p-4 sm:p-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage:
              'radial-gradient(ellipse 68% 72% at 50% 50%, rgba(255,255,255,0.12), transparent 72%)',
          }}
        />

        <div className="relative flex w-full max-w-[580px] items-center justify-center gap-4 sm:gap-6">
          {/* Exact PhonePairModal.tsx */}
          <div className="relative w-full max-w-[300px] overflow-hidden rounded-[22px] border border-white/[0.14] bg-[#0D0E12] p-4 text-white shadow-2xl">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-0 left-1/2 h-[2px] w-2/3 -translate-x-1/2 bg-gradient-to-r from-transparent via-white/75 to-transparent"
            />
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/[0.12] bg-white/[0.06]">
                  <Smartphone className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0">
                  <div className="font-display text-xs font-semibold leading-tight tracking-tight">
                    {p.title}
                  </div>
                  <div className="truncate text-[9px] text-neutral-400">{l.qrHint}</div>
                </div>
              </div>
              <X className="h-3.5 w-3.5 shrink-0 text-neutral-400" aria-hidden="true" />
            </div>

            <div className="mt-3 flex flex-col items-center">
              <div className="rounded-xl border border-white/[0.18] bg-white p-2 shadow-sm">
                <MiniQrSvg />
              </div>

              <div className="mt-2.5 flex w-full items-center justify-between rounded-lg border border-white/[0.08] bg-black/40 px-2.5 py-1.5 text-[9.5px]">
                <span className="flex items-center gap-1.5 text-neutral-400">
                  <Wifi className="h-3 w-3" />
                  <span>DESKTOP-PC</span>
                </span>
                <span className="font-mono text-neutral-200">192.168.1.24:3000</span>
              </div>

              <div className="mt-1.5 flex w-full items-center justify-between text-[9px] text-neutral-400">
                <span className="truncate pr-2">{l.qrAppsCount}</span>
                <span className="font-mono tabular-nums text-neutral-200">3</span>
              </div>
            </div>

            <div className="mt-3 flex items-center gap-1.5">
              <span className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-white/[0.12] bg-white/[0.04] px-2 py-1.5 text-[10px] font-medium text-neutral-100 whitespace-nowrap">
                <Copy className="h-3 w-3" />
                <span>{p.copyCode}</span>
              </span>
              <span className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-white px-2 py-1.5 text-[10px] font-semibold text-black whitespace-nowrap">
                <RefreshCw className="h-3 w-3" />
                <span>{p.newQr}</span>
              </span>
            </div>
          </div>

          {/* Hairline Local Wi-Fi Link */}
          <div className="hidden flex-col items-center gap-1.5 sm:flex" aria-hidden="true">
            <span className="h-1.5 w-1.5 rounded-full bg-white" />
            <span className="h-px w-8 border-t border-dashed border-white/45" />
            <span className="font-mono text-[9px] text-neutral-400">Wi-Fi</span>
          </div>

          {/* Exact Android App Screen (App.tsx header + AssistantView.tsx empty/paired) */}
          <div className="hidden w-[198px] shrink-0 flex-col overflow-hidden rounded-[24px] border border-white/[0.2] bg-black shadow-[0_24px_60px_-20px_rgba(255,255,255,0.2)] sm:flex">
            {/* Exact Android Header */}
            <div className="flex h-11 items-center justify-between gap-1.5 border-b border-white/[0.08] bg-black/90 px-2">
              <Menu className="h-4 w-4 text-white" aria-hidden="true" />
              <div className="min-w-0 flex-1 text-center">
                <div className="font-display text-[11px] font-semibold leading-none text-white">
                  Aether
                </div>
                <div className="mt-0.5 truncate font-mono text-[8.5px] text-neutral-400">
                  gemini-2.5-flash
                </div>
              </div>
              <div className="flex items-center gap-1">
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-white text-black">
                  <QrCode className="h-3.5 w-3.5" />
                </span>
                <Minimize2 className="h-3.5 w-3.5 text-neutral-300" aria-hidden="true" />
              </div>
            </div>

            {/* Exact Android Spotlight Body */}
            <div
              className="flex flex-1 flex-col items-center justify-between px-3 pt-5 pb-3 text-center"
              style={{
                backgroundImage:
                  'radial-gradient(ellipse 95% 60% at 50% 106%, rgba(255,255,255,0.28) 0%, rgba(165,168,175,0.12) 40%, #000000 84%)',
              }}
            >
              <div className="flex flex-col items-center">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/[0.18] bg-[#111216] font-display text-sm font-semibold text-white shadow-lg">
                  A
                </div>
                <p className="mt-2.5 font-display text-[12px] font-semibold text-white">
                  {a.emptyTitle}
                </p>
                <p className="mt-1 font-mono text-[8.5px] text-emerald-400">{l.pairedWith}</p>
                <span className="mt-2.5 inline-flex items-center rounded-md border border-white/[0.12] bg-white/[0.05] px-2 py-0.5 text-[9px] text-neutral-300">
                  {l.sendToNotes}
                </span>
              </div>

              {/* Exact Mobile Prompt Dock */}
              <div className="mt-4 w-full rounded-[16px] border border-white/[0.15] bg-[#222429]/85 px-2.5 py-2 backdrop-blur-xl">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[9.5px] text-neutral-400">{a.placeholderWeb}</span>
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white text-black">
                    <ArrowUp className="h-3 w-3 stroke-[2.25]" />
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </ReticleFrame>
  );
}

export function WebsiteView({
  language,
  onChangeLanguage,
  onOpenAssistant,
  onOpenProviders,
}: WebsiteViewProps) {
  const t = COPY[language];
  const [exeInfo, setExeInfo] = useState<DesktopExeInfo>({
    available: false,
    pcVersion: '1.0.000',
    androidVersion: '1.0.000',
    webVersion: '1.0.000',
  });
  const [downloadingType, setDownloadingType] = useState<'installer' | 'portable' | 'android' | null>(null);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  useEffect(() => {
    void fetchDesktopExeInfo().then(setExeInfo);
  }, []);

  async function handleDownload(kind: 'installer' | 'portable' | 'android') {
    if (downloadingType) return;
    setDownloadingType(kind);
    setDownloadProgress(0);
    setDownloadError(null);
    try {
      await downloadDesktopExeChunked(kind, setDownloadProgress);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setDownloadingType(null);
    }
  }

  const pcVersion = exeInfo.pcVersion || '1.0.000';
  const androidVersion = exeInfo.androidVersion || '1.0.000';
  const webVersion = exeInfo.webVersion || '1.0.000';
  const installerSizeMb = Math.round(
    (exeInfo.installerSizeBytes || exeInfo.sizeBytes || 0) / (1024 * 1024)
  );
  const androidSizeLabel = exeInfo.androidSizeBytes
    ? exeInfo.androidSizeBytes >= 1024 * 1024
      ? `${(exeInfo.androidSizeBytes / (1024 * 1024)).toFixed(1)} MB`
      : `${Math.round(exeInfo.androidSizeBytes / 1024)} KB`
    : '';

  const renderPillarVisual = (idx: number) => {
    if (idx === 0) return <FloatingBarPreview language={language} />;
    if (idx === 1) return <PcControlsPreview language={language} />;
    return <PhonePairPreview language={language} />;
  };

  return (
    <div className="relative h-full w-full overflow-y-auto bg-slate-50 text-slate-900 dark:bg-[#030406] dark:text-white">
      {/* Subtle Grid Field */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 opacity-[0.04] dark:opacity-[0.06]"
        style={{
          backgroundImage:
            'linear-gradient(to right, currentColor 1px, transparent 1px), linear-gradient(to bottom, currentColor 1px, transparent 1px)',
          backgroundSize: '72px 72px',
        }}
      />

      {/* Top Bar with Language Switch at the Top */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-slate-50/85 backdrop-blur-xl dark:border-white/[0.1] dark:bg-[#030406]/82">
        <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-4 px-6">
          <a
            href="#overview"
            className="font-display text-lg font-semibold tracking-[0.08em] text-slate-900 uppercase whitespace-nowrap shrink-0 dark:text-white"
          >
            Aether
          </a>

          <nav
            aria-label="Website navigation"
            className="hidden items-center gap-8 text-sm font-medium text-slate-600 md:flex dark:text-neutral-400"
          >
            <a
              href="#overview"
              className="transition-colors hover:text-slate-900 whitespace-nowrap shrink-0 dark:hover:text-white"
            >
              {t.nav.overview}
            </a>
            <a
              href="#features"
              className="transition-colors hover:text-slate-900 whitespace-nowrap shrink-0 dark:hover:text-white"
            >
              {t.nav.features}
            </a>
            <a
              href="#desktop"
              className="transition-colors hover:text-slate-900 whitespace-nowrap shrink-0 dark:hover:text-white"
            >
              {t.nav.downloads}
            </a>
            <button
              type="button"
              onClick={onOpenAssistant}
              className="transition-colors hover:text-slate-900 whitespace-nowrap shrink-0 dark:hover:text-white"
            >
              {t.nav.openApp}
            </button>
            <a href="/aether-notes/" className="transition-colors hover:text-slate-900 whitespace-nowrap shrink-0 dark:hover:text-white">Aether Notes</a>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <div
              role="group"
              aria-label={t.languageLabel}
              className="flex items-center border border-slate-300 bg-white/60 p-0.5 dark:border-white/[0.2] dark:bg-black/45"
            >
              <button
                type="button"
                aria-pressed={language === 'en'}
                onClick={() => onChangeLanguage('en')}
                className={`px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  language === 'en'
                    ? 'bg-slate-900 text-white dark:bg-white dark:text-black'
                    : 'text-slate-600 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-white'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                aria-pressed={language === 'ru'}
                onClick={() => onChangeLanguage('ru')}
                className={`px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  language === 'ru'
                    ? 'bg-slate-900 text-white dark:bg-white dark:text-black'
                    : 'text-slate-600 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-white'
                }`}
              >
                RU
              </button>
            </div>

            <a
              href="#desktop"
              className="hidden border border-slate-900 bg-slate-900 px-4 py-2 text-xs font-semibold tracking-wide text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0 sm:inline-block dark:border-white dark:bg-white dark:text-black dark:hover:bg-neutral-200"
            >
              {t.nav.download}
            </a>
          </div>
        </div>
      </header>

      <main className="relative z-10">
        {/* Hero with Rising White Spotlight + Real Aether App Window */}
        <section
          id="overview"
          className="relative flex min-h-[82svh] w-full items-center overflow-hidden border-b border-white/[0.08] bg-[#030406] text-white"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_78%_58%_at_50%_104%,rgba(255,255,255,0.18)_0%,rgba(148,163,184,0.08)_38%,#030406_76%)]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-white/35 to-transparent"
          />

          <div className="relative mx-auto grid w-full max-w-[1200px] grid-cols-1 items-center gap-12 px-6 py-20 lg:grid-cols-12 lg:gap-10 lg:py-24">
            <div className="lg:col-span-6">
              <h1
                className="font-display font-semibold tracking-[-0.035em] text-white"
                style={{
                  fontSize: 'clamp(2.5rem, 5vw, 4.35rem)',
                  lineHeight: 1.04,
                  textWrap: 'balance',
                }}
              >
                {t.site.heroTitle}
              </h1>

              <p className="mt-6 max-w-xl text-base leading-relaxed text-neutral-300 md:text-lg">
                {t.site.heroSub}
              </p>

              <div className="mt-9 flex flex-wrap items-center gap-3.5">
                <button
                  type="button"
                  disabled={Boolean(downloadingType)}
                  onClick={() => void handleDownload('installer')}
                  className="flex min-h-[46px] items-center gap-2.5 border border-white bg-white px-6 py-3 text-sm font-semibold text-black transition-colors hover:bg-neutral-200 disabled:opacity-60 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                >
                  <Download className="h-4 w-4" />
                  <span>
                    {downloadingType === 'installer'
                      ? `${t.site.streaming} ${downloadProgress}%`
                      : `${t.site.btnWindows} v${pcVersion}`}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={Boolean(downloadingType)}
                  onClick={() => void handleDownload('android')}
                  className="flex min-h-[46px] items-center gap-2 border border-white/35 bg-black/35 px-5 py-3 text-sm font-medium text-white backdrop-blur-md transition-colors hover:border-white hover:bg-white/10 disabled:opacity-60 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                >
                  <Download className="h-4 w-4" />
                  <span>
                    {downloadingType === 'android'
                      ? `${t.site.streaming} ${downloadProgress}%`
                      : `${t.site.btnAndroid} v${androidVersion}`}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={onOpenAssistant}
                  className="flex min-h-[46px] items-center gap-1.5 px-3 py-3 text-sm font-medium text-neutral-300 transition-colors hover:text-white whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                >
                  <span>
                    {t.site.btnWeb} v{webVersion}
                  </span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>

              {(downloadingType || downloadError) && (
                <div className="mt-6 max-w-md space-y-2">
                  {downloadingType && (
                    <>
                      <div className="flex items-center justify-between font-mono text-xs tabular-nums text-neutral-300">
                        <span>{t.site.downloadingChunks}</span>
                        <span>{downloadProgress}%</span>
                      </div>
                      <div className="h-px w-full bg-white/20">
                        <div
                          className="h-full bg-white transition-all duration-150"
                          style={{ width: `${downloadProgress}%` }}
                        />
                      </div>
                    </>
                  )}
                  {downloadError && <p className="text-xs text-red-400">{downloadError}</p>}
                </div>
              )}

              <div className="mt-10 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-white/15 pt-5 font-mono text-xs tabular-nums text-neutral-400">
                <span>
                  Windows {pcVersion}
                  {installerSizeMb ? ` (${installerSizeMb} MB)` : ''}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Android {androidVersion}
                  {androidSizeLabel ? ` (${androidSizeLabel})` : ''}
                </span>
                <span aria-hidden="true">·</span>
                <span>Web {webVersion}</span>
                <span aria-hidden="true">·</span>
                <span>{t.site.metaSuffix}</span>
              </div>
            </div>

            <div className="lg:col-span-6">
              <HeroAppWindowPreview language={language} pcVersion={pcVersion} />
            </div>
          </div>
        </section>

        {/* Three Main Features — Exact Real Interface Elements */}
        <section id="features" className="mx-auto max-w-[1200px] px-6 py-24 md:py-32">
          <div className="border-b border-slate-200 pb-10 dark:border-white/[0.1]">
            <h2
              className="max-w-2xl font-display font-semibold tracking-[-0.03em] text-slate-900 dark:text-white"
              style={{ fontSize: 'clamp(1.9rem, 3.6vw, 3rem)', lineHeight: 1.08, textWrap: 'balance' }}
            >
              {t.site.sectionTitle}
            </h2>
          </div>

          <div className="divide-y divide-slate-200 dark:divide-white/[0.1]">
            {t.site.pillars.map((pillar, idx) => {
              const reversed = idx === 1;
              return (
                <article
                  key={pillar.num}
                  className="grid grid-cols-1 items-center gap-10 py-16 lg:grid-cols-12 lg:gap-14 lg:py-24"
                >
                  <div className={reversed ? 'order-1 lg:order-2 lg:col-span-5' : 'lg:col-span-5'}>
                    <p className="font-mono text-xs tabular-nums text-slate-500 dark:text-neutral-500">
                      {pillar.num}
                    </p>
                    <h3 className="mt-4 font-display text-2xl font-semibold tracking-[-0.02em] text-slate-900 md:text-3xl dark:text-white">
                      {pillar.title}
                    </h3>
                    <p className="mt-4 text-base leading-relaxed text-slate-600 dark:text-neutral-400">
                      {pillar.body}
                    </p>
                    <p className="mt-6 font-mono text-xs tabular-nums text-slate-500 dark:text-neutral-500">
                      {pillar.specs}
                    </p>
                  </div>
                  <div className={reversed ? 'order-2 lg:order-1 lg:col-span-7' : 'lg:col-span-7'}>
                    {renderPillarVisual(idx)}
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* Downloads */}
        <section
          id="desktop"
          className="border-t border-slate-200 bg-slate-100/70 py-24 md:py-28 dark:border-white/[0.1] dark:bg-[#05070A]"
        >
          <div className="mx-auto max-w-[1200px] px-6">
            <ReticleFrame className="relative overflow-hidden border border-slate-300/80 bg-white/95 dark:border-white/[0.14] dark:bg-[#080B10]">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-slate-200/55 via-transparent to-transparent dark:from-white/[0.06]"
              />

              <div className="relative px-6 py-12 md:px-12 md:py-16">
                <div className="border-b border-slate-200 pb-8 dark:border-white/[0.1]">
                  <h2
                    className="font-display font-semibold tracking-[-0.03em] text-slate-900 dark:text-white"
                    style={{ fontSize: 'clamp(1.75rem, 3.2vw, 2.75rem)', lineHeight: 1.06 }}
                  >
                    {t.site.deployTitle}
                  </h2>
                  <p className="mt-2.5 max-w-xl text-sm leading-relaxed text-slate-600 dark:text-neutral-400">
                    {t.site.deploySub}
                  </p>
                </div>

                <div className="mt-2 divide-y divide-slate-200 dark:divide-white/[0.1]">
                  {/* Windows */}
                  <div className="flex flex-col justify-between gap-5 py-7 sm:flex-row sm:items-center">
                    <div>
                      <div className="flex items-baseline gap-3">
                        <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                          {t.site.winTitle}
                        </h3>
                        <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-neutral-400">
                          v{pcVersion}
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-slate-600 dark:text-neutral-400">
                        {t.site.winDesc}
                        {installerSizeMb ? ` · ${installerSizeMb} MB` : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                      <button
                        type="button"
                        disabled={Boolean(downloadingType)}
                        onClick={() => void handleDownload('installer')}
                        className="flex min-h-[42px] items-center gap-2 border border-slate-900 bg-slate-900 px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap shrink-0 dark:border-white dark:bg-white dark:text-black dark:hover:bg-neutral-200"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>
                          {downloadingType === 'installer'
                            ? `${downloadProgress}%`
                            : t.site.winInstaller}
                        </span>
                      </button>
                      {exeInfo.portableAvailable && (
                        <button
                          type="button"
                          disabled={Boolean(downloadingType)}
                          onClick={() => void handleDownload('portable')}
                          className="flex min-h-[42px] items-center gap-2 border border-slate-300 px-4 py-2.5 text-xs font-medium text-slate-800 transition-colors hover:border-slate-900 hover:bg-slate-100 disabled:opacity-60 whitespace-nowrap shrink-0 dark:border-white/[0.2] dark:text-neutral-200 dark:hover:border-white dark:hover:bg-white/[0.06]"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>
                            {downloadingType === 'portable'
                              ? `${downloadProgress}%`
                              : t.site.winPortable}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Android */}
                  <div className="flex flex-col justify-between gap-5 py-7 sm:flex-row sm:items-center">
                    <div>
                      <div className="flex items-baseline gap-3">
                        <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                          {t.site.androidTitle}
                        </h3>
                        <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-neutral-400">
                          v{androidVersion}
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-slate-600 dark:text-neutral-400">
                        {t.site.androidDesc}
                        {androidSizeLabel ? ` · ${androidSizeLabel}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(downloadingType)}
                      onClick={() => void handleDownload('android')}
                      className="flex min-h-[42px] items-center gap-2 border border-slate-300 px-5 py-2.5 text-xs font-semibold text-slate-900 transition-colors hover:border-slate-900 hover:bg-slate-100 disabled:opacity-60 whitespace-nowrap shrink-0 dark:border-white/[0.25] dark:text-white dark:hover:border-white dark:hover:bg-white/[0.08]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>
                        {downloadingType === 'android'
                          ? `${downloadProgress}%`
                          : t.site.androidBtn}
                      </span>
                    </button>
                  </div>

                  {/* Web */}
                  <div className="flex flex-col justify-between gap-5 py-7 sm:flex-row sm:items-center">
                    <div>
                      <div className="flex items-baseline gap-3">
                        <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                          {t.site.webTitle}
                        </h3>
                        <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-neutral-400">
                          v{webVersion}
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-slate-600 dark:text-neutral-400">
                        {t.site.webDesc}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={onOpenAssistant}
                      className="flex min-h-[42px] items-center gap-2 border border-slate-300 px-5 py-2.5 text-xs font-semibold text-slate-900 transition-colors hover:border-slate-900 hover:bg-slate-100 whitespace-nowrap shrink-0 dark:border-white/[0.25] dark:text-white dark:hover:border-white dark:hover:bg-white/[0.08]"
                    >
                      <span>{t.site.webBtn}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="flex flex-col justify-between gap-5 py-7 sm:flex-row sm:items-center">
                    <div>
                      <div className="flex items-baseline gap-3">
                        <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">Aether Notes</h3>
                        <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-neutral-400">v0.2.000</span>
                      </div>
                      <p className="mt-1 text-sm text-slate-600 dark:text-neutral-400">
                        {language === 'ru'
                          ? 'Заметки с ИИ-панелью: вопросы без правок, редактирование с откатом и подсветка текста. Без управления ПК и плавающей панели.'
                          : 'Notes app with AI sidebar: ask without editing, edit with Undo, and light up key passages. No PC control or floating bar.'}
                      </p>
                    </div>
                    <a
                      href="/aether-notes/"
                      className="flex min-h-[42px] items-center gap-2 border border-slate-300 px-5 py-2.5 text-xs font-semibold text-slate-900 transition-colors hover:border-slate-900 hover:bg-slate-100 whitespace-nowrap shrink-0 dark:border-white/[0.25] dark:text-white dark:hover:border-white dark:hover:bg-white/[0.08]"
                    >
                      <span>{language === 'ru' ? 'Открыть Aether Notes' : 'Open Aether Notes'}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </div>

                {(downloadingType || downloadError) && (
                  <div className="mt-6 space-y-2 border-t border-slate-200 pt-5 dark:border-white/[0.1]">
                    {downloadingType && (
                      <>
                        <div className="flex items-center justify-between font-mono text-xs tabular-nums text-slate-600 dark:text-neutral-300">
                          <span>{t.site.downloadingChunks}</span>
                          <span>{downloadProgress}%</span>
                        </div>
                        <div className="h-px w-full bg-slate-200 dark:bg-white/15">
                          <div
                            className="h-full bg-slate-900 transition-all duration-150 dark:bg-white"
                            style={{ width: `${downloadProgress}%` }}
                          />
                        </div>
                      </>
                    )}
                    {downloadError && (
                      <p className="text-xs text-red-600 dark:text-red-400">{downloadError}</p>
                    )}
                  </div>
                )}
              </div>
            </ReticleFrame>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="relative z-10 border-t border-slate-200 bg-slate-50 py-10 dark:border-white/[0.08] dark:bg-[#030406]">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-6 px-6 text-xs text-slate-500 dark:text-neutral-400">
          <div className="flex items-center gap-3">
            <span className="font-display text-sm font-semibold tracking-[0.08em] text-slate-900 uppercase dark:text-white">
              Aether
            </span>
            <span aria-hidden="true">·</span>
            <span>{LICENSE_OWNER}</span>
          </div>

          <div className="flex flex-wrap items-center gap-6">
            <a href="#overview" className="transition-colors hover:text-slate-900 dark:hover:text-white">
              {t.nav.overview}
            </a>
            <a href="#features" className="transition-colors hover:text-slate-900 dark:hover:text-white">
              {t.nav.features}
            </a>
            <button
              type="button"
              onClick={onOpenAssistant}
              className="transition-colors hover:text-slate-900 dark:hover:text-white"
            >
              {t.nav.assistant}
            </button>
            <button
              type="button"
              onClick={onOpenProviders}
              className="transition-colors hover:text-slate-900 dark:hover:text-white"
            >
              {t.nav.providers}
            </button>
            <a href="/aether-notes/" className="transition-colors hover:text-slate-900 dark:hover:text-white">Aether Notes</a>
            <a
              href={LICENSE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="transition-colors hover:text-slate-900 dark:hover:text-white"
            >
              {LICENSE_NAME} ({LICENSE_OWNER})
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
