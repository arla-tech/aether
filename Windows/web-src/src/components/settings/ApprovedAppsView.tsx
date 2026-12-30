import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { COPY, type AppLanguage } from '../../lib/i18n';
import type { ApprovedApp } from '../../types';

interface ApprovedAppsViewProps {
  apps: ApprovedApp[];
  onAddApp: (app: Omit<ApprovedApp, 'id'>) => void;
  onToggleApp: (id: string) => void;
  onDeleteApp: (id: string) => void;
  embedded?: boolean;
  language: AppLanguage;
}

const PRESET_APPS: Array<Omit<ApprovedApp, 'id' | 'enabled'>> = [
  { name: 'Slack', target: 'Slack', aliases: ['slack'] },
  { name: 'VLC Media Player', target: 'vlc', aliases: ['vlc', 'video'] },
  { name: 'Obsidian', target: 'Obsidian', aliases: ['obsidian'] },
  { name: 'Steam', target: 'steam', aliases: ['steam'] },
  { name: 'Terminal', target: 'Terminal', aliases: ['terminal', 'shell'] },
];

export function ApprovedAppsView({
  apps,
  onAddApp,
  onToggleApp,
  onDeleteApp,
  embedded = false,
  language,
}: ApprovedAppsViewProps) {
  const t = COPY[language].apps;
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [aliases, setAliases] = useState('');

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanTarget = target.trim() || cleanName;
    if (!cleanName) return;

    const aliasList = aliases
      .split(',')
      .map((a) => a.trim())
      .filter(Boolean);

    onAddApp({
      name: cleanName,
      target: cleanTarget,
      aliases: aliasList,
      enabled: true,
    });

    setName('');
    setTarget('');
    setAliases('');
  }

  const content = (
    <div className={embedded ? 'space-y-6' : 'mx-auto max-w-4xl space-y-8'}>
      <div>
        <h2 className="font-display text-lg font-semibold tracking-tight text-slate-900 dark:text-white">
          {t.title}
        </h2>
        <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-neutral-400">
          {t.subtitlePrefix} <code className="font-mono text-xs text-slate-800 dark:text-neutral-200">{'{{OPEN_APP (App Name)}}'}</code> {t.subtitleSuffix}
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="spotlight-dock relative overflow-hidden rounded-[24px] border border-slate-200/90 bg-white/95 p-6 backdrop-blur-xl dark:border-white/[0.12] dark:bg-[#101115]/90"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-1/2 h-[1px] w-2/3 -translate-x-1/2 bg-gradient-to-r from-transparent via-slate-300/80 to-transparent dark:via-white/45"
        />
        <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
          {t.addTitle}
        </h3>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-neutral-300">
              {t.displayName}
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t.displayNamePlaceholder}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none dark:border-white/[0.12] dark:bg-black/70 dark:text-white dark:placeholder:text-neutral-500 dark:focus:border-white/40"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-neutral-300">
              {t.targetExec}
            </label>
            <input
              type="text"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              placeholder={t.targetPlaceholder}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-slate-500 focus:outline-none dark:border-white/[0.12] dark:bg-black/70 dark:text-white dark:placeholder:text-neutral-500 dark:focus:border-white/40"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-neutral-300">
              {t.aliases}
            </label>
            <input
              type="text"
              value={aliases}
              onChange={(e) => setAliases(e.target.value)}
              placeholder={t.aliasesPlaceholder}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none dark:border-white/[0.12] dark:bg-black/70 dark:text-white dark:placeholder:text-neutral-500 dark:focus:border-white/40"
            />
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-500 dark:text-neutral-400">{t.quickAdd}</span>
            {PRESET_APPS.filter(
              (preset) => !apps.some((a) => a.name.toLowerCase() === preset.name.toLowerCase())
            ).map((preset) => (
              <button
                key={preset.name}
                type="button"
                onClick={() => onAddApp({ ...preset, enabled: true })}
                className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0 dark:border-white/[0.12] dark:text-neutral-300 dark:hover:bg-white/[0.08] dark:hover:text-white"
              >
                + {preset.name}
              </button>
            ))}
          </div>
          <button
            type="submit"
            className="flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
          >
            <Plus className="h-4 w-4" />
            <span>{t.addBtn}</span>
          </button>
        </div>
      </form>

      <div className="overflow-x-auto rounded-[24px] border border-slate-200/90 bg-white/95 backdrop-blur-xl dark:border-white/[0.12] dark:bg-[#101115]/90">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500 dark:border-white/[0.08] dark:bg-black/40 dark:text-neutral-400">
              <th className="px-5 py-3.5">{t.colApp}</th>
              <th className="px-5 py-3.5">{t.colTarget}</th>
              <th className="px-5 py-3.5">{t.colAliases}</th>
              <th className="px-5 py-3.5">{t.colStatus}</th>
              <th className="px-5 py-3.5 text-right">{t.colActions}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-white/[0.06]">
            {apps.map((app) => (
              <tr key={app.id} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-white/[0.03]">
                <td className="px-5 py-3.5 font-medium text-slate-900 dark:text-white">
                  {app.name}
                </td>
                <td className="px-5 py-3.5 font-mono text-xs text-slate-600 dark:text-neutral-300">
                  {app.target}
                </td>
                <td className="px-5 py-3.5 text-xs text-slate-500 dark:text-neutral-400">
                  {app.aliases.length > 0 ? app.aliases.join(' · ') : '—'}
                </td>
                <td className="px-5 py-3.5">
                  <button
                    type="button"
                    onClick={() => onToggleApp(app.id)}
                    className={`text-xs font-medium transition-colors ${
                      app.enabled
                        ? 'text-slate-900 underline decoration-slate-400/50 underline-offset-4 dark:text-white dark:decoration-white/40'
                        : 'text-slate-400 dark:text-neutral-500'
                    }`}
                  >
                    {app.enabled ? t.enabled : t.disabled}
                  </button>
                </td>
                <td className="px-5 py-3.5 text-right">
                  <button
                    type="button"
                    onClick={() => onDeleteApp(app.id)}
                    aria-label={`Remove ${app.name}`}
                    className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-red-500 dark:text-neutral-500 dark:hover:bg-white/[0.08] dark:hover:text-red-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </td>
              </tr>
            ))}
            {apps.length === 0 && (
              <tr>
                <td
                  colSpan={5}
                  className="px-5 py-10 text-center text-sm text-slate-500 dark:text-neutral-400"
                >
                  {t.empty}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );

  if (embedded) return content;

  return <div className="spotlight-canvas h-full overflow-y-auto px-6 pt-20 pb-12">{content}</div>;
}
