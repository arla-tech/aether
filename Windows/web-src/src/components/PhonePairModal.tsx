import { Check, Copy, RefreshCw, Smartphone, Wifi, X } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { COPY, type AppLanguage } from '../lib/i18n';

interface PairInfo {
  ok: boolean;
  pcName: string;
  version: string;
  port: number;
  host: string;
  lanIps: string[];
  token: string;
  appsCount: number;
  bridgeListening: boolean;
  qrPayload: string;
}

interface PhonePairModalProps {
  open: boolean;
  onClose: () => void;
  approvedAppsCount: number;
  language: AppLanguage;
}

export function PhonePairModal({ open, onClose, approvedAppsCount, language }: PhonePairModalProps) {
  const t = COPY[language].pairPhone;
  const [info, setInfo] = useState<PairInfo | null>(null);
  const [selectedIp, setSelectedIp] = useState<string>('');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function fetchPairInfo() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/pair/info', { cache: 'no-store' });
      const data = (await res.json()) as PairInfo & { error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || t.loadError);
      }
      setInfo(data);
      const defaultIp = data.lanIps?.[0] || '';
      setSelectedIp((prev) => (prev && data.lanIps?.includes(prev) ? prev : defaultIp));
    } catch (err) {
      setError(err instanceof Error ? err.message : t.reachError);
    } finally {
      setLoading(false);
    }
  }

  async function handleRotateToken() {
    setRotating(true);
    setError(null);
    try {
      const res = await fetch('/api/pair/rotate', { method: 'POST' });
      const data = (await res.json()) as PairInfo & { error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || t.rotateError);
      }
      setInfo(data);
      const defaultIp = data.lanIps?.[0] || '';
      setSelectedIp((prev) => (prev && data.lanIps?.includes(prev) ? prev : defaultIp));
    } catch (err) {
      setError(err instanceof Error ? err.message : t.rotateFailed);
    } finally {
      setRotating(false);
    }
  }

  useEffect(() => {
    if (!open) return;
    void fetchPairInfo();
  }, [open]);

  const effectiveHost =
    info && selectedIp ? `http://${selectedIp}:${info.port}` : info?.host || '';

  const effectivePayload = info
    ? JSON.stringify({
        type: 'aether_pair',
        host: effectiveHost,
        token: info.token,
        pcName: info.pcName,
        version: info.version,
      })
    : '';

  useEffect(() => {
    if (!open || !effectivePayload) {
      setQrDataUrl('');
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(effectivePayload, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 260,
      color: {
        dark: '#000000',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [open, effectivePayload]);

  async function handleCopy() {
    if (!effectivePayload) return;
    try {
      await navigator.clipboard.writeText(effectivePayload);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-xs"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-[420px] overflow-hidden rounded-[24px] border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl dark:border-white/[0.14] dark:bg-[#0D0E12] dark:text-white">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-1/2 h-[2px] w-2/3 -translate-x-1/2 bg-gradient-to-r from-transparent via-slate-400/50 to-transparent dark:via-white/75"
        />

        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-slate-100 dark:border-white/[0.12] dark:bg-white/[0.06]">
              <Smartphone className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold tracking-tight">
                {t.title}
              </h2>
              <p className="text-xs text-slate-500 dark:text-neutral-400">
                {t.subtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.close}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-neutral-400 dark:hover:bg-white/[0.1] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 flex flex-col items-center">
          {loading ? (
            <div className="flex h-[240px] w-[240px] items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 dark:border-white/[0.1] dark:bg-white/[0.03]">
              <RefreshCw className="h-6 w-6 animate-spin text-slate-400 dark:text-neutral-400" />
            </div>
          ) : error ? (
            <div className="w-full rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-center text-xs text-red-600 dark:text-red-300">
              {error}
            </div>
          ) : qrDataUrl ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-white/[0.18]">
              <img
                src={qrDataUrl}
                alt={t.qrAlt}
                className="h-[224px] w-[224px] rounded-lg"
              />
            </div>
          ) : null}

          {info && (
            <div className="mt-4 w-full space-y-2.5 text-xs">
              <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-white/[0.08] dark:bg-black/40">
                <span className="flex items-center gap-1.5 text-slate-500 dark:text-neutral-400">
                  <Wifi className="h-3.5 w-3.5" />
                  <span>{info.pcName}</span>
                </span>
                <span className="font-mono text-[11px] text-slate-700 dark:text-neutral-200">
                  {effectiveHost}
                </span>
              </div>

              {info.lanIps && info.lanIps.length > 1 && (
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="aether-lan-ip"
                    className="text-[11px] text-slate-500 dark:text-neutral-400"
                  >
                    {t.networkAdapter}
                  </label>
                  <select
                    id="aether-lan-ip"
                    value={selectedIp}
                    onChange={(e) => setSelectedIp(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] text-slate-800 focus:outline-none dark:border-white/[0.14] dark:bg-[#14161B] dark:text-neutral-100"
                  >
                    {info.lanIps.map((ip) => (
                      <option key={ip} value={ip}>
                        {ip}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-neutral-400">
                <span>{t.appsShared}</span>
                <span className="font-mono tabular-nums text-slate-800 dark:text-neutral-200">
                  {approvedAppsCount}
                </span>
              </div>

              {!info.bridgeListening && (
                <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-700 dark:text-amber-300">
                  {t.bridgeWarnPrefix}{' '}
                  <code className="font-mono">{info.port}</code>.
                </p>
              )}

              <p className="text-[11px] leading-relaxed text-slate-500 dark:text-neutral-500">
                {t.hintPrefix} {info.port}.
              </p>
            </div>
          )}
        </div>

        <div className="mt-5 flex items-center gap-2">
          <button
            type="button"
            disabled={!effectivePayload}
            onClick={() => void handleCopy()}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-40 dark:border-white/[0.12] dark:bg-white/[0.04] dark:text-neutral-100 dark:hover:bg-white/[0.08]"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? t.copied : t.copyCode}</span>
          </button>
          <button
            type="button"
            disabled={rotating || loading}
            onClick={() => void handleRotateToken()}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-40 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${rotating ? 'animate-spin' : ''}`} />
            <span>{t.newQr}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
