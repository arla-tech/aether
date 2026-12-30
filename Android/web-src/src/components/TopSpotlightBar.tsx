import { ArrowUp, GripHorizontal, Maximize2, Mic, MicOff, RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { COPY, type AppLanguage } from '../lib/i18n';
import { MarkdownMessage } from './MarkdownMessage';

export interface OverlayTelemetryState {
  alwaysWaiting: boolean;
  listening: boolean;
  transcribing: boolean;
  sending: boolean;
  audioLevel: number;
  liveTranscript: string;
  lastUserPrompt: string;
  lastAiAnswer: string;
  actionSummary?: string;
  voiceError?: string | null;
  activeModel?: string;
  folded?: boolean;
  darkMode?: boolean;
  language?: AppLanguage;
  overlayExpanded?: boolean;
  unfoldNonce?: number;
  promptNonce?: number;
  pendingPrompt?: string;
}

interface TopSpotlightBarProps {
  state: OverlayTelemetryState;
  language?: AppLanguage;
  standaloneOverlay?: boolean;
  miniWindow?: boolean;
  hasActiveKey?: boolean;
  onUnfold: () => void;
  onToggleAlwaysWaiting: () => void;
  onSendPrompt?: (text: string) => void;
  onExpandedChange?: (expanded: boolean) => void;
}

const FOLDED_POS_STORAGE_KEY = 'aether_folded_bar_pos_v1';

function loadSavedPos(): { x: number; y: number } | null {
  try {
    const raw = localStorage.getItem(FOLDED_POS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { x?: unknown; y?: unknown };
    if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
      return { x: parsed.x, y: parsed.y };
    }
    return null;
  } catch {
    return null;
  }
}

export function TopSpotlightBar({
  state,
  language,
  standaloneOverlay = false,
  miniWindow = false,
  hasActiveKey = true,
  onUnfold,
  onToggleAlwaysWaiting,
  onSendPrompt,
  onExpandedChange,
}: TopSpotlightBarProps) {
  const activeLang: AppLanguage = language ?? (state.language === 'ru' ? 'ru' : 'en');
  const t = COPY[activeLang].overlay;
  const [draft, setDraft] = useState('');
  const [hovered, setHovered] = useState(false);
  const [inputFocused, setInputFocused] = useState(false);
  const [webPos, setWebPos] = useState<{ x: number; y: number } | null>(() =>
    !standaloneOverlay && !miniWindow ? loadSavedPos() : null
  );
  const [isDragging, setIsDragging] = useState(false);

  const leaveTimerRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);

  const isExpanded =
    hovered || inputFocused || Boolean(standaloneOverlay && state.overlayExpanded);

  useEffect(() => {
    onExpandedChange?.(hovered || inputFocused);
  }, [hovered, inputFocused, onExpandedChange]);

  useEffect(() => {
    return () => {
      if (leaveTimerRef.current !== null) {
        window.clearTimeout(leaveTimerRef.current);
      }
    };
  }, []);

  // Clamp saved web position into the viewport on mount/resize
  useEffect(() => {
    if (standaloneOverlay || miniWindow || !webPos) return;
    function clampToViewport() {
      const el = containerRef.current;
      const w = el ? el.offsetWidth : 340;
      const h = el ? el.offsetHeight : 64;
      const maxX = Math.max(8, window.innerWidth - w - 8);
      const maxY = Math.max(8, window.innerHeight - h - 8);
      setWebPos((prev) => {
        if (!prev) return prev;
        const nextX = Math.max(8, Math.min(maxX, prev.x));
        const nextY = Math.max(8, Math.min(maxY, prev.y));
        if (nextX === prev.x && nextY === prev.y) return prev;
        return { x: nextX, y: nextY };
      });
    }
    clampToViewport();
    window.addEventListener('resize', clampToViewport);
    return () => window.removeEventListener('resize', clampToViewport);
  }, [standaloneOverlay, miniWindow, isExpanded, webPos]);

  const activeSignal =
    state.listening || state.transcribing || state.sending || state.liveTranscript.trim().length > 0;

  const userSpokenLine = state.liveTranscript.trim()
    ? state.liveTranscript.trim()
    : state.lastUserPrompt.trim();

  const answerText = state.sending
    ? t.thinking
    : state.lastAiAnswer.trim()
      ? state.lastAiAnswer.trim()
      : t.hiHelp;

  const statusText = state.voiceError
    ? state.voiceError
    : state.transcribing
      ? t.transcribing
      : state.sending
        ? t.thinking
        : state.liveTranscript.trim()
          ? t.listeningDots
          : state.alwaysWaiting && state.listening
            ? t.listening
            : state.alwaysWaiting
              ? t.micStarting
              : t.ready;

  const glowScale = Math.min(1.04, 0.78 + state.audioLevel * 0.4);
  const glowOpacity =
    state.alwaysWaiting || activeSignal ? Math.min(1, 0.65 + state.audioLevel * 0.35) : 0.35;

  function handleMouseEnter() {
    if (leaveTimerRef.current !== null) {
      window.clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
    setHovered(true);
  }

  function handleMouseLeave() {
    if (dragStateRef.current) return;
    if (leaveTimerRef.current !== null) {
      window.clearTimeout(leaveTimerRef.current);
    }
    leaveTimerRef.current = window.setTimeout(() => {
      setHovered(false);
    }, 120);
  }

  function handlePointerDownDrag(e: React.PointerEvent) {
    if (standaloneOverlay || miniWindow) return;
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('button, input, textarea, a, form')) return;

    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    dragStateRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      originX: rect.left,
      originY: rect.top,
      moved: false,
    };
    setIsDragging(true);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function handlePointerMoveDrag(e: React.PointerEvent) {
    const drag = dragStateRef.current;
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.moved && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
    drag.moved = true;

    const el = containerRef.current;
    const w = el ? el.offsetWidth : 340;
    const h = el ? el.offsetHeight : 64;
    const nextX = Math.max(8, Math.min(Math.max(8, window.innerWidth - w - 8), drag.originX + dx));
    const nextY = Math.max(8, Math.min(Math.max(8, window.innerHeight - h - 8), drag.originY + dy));
    setWebPos({ x: nextX, y: nextY });
  }

  function handlePointerUpDrag(e: React.PointerEvent) {
    const drag = dragStateRef.current;
    if (!drag) return;
    dragStateRef.current = null;
    setIsDragging(false);
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture already released
    }
    if (drag.moved) {
      const el = containerRef.current;
      const w = el ? el.offsetWidth : 340;
      const h = el ? el.offsetHeight : 64;
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      const finalPos = {
        x: Math.max(8, Math.min(Math.max(8, window.innerWidth - w - 8), drag.originX + dx)),
        y: Math.max(8, Math.min(Math.max(8, window.innerHeight - h - 8), drag.originY + dy)),
      };
      setWebPos(finalPos);
      try {
        localStorage.setItem(FOLDED_POS_STORAGE_KEY, JSON.stringify(finalPos));
      } catch {
        // Ignore storage errors
      }
    }
  }

  function handleResetWebPos(e: React.MouseEvent) {
    if (standaloneOverlay || miniWindow) return;
    e.stopPropagation();
    setWebPos(null);
    try {
      localStorage.removeItem(FOLDED_POS_STORAGE_KEY);
    } catch {
      // Ignore
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || state.sending || !hasActiveKey || !onSendPrompt) return;
    setDraft('');
    onSendPrompt(trimmed);
  }

  const idlePromptDisplay = userSpokenLine
    ? state.liveTranscript.trim()
      ? `“${userSpokenLine}”`
      : userSpokenLine
    : t.askAnything;

  const wrapperClass = miniWindow
    ? 'flex h-full w-full flex-col overflow-hidden bg-transparent text-slate-900 dark:text-white select-none'
    : standaloneOverlay
      ? 'flex w-full justify-center px-2 pt-1.5 pb-2 bg-transparent select-none'
      : `fixed z-50 flex max-w-[calc(100vw-16px)] justify-center message-enter select-none ${
          webPos ? '' : 'top-3 left-1/2 -translate-x-1/2'
        }`;

  const wrapperStyle =
    !standaloneOverlay && !miniWindow && webPos
      ? { left: `${webPos.x}px`, top: `${webPos.y}px` }
      : undefined;

  const cardSurfaceClass = isExpanded
    ? 'border-slate-200/95 bg-white/95 shadow-2xl dark:border-white/[0.2] dark:bg-[#222429]/92 spotlight-dock'
    : 'border-slate-200/70 bg-white/58 shadow-lg dark:border-white/[0.15] dark:bg-[#222429]/58';

  const cardShapeClass = miniWindow
    ? 'flex h-full w-full flex-col overflow-hidden border backdrop-blur-2xl transition-all duration-200'
    : `relative overflow-hidden rounded-[20px] border backdrop-blur-2xl ${
        isDragging ? '' : 'transition-all duration-200 ease-out'
      } ${
        isExpanded
          ? 'w-[min(420px,calc(100vw-16px))]'
          : 'w-fit min-w-[230px] max-w-[min(340px,calc(100vw-24px))]'
      } ${activeSignal ? 'top-light-bar top-light-bar-active' : 'top-light-bar'}`;

  return (
    <div
      ref={containerRef}
      style={wrapperStyle}
      className={wrapperClass}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      <div className={`${cardShapeClass} ${cardSurfaceClass}`}>
        {/* Top Luminous Hairline */}
        <div
          aria-hidden="true"
          className={`pointer-events-none mx-auto h-[1.5px] w-2/3 shrink-0 rounded-full bg-gradient-to-r from-transparent via-slate-900/60 to-transparent dark:via-white transition-transform duration-100 ${
            state.alwaysWaiting && !state.liveTranscript ? 'top-light-beam' : ''
          }`}
          style={{
            opacity: isExpanded ? glowOpacity : glowOpacity * 0.7,
            transform: `scaleX(${glowScale})`,
          }}
        />

        {isExpanded ? (
          <div className={`relative px-3.5 pt-2 pb-2.5 ${miniWindow ? 'flex min-h-0 flex-1 flex-col' : ''}`}>
            {/* Hover-Revealed Control Buttons & Drag Handle Row */}
            <div
              onPointerDown={handlePointerDownDrag}
              onPointerMove={handlePointerMoveDrag}
              onPointerUp={handlePointerUpDrag}
              onPointerCancel={handlePointerUpDrag}
              onDoubleClick={handleResetWebPos}
              title={
                standaloneOverlay
                  ? t.dragMove
                  : miniWindow
                    ? undefined
                    : t.dragReset
              }
              className={`flex shrink-0 items-center justify-between gap-2 ${
                standaloneOverlay
                  ? 'app-drag cursor-move'
                  : miniWindow
                    ? ''
                    : 'cursor-grab active:cursor-grabbing'
              }`}
            >
              <div className="flex min-w-0 items-center gap-2">
                {!miniWindow && (
                  <GripHorizontal className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-neutral-500" />
                )}

                {state.sending || state.transcribing ? (
                  <RefreshCw className="h-3 w-3 shrink-0 animate-spin text-slate-800 dark:text-white" />
                ) : (
                  <div className="flex h-3 items-end gap-[1.5px] shrink-0" aria-hidden="true">
                    {[0.38, 0.85, 0.55, 1.0].map((scale, idx) => (
                      <span
                        key={idx}
                        className={`w-[1.5px] rounded-full transition-transform duration-75 ${
                          state.alwaysWaiting && state.listening
                            ? 'bg-slate-900 dark:bg-white'
                            : 'bg-slate-400 dark:bg-neutral-500'
                        }`}
                        style={{
                          height: '11px',
                          transform: `scaleY(${
                            state.alwaysWaiting && state.listening
                              ? Math.max(0.24, state.audioLevel * scale)
                              : 0.24
                          })`,
                        }}
                      />
                    ))}
                  </div>
                )}

                <span className="font-display text-[11.5px] font-semibold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0">
                  Aether
                </span>
                <span aria-hidden="true" className="text-[10px] text-slate-400 dark:text-neutral-500">
                  ·
                </span>
                <span
                  className={`truncate text-[10.5px] ${
                    state.voiceError
                      ? 'text-red-500 dark:text-red-400'
                      : 'text-slate-600 dark:text-neutral-300'
                  }`}
                >
                  {statusText}
                </span>
                {!miniWindow && state.actionSummary && (
                  <>
                    <span aria-hidden="true" className="hidden sm:inline text-[10px] text-slate-400 dark:text-neutral-600">
                      ·
                    </span>
                    <span className="hidden sm:inline truncate font-mono text-[10px] text-emerald-700 dark:text-emerald-400">
                      {state.actionSummary}
                    </span>
                  </>
                )}
              </div>

              <div className={`flex items-center gap-1.5 shrink-0 ${standaloneOverlay ? 'app-no-drag' : ''}`}>
                <button
                  type="button"
                  onClick={onToggleAlwaysWaiting}
                  title={state.alwaysWaiting ? t.pauseMic : t.resumeMic}
                  aria-label={state.alwaysWaiting ? t.pauseMic : t.resumeMic}
                  className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
                    state.alwaysWaiting
                      ? 'bg-slate-900 text-white hover:bg-slate-800 dark:bg-white dark:text-black dark:hover:bg-neutral-200'
                      : 'bg-slate-200/80 text-slate-700 hover:bg-slate-300/80 dark:bg-[#121316] dark:text-neutral-300 dark:hover:bg-[#1A1C20] dark:hover:text-white'
                  }`}
                >
                  {state.alwaysWaiting ? (
                    <Mic className="h-3.5 w-3.5" />
                  ) : (
                    <MicOff className="h-3.5 w-3.5" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={onUnfold}
                  title={miniWindow ? t.returnFullWindow : t.unfoldTitle}
                  aria-label={miniWindow ? t.returnFullWindow : t.unfoldTitle}
                  className="flex h-7 items-center gap-1 rounded-full border border-slate-300/70 bg-white/60 px-2.5 text-[11px] font-medium text-slate-800 transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0 dark:border-white/[0.16] dark:bg-white/[0.06] dark:text-neutral-100 dark:hover:bg-white/[0.12]"
                >
                  <Maximize2 className="h-2.5 w-2.5" />
                  <span>{t.unfold}</span>
                </button>
              </div>
            </div>

            {/* User Request & AI Answer */}
            <div
              className={`mt-2 border-t border-slate-300/45 pt-2 dark:border-white/[0.1] ${
                miniWindow ? 'flex min-h-0 flex-1 flex-col justify-between gap-2' : 'space-y-2'
              }`}
            >
              <div className={miniWindow ? 'min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1 select-text' : 'space-y-1 select-text'}>
                <div className="flex items-baseline gap-2 text-[11.5px]">
                  <span className="w-11 shrink-0 font-medium text-slate-500 dark:text-neutral-400">
                    {t.you}
                  </span>
                  <span
                    className={`min-w-0 flex-1 ${
                      userSpokenLine
                        ? state.liveTranscript.trim()
                          ? 'text-slate-900 dark:text-white'
                          : 'line-clamp-1 text-slate-700 dark:text-neutral-300'
                        : 'text-slate-400 dark:text-neutral-500'
                    }`}
                  >
                    {idlePromptDisplay}
                  </span>
                </div>

                <div className="flex items-start gap-2 text-[11.5px]">
                  <span className="w-11 shrink-0 font-medium text-slate-900 dark:text-white">
                    {t.aether}
                  </span>
                  <div className="max-h-16 min-w-0 flex-1 overflow-y-auto pr-1 leading-snug text-slate-800 dark:text-neutral-100">
                    {state.sending ? (
                      <span className="text-slate-500 dark:text-neutral-400">{t.thinking}</span>
                    ) : state.lastAiAnswer.trim() ? (
                      <MarkdownMessage content={state.lastAiAnswer} inlineOnly />
                    ) : (
                      <span className="text-slate-500 dark:text-neutral-400">
                        {t.hiHelp}
                      </span>
                    )}
                  </div>
                </div>

                {miniWindow && state.actionSummary && (
                  <div className="pl-[52px] font-mono text-[10px] text-emerald-700 dark:text-emerald-400">
                    {state.actionSummary}
                  </div>
                )}
              </div>

              {/* Hover-Revealed Dock-Style Prompt Input */}
              {onSendPrompt && (
                <form
                  onSubmit={handleSubmit}
                  className={`flex shrink-0 items-center gap-2 rounded-full border border-slate-300/75 bg-slate-100/85 pl-3.5 pr-1 py-1 dark:border-white/[0.15] dark:bg-[#121316]/85 ${
                    standaloneOverlay ? 'app-no-drag' : ''
                  }`}
                >
                  <input
                    ref={inputRef}
                    type="text"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onFocus={() => setInputFocused(true)}
                    onBlur={() => setInputFocused(false)}
                    disabled={!hasActiveKey}
                    placeholder={hasActiveKey ? t.placeholder : t.noKeyPlaceholder}
                    className="min-w-0 flex-1 bg-transparent py-0.5 text-[12px] text-slate-900 placeholder:text-slate-400 focus:outline-none disabled:opacity-60 dark:text-white dark:placeholder:text-neutral-400/90"
                  />
                  <button
                    type="submit"
                    disabled={!draft.trim() || state.sending || !hasActiveKey}
                    aria-label={t.sendMessage}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-900 text-white transition-all hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-35 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
                  >
                    <ArrowUp className="h-3.5 w-3.5 stroke-[2.25]" />
                  </button>
                </form>
              )}
            </div>
          </div>
        ) : (
          /* Minimalist Idle Dock Pill: Movable + Centered You/Aether Lines */
          <div
            onPointerDown={handlePointerDownDrag}
            onPointerMove={handlePointerMoveDrag}
            onPointerUp={handlePointerUpDrag}
            onPointerCancel={handlePointerUpDrag}
            onDoubleClick={handleResetWebPos}
            title={
              standaloneOverlay
                ? t.dragMove
                : miniWindow
                  ? undefined
                  : t.dragReset
            }
            className={`flex flex-col items-center justify-center text-center ${
              standaloneOverlay
                ? 'app-drag cursor-move'
                : miniWindow
                  ? ''
                  : 'cursor-grab active:cursor-grabbing'
            } ${miniWindow ? 'h-full w-full px-4 py-2' : 'px-4 py-2'}`}
          >
            <p className="w-full truncate text-[10.5px] leading-tight text-slate-700/90 dark:text-neutral-300/90">
              <span>{t.you}: </span>
              <span>{idlePromptDisplay}</span>
            </p>
            <p className="mt-0.5 w-full truncate text-[12px] font-medium leading-snug text-slate-950 dark:text-white">
              <span>{t.aether}: </span>
              {state.sending ? (
                <span>{t.thinking}</span>
              ) : state.lastAiAnswer.trim() ? (
                <MarkdownMessage content={answerText} inlineOnly />
              ) : (
                <span>{t.hiHelp}</span>
              )}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
