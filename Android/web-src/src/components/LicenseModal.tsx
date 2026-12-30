import { Check, Copy, ExternalLink, Scale, X } from 'lucide-react';
import { useState } from 'react';
import { COPY, type AppLanguage } from '../lib/i18n';
import {
  LICENSE_NAME,
  LICENSE_OWNER,
  LICENSE_SUMMARY,
  LICENSE_TEXT,
  LICENSE_URL,
} from '../lib/license';

interface LicenseModalProps {
  open: boolean;
  onClose: () => void;
  language: AppLanguage;
}

export function LicenseModal({ open, onClose, language }: LicenseModalProps) {
  const t = COPY[language].license;
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(LICENSE_TEXT);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be unavailable
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-black/70 backdrop-blur-xs"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="aether-license-title"
        className="relative z-10 flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-[24px] border border-slate-200 bg-white shadow-2xl dark:border-white/[0.14] dark:bg-[#0E0F12]"
      >
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-6 py-4 dark:border-white/[0.08]">
          <div className="flex items-center gap-2.5 min-w-0">
            <Scale className="h-4.5 w-4.5 shrink-0 text-slate-700 dark:text-neutral-200" />
            <div className="min-w-0">
              <h2
                id="aether-license-title"
                className="font-display text-sm font-semibold tracking-tight text-slate-900 dark:text-white"
              >
                {LICENSE_NAME}
              </h2>
              <p className="truncate text-xs text-slate-500 dark:text-neutral-400">
                {t.copyrightPrefix} {LICENSE_OWNER}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.close}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-neutral-400 dark:hover:bg-white/[0.08] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5 space-y-4">
          <p className="text-sm leading-relaxed text-slate-700 dark:text-neutral-300">
            {LICENSE_SUMMARY}
          </p>

          <pre className="overflow-x-auto whitespace-pre-wrap rounded-2xl border border-slate-200 bg-slate-50 p-4 font-mono text-[11.5px] leading-relaxed text-slate-800 dark:border-white/[0.1] dark:bg-black/60 dark:text-neutral-200">
            {LICENSE_TEXT}
          </pre>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-6 py-4 dark:border-white/[0.08]">
          <a
            href={LICENSE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 hover:underline dark:text-neutral-300 dark:hover:text-white"
          >
            <span>arla-tech.github.io/arla-tech/#/license</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-white/[0.12] dark:text-neutral-200 dark:hover:bg-white/[0.08]"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? t.copied : t.copyText}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
            >
              {t.done}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
