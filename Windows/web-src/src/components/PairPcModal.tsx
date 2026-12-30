import { Camera, CheckCircle2, ClipboardPaste, Monitor, RefreshCw, X } from 'lucide-react';
import jsQR from 'jsqr';
import { useEffect, useRef, useState } from 'react';
import { pingPairedPc, type MediaTelemetry } from '../lib/bridgeClient';
import { COPY, type AppLanguage } from '../lib/i18n';
import type { PairedPcState } from '../types';

interface PairPcModalProps {
  open: boolean;
  onClose: () => void;
  onPaired: (paired: PairedPcState, media?: MediaTelemetry) => void;
  language: AppLanguage;
}

interface ParsedQrPayload {
  host: string;
  token: string;
  pcName?: string;
  version?: string;
}

function parsePairingString(raw: string): ParsedQrPayload | null {
  try {
    const parsed = JSON.parse(raw.trim()) as Partial<ParsedQrPayload> & { type?: string };
    if (typeof parsed.host !== 'string' || typeof parsed.token !== 'string') {
      return null;
    }
    if (!parsed.host.trim() || !parsed.token.trim()) {
      return null;
    }
    return {
      host: parsed.host.trim(),
      token: parsed.token.trim(),
      pcName: typeof parsed.pcName === 'string' ? parsed.pcName : undefined,
      version: typeof parsed.version === 'string' ? parsed.version : undefined,
    };
  } catch {
    return null;
  }
}

export function PairPcModal({ open, onClose, onPaired, language }: PairPcModalProps) {
  const t = COPY[language].pairPc;
  const [mode, setMode] = useState<'scan' | 'paste'>('scan');
  const [pasteValue, setPasteValue] = useState('');
  const [status, setStatus] = useState<'idle' | 'scanning' | 'connecting' | 'error'>('idle');
  const [message, setMessage] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const connectingRef = useRef(false);

  function stopCamera() {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const stream = streamRef.current;
    streamRef.current = null;
    if (stream) {
      stream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // Ignore track stop errors
        }
      });
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }

  async function completePairing(payload: ParsedQrPayload) {
    if (connectingRef.current) return;
    connectingRef.current = true;
    stopCamera();
    setStatus('connecting');
    setMessage(`${t.connecting} ${payload.pcName || payload.host}...`);

    const res = await pingPairedPc(payload.host, payload.token);
    if (!res.connected) {
      connectingRef.current = false;
      setStatus('error');
      setMessage(res.error || t.reachError);
      return;
    }

    const pairedState: PairedPcState = {
      connected: true,
      host: payload.host,
      token: payload.token,
      pcName: res.pcName || payload.pcName || 'Windows PC',
      version: res.version || payload.version,
      platform: res.platform,
      apps: res.apps || [],
      lastSyncedAt: new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }),
    };

    connectingRef.current = false;
    onPaired(pairedState, res.media);
    onClose();
  }

  useEffect(() => {
    if (!open || mode !== 'scan') {
      stopCamera();
      return;
    }

    let cancelled = false;

    async function startScanner() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus('error');
        setMessage(t.cameraUnavailable);
        return;
      }

      setStatus('scanning');
      setMessage(t.pointCamera);

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 720 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();

        const tick = () => {
          if (cancelled || connectingRef.current) return;
          const v = videoRef.current;
          const c = canvasRef.current;
          if (v && c && v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
            c.width = v.videoWidth;
            c.height = v.videoHeight;
            const ctx = c.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(v, 0, 0, c.width, c.height);
              const imgData = ctx.getImageData(0, 0, c.width, c.height);
              const code = jsQR(imgData.data, imgData.width, imgData.height, {
                inversionAttempts: 'attemptBoth',
              });
              if (code && code.data) {
                const parsed = parsePairingString(code.data);
                if (parsed) {
                  void completePairing(parsed);
                  return;
                }
                setMessage(t.invalidQr);
              }
            }
          }
          rafRef.current = window.requestAnimationFrame(tick);
        };

        rafRef.current = window.requestAnimationFrame(tick);
      } catch (err) {
        if (cancelled) return;
        setStatus('error');
        setMessage(
          err instanceof Error && err.name === 'NotAllowedError'
            ? t.cameraDenied
            : t.cameraError
        );
      }
    }

    void startScanner();

    return () => {
      cancelled = true;
      stopCamera();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode]);

  useEffect(() => {
    if (!open) {
      connectingRef.current = false;
      setStatus('idle');
      setMessage('');
      setPasteValue('');
      setMode('scan');
      stopCamera();
    }
  }, [open]);

  function handlePasteSubmit() {
    const parsed = parsePairingString(pasteValue);
    if (!parsed) {
      setStatus('error');
      setMessage(t.invalidCode);
      return;
    }
    void completePairing(parsed);
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-black/80 backdrop-blur-xs"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-[400px] overflow-hidden rounded-[24px] border border-slate-200 bg-white p-5 text-slate-900 shadow-2xl dark:border-white/[0.14] dark:bg-[#0D0E12] dark:text-white">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-1/2 h-[2px] w-2/3 -translate-x-1/2 bg-gradient-to-r from-transparent via-slate-400/50 to-transparent dark:via-white/75"
        />

        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-slate-100 dark:border-white/[0.12] dark:bg-white/[0.06]">
              <Monitor className="h-4 w-4" />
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
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-neutral-400 dark:hover:bg-white/[0.1] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-white/[0.08] dark:bg-black/50">
          <button
            type="button"
            onClick={() => {
              setStatus('idle');
              setMessage('');
              setMode('scan');
            }}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition-colors ${
              mode === 'scan'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-white/[0.12] dark:text-white'
                : 'text-slate-500 hover:text-slate-800 dark:text-neutral-400 dark:hover:text-white'
            }`}
          >
            <Camera className="h-3.5 w-3.5" />
            <span>{t.scanQr}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setStatus('idle');
              setMessage('');
              setMode('paste');
            }}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition-colors ${
              mode === 'paste'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-white/[0.12] dark:text-white'
                : 'text-slate-500 hover:text-slate-800 dark:text-neutral-400 dark:hover:text-white'
            }`}
          >
            <ClipboardPaste className="h-3.5 w-3.5" />
            <span>{t.pasteCode}</span>
          </button>
        </div>

        <div className="mt-4">
          {mode === 'scan' ? (
            <div className="relative aspect-square w-full overflow-hidden rounded-2xl border border-slate-200 bg-black dark:border-white/[0.12]">
              <video
                ref={videoRef}
                playsInline
                muted
                className="h-full w-full object-cover"
              />
              <canvas ref={canvasRef} className="hidden" />

              {status === 'scanning' && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="relative h-52 w-52 rounded-2xl border border-white/40 shadow-[0_0_0_999px_rgba(0,0,0,0.45)]">
                    <span className="absolute -top-0.5 -left-0.5 h-6 w-6 rounded-tl-xl border-t-2 border-l-2 border-white" />
                    <span className="absolute -top-0.5 -right-0.5 h-6 w-6 rounded-tr-xl border-t-2 border-r-2 border-white" />
                    <span className="absolute -bottom-0.5 -left-0.5 h-6 w-6 rounded-bl-xl border-b-2 border-l-2 border-white" />
                    <span className="absolute -bottom-0.5 -right-0.5 h-6 w-6 rounded-br-xl border-b-2 border-r-2 border-white" />
                  </div>
                </div>
              )}

              {status === 'connecting' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/75 text-white">
                  <RefreshCw className="h-6 w-6 animate-spin" />
                  <span className="text-xs font-medium">{message}</span>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <textarea
                value={pasteValue}
                onChange={(e) => setPasteValue(e.target.value)}
                rows={4}
                placeholder='{"type":"aether_pair","host":"http://192.168.1.x:47821","token":"..."}'
                className="w-full resize-none rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] text-slate-900 focus:border-slate-400 focus:outline-none dark:border-white/[0.12] dark:bg-black/60 dark:text-white dark:focus:border-white/40"
              />
              <button
                type="button"
                disabled={!pasteValue.trim() || status === 'connecting'}
                onClick={handlePasteSubmit}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-40 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
              >
                {status === 'connecting' ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                <span>{t.connectBtn}</span>
              </button>
            </div>
          )}

          {message && status !== 'connecting' && (
            <p
              className={`mt-3 text-center text-xs leading-relaxed ${
                status === 'error'
                  ? 'text-red-500 dark:text-red-400'
                  : 'text-slate-500 dark:text-neutral-400'
              }`}
            >
              {message}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
