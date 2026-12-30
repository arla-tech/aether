import {
  AppWindow,
  KeyRound,
  Moon,
  Scale,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import { COPY, type AppLanguage } from '../../lib/i18n';
import { LICENSE_NAME, LICENSE_OWNER, LICENSE_URL } from '../../lib/license';
import type {
  ApprovedApp,
  PcState,
  ProviderProfile,
  SettingsTab,
  SystemPermissions,
} from '../../types';
import { ApprovedAppsView } from './ApprovedAppsView';
import { BridgeSettingsView } from './BridgeSettingsView';
import { ProvidersView } from './ProvidersView';

interface SettingsViewProps {
  activeTab: SettingsTab;
  onSelectTab: (tab: SettingsTab) => void;
  language: AppLanguage;
  onChangeLanguage: (lang: AppLanguage) => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onOpenLicense: () => void;
  isAndroidApp: boolean;
  nativePcAvailable: boolean;
  nativePcPlatform?: string;
  // Providers
  providers: ProviderProfile[];
  activeProviderId: string;
  activeModel: string;
  hasServerGeminiKey: boolean;
  configuredProvidersCount: number;
  onUpdateProvider: (id: string, patch: Partial<ProviderProfile>) => void;
  onInspectProvider: (id: string) => Promise<void>;
  onAutoDetectKey: (apiKey: string) => Promise<void>;
  onAddCustomProvider: (name: string, baseUrl: string, apiKey: string, initialModel: string) => void;
  onDeleteProvider: (id: string) => void;
  onSelectModel: (providerId: string, model: string) => void;
  // PC & Permissions
  permissions: SystemPermissions;
  apps: ApprovedApp[];
  pcState: PcState;
  onUpdatePermissions: (patch: Partial<SystemPermissions>) => void;
  onPingBridge: () => Promise<void>;
  // Approved Apps
  onAddApp: (app: Omit<ApprovedApp, 'id'>) => void;
  onToggleApp: (id: string) => void;
  onDeleteApp: (id: string) => void;
}

export function SettingsView({
  activeTab,
  onSelectTab,
  language,
  onChangeLanguage,
  darkMode,
  onToggleDarkMode,
  onOpenLicense,
  isAndroidApp,
  nativePcAvailable,
  nativePcPlatform,
  providers,
  activeProviderId,
  activeModel,
  hasServerGeminiKey,
  configuredProvidersCount,
  onUpdateProvider,
  onInspectProvider,
  onAutoDetectKey,
  onAddCustomProvider,
  onDeleteProvider,
  onSelectModel,
  permissions,
  apps,
  pcState,
  onUpdatePermissions,
  onPingBridge,
  onAddApp,
  onToggleApp,
  onDeleteApp,
}: SettingsViewProps) {
  const t = COPY[language].settings;
  const langCopy = COPY[language];
  const enabledAppsCount = apps.filter((a) => a.enabled).length;

  const tabs: Array<{
    id: SettingsTab;
    label: string;
    icon: typeof SlidersHorizontal;
    meta?: string;
  }> = [
    { id: 'general', label: t.tabs.general, icon: SlidersHorizontal },
    {
      id: 'providers',
      label: t.tabs.providers,
      icon: KeyRound,
      meta: String(configuredProvidersCount),
    },
    ...(nativePcAvailable
      ? [
          { id: 'pc' as SettingsTab, label: t.tabs.pc, icon: ShieldCheck },
          {
            id: 'apps' as SettingsTab,
            label: t.tabs.apps,
            icon: AppWindow,
            meta: String(enabledAppsCount),
          },
        ]
      : []),
  ];

  const resolvedTab = tabs.some((item) => item.id === activeTab) ? activeTab : 'general';
  const versionLabel = isAndroidApp ? 'Android v1.0.000' : nativePcAvailable ? 'Windows v1.0.000' : 'Web v1.0.000';

  return (
    <div className="spotlight-canvas h-full overflow-y-auto px-4 sm:px-6 pt-6 sm:pt-20 pb-12 pb-safe">
      <div className="mx-auto max-w-5xl space-y-6">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            {t.hubTitle}
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-neutral-400">
            {nativePcAvailable ? t.hubSubtitlePc : t.hubSubtitle}
          </p>
        </div>

        {/* Single-folder tab switcher */}
        <div
          role="tablist"
          aria-label={t.hubTitle}
          className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 pb-3 dark:border-white/[0.1]"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = resolvedTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelectTab(tab.id)}
                className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-slate-900 text-white dark:bg-white dark:text-black'
                    : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:text-neutral-400 dark:hover:bg-white/[0.08] dark:hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{tab.label}</span>
                {tab.meta !== undefined && (
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      active ? 'opacity-75' : 'text-slate-400 dark:text-neutral-500'
                    }`}
                  >
                    {tab.meta}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {resolvedTab === 'general' && (
          <div className="space-y-4 max-w-3xl">
            {/* Language */}
            <div className="rounded-[24px] border border-slate-200/90 bg-white/95 p-6 flex flex-wrap items-center justify-between gap-4 backdrop-blur-xl dark:border-white/[0.12] dark:bg-[#101115]/90">
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  {langCopy.languageLabel}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-neutral-400">
                  {langCopy.languageDesc}
                </p>
              </div>
              <div
                role="group"
                aria-label={langCopy.languageLabel}
                className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-white/[0.12] dark:bg-black"
              >
                <button
                  type="button"
                  onClick={() => onChangeLanguage('en')}
                  className={`rounded-lg px-4 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    language === 'en'
                      ? 'bg-slate-900 text-white dark:bg-white dark:text-black'
                      : 'text-slate-600 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-white'
                  }`}
                >
                  English
                </button>
                <button
                  type="button"
                  onClick={() => onChangeLanguage('ru')}
                  className={`rounded-lg px-4 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    language === 'ru'
                      ? 'bg-slate-900 text-white dark:bg-white dark:text-black'
                      : 'text-slate-600 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-white'
                  }`}
                >
                  Русский
                </button>
              </div>
            </div>

            {/* Appearance */}
            <div className="rounded-[24px] border border-slate-200/90 bg-white/95 p-6 flex flex-wrap items-center justify-between gap-4 backdrop-blur-xl dark:border-white/[0.12] dark:bg-[#101115]/90">
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  {t.appearanceLabel}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-neutral-400">
                  {t.appearanceDesc}
                </p>
              </div>
              <div
                role="group"
                aria-label={t.appearanceLabel}
                className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-white/[0.12] dark:bg-black"
              >
                <button
                  type="button"
                  onClick={() => {
                    if (!darkMode) onToggleDarkMode();
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    darkMode
                      ? 'bg-slate-900 text-white dark:bg-white dark:text-black'
                      : 'text-slate-600 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-white'
                  }`}
                >
                  <Moon className="h-3.5 w-3.5" />
                  <span>{t.darkTheme}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (darkMode) onToggleDarkMode();
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    !darkMode
                      ? 'bg-slate-900 text-white dark:bg-white dark:text-black'
                      : 'text-slate-600 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-white'
                  }`}
                >
                  <Sun className="h-3.5 w-3.5" />
                  <span>{t.lightTheme}</span>
                </button>
              </div>
            </div>

            {/* About & License */}
            <div className="rounded-[24px] border border-slate-200/90 bg-white/95 p-6 flex flex-wrap items-center justify-between gap-4 backdrop-blur-xl dark:border-white/[0.12] dark:bg-[#101115]/90">
              <div>
                <div className="flex items-baseline gap-2.5">
                  <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    {t.aboutTitle}
                  </h2>
                  <span className="font-mono text-xs text-slate-500 dark:text-neutral-400">
                    {versionLabel}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-neutral-400">
                  {t.aboutDesc}{' '}
                  <a
                    href={LICENSE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline decoration-slate-400 underline-offset-2 hover:text-slate-900 dark:decoration-neutral-600 dark:hover:text-white"
                  >
                    {LICENSE_NAME} ({LICENSE_OWNER})
                  </a>
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenLicense}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-white/[0.14] dark:text-neutral-200 dark:hover:bg-white/[0.06]"
              >
                <Scale className="h-3.5 w-3.5" />
                <span>{t.viewLicense}</span>
              </button>
            </div>
          </div>
        )}

        {resolvedTab === 'providers' && (
          <ProvidersView
            embedded
            language={language}
            providers={providers}
            activeProviderId={activeProviderId}
            activeModel={activeModel}
            hasServerGeminiKey={hasServerGeminiKey}
            onUpdateProvider={onUpdateProvider}
            onInspectProvider={onInspectProvider}
            onAutoDetectKey={onAutoDetectKey}
            onAddCustomProvider={onAddCustomProvider}
            onDeleteProvider={onDeleteProvider}
            onSelectModel={onSelectModel}
          />
        )}

        {resolvedTab === 'pc' && nativePcAvailable && (
          <BridgeSettingsView
            embedded
            language={language}
            permissions={permissions}
            apps={apps}
            pcState={pcState}
            nativePcAvailable={nativePcAvailable}
            nativePcPlatform={nativePcPlatform}
            hideVoiceControls={isAndroidApp}
            onUpdatePermissions={onUpdatePermissions}
            onPingBridge={onPingBridge}
          />
        )}

        {resolvedTab === 'apps' && nativePcAvailable && (
          <ApprovedAppsView
            embedded
            language={language}
            apps={apps}
            onAddApp={onAddApp}
            onToggleApp={onToggleApp}
            onDeleteApp={onDeleteApp}
          />
        )}
      </div>
    </div>
  );
}
