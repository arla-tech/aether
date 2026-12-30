import { useCallback, useEffect, useRef, useState } from 'react';
import { transcribeAudioClip } from '../lib/aiClient';
import type { ProviderProfile } from '../types';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface VoiceToTextOptions {
  activeProvider: ProviderProfile;
  providers: ProviderProfile[];
  hasServerGeminiKey: boolean;
  alwaysWaiting?: boolean;
  wakeWordOnly?: boolean;
  enabled?: boolean;
  onTranscriptReady: (text: string, autoSubmit: boolean) => void;
}

const WAKE_WORD_REGEX = /\b(?:hey\s+|ok\s+|okay\s+)?(?:aether|ether|эфир)\b[,:\s-]*/i;

function extractWakePhrase(raw: string, wakeWordOnly: boolean): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!wakeWordOnly) return trimmed;
  if (!WAKE_WORD_REGEX.test(trimmed)) return null;
  const cleaned = trimmed.replace(WAKE_WORD_REGEX, '').trim();
  return cleaned.length > 0 ? cleaned : null;
}

export function useVoiceToText({
  activeProvider,
  providers,
  hasServerGeminiKey,
  alwaysWaiting = false,
  wakeWordOnly = false,
  enabled = true,
  onTranscriptReady,
}: VoiceToTextOptions) {
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [autoSendVoice, setAutoSendVoice] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const finalBufferRef = useRef<string>('');
  const lastInterimRef = useRef<string>('');
  const consumedIndexRef = useRef<number>(0);
  const latestResultLenRef = useRef<number>(0);
  const silenceCommitTimerRef = useRef<number | null>(null);
  const restartTimerRef = useRef<number | null>(null);
  const vadActiveSpeechRef = useRef<boolean>(false);
  const vadLastLoudAtRef = useRef<number>(0);
  const permissionDeniedRef = useRef<boolean>(false);
  const unmountedRef = useRef<boolean>(false);

  const autoSendRef = useRef(autoSendVoice);
  const alwaysWaitingRef = useRef(alwaysWaiting);
  const wakeWordOnlyRef = useRef(wakeWordOnly);
  const onTranscriptReadyRef = useRef(onTranscriptReady);

  useEffect(() => {
    autoSendRef.current = autoSendVoice;
  }, [autoSendVoice]);

  useEffect(() => {
    alwaysWaitingRef.current = alwaysWaiting;
  }, [alwaysWaiting]);

  useEffect(() => {
    wakeWordOnlyRef.current = wakeWordOnly;
  }, [wakeWordOnly]);

  useEffect(() => {
    onTranscriptReadyRef.current = onTranscriptReady;
  }, [onTranscriptReady]);

  const clearTimers = useCallback(() => {
    if (silenceCommitTimerRef.current !== null) {
      window.clearTimeout(silenceCommitTimerRef.current);
      silenceCommitTimerRef.current = null;
    }
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
  }, []);

  const stopMeter = useCallback((keepStream = false) => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (!keepStream && streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  const pickTranscriptionProvider = useCallback((): ProviderProfile | undefined => {
    if (
      activeProvider.providerType === 'gemini' ||
      activeProvider.providerType === 'openai' ||
      activeProvider.providerType === 'groq'
    ) {
      if (
        activeProvider.apiKey.trim() ||
        (activeProvider.providerType === 'gemini' &&
          (activeProvider.useWorkspaceKey || hasServerGeminiKey))
      ) {
        return activeProvider;
      }
    }

    return (
      providers.find(
        (p) =>
          p.providerType === 'gemini' &&
          (p.apiKey.trim() || (p.useWorkspaceKey && hasServerGeminiKey))
      ) ||
      providers.find(
        (p) =>
          (p.providerType === 'openai' || p.providerType === 'groq') && p.apiKey.trim().length > 0
      ) ||
      (hasServerGeminiKey ? providers.find((p) => p.providerType === 'gemini') : undefined)
    );
  }, [activeProvider, hasServerGeminiKey, providers]);

  const transcribeBlob = useCallback(
    async (blob: Blob, mimeType: string, autoSubmit: boolean) => {
      if (blob.size < 450) return;

      const targetProvider = pickTranscriptionProvider();
      if (!targetProvider && !hasServerGeminiKey) {
        setVoiceError(
          'Browser live speech engine is unavailable. Add a Gemini, OpenAI, or Groq key for voice recognition.'
        );
        return;
      }

      setTranscribing(true);
      try {
        const buffer = await blob.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        let binary = '';
        const chunkSize = 0x8000;
        for (let i = 0; i < bytes.length; i += chunkSize) {
          binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
        }
        const audioBase64 = btoa(binary);

        const text = await transcribeAudioClip({
          audioBase64,
          mimeType,
          providerType: targetProvider?.providerType || 'gemini',
          apiKey: targetProvider?.apiKey || '',
          useWorkspaceKey: targetProvider?.useWorkspaceKey ?? hasServerGeminiKey,
        });

        const parsed = extractWakePhrase(text, alwaysWaitingRef.current && wakeWordOnlyRef.current);
        if (parsed) {
          onTranscriptReadyRef.current(parsed, autoSubmit);
        }
      } catch (err) {
        setVoiceError(err instanceof Error ? err.message : 'Voice transcription failed.');
      } finally {
        setTranscribing(false);
      }
    },
    [hasServerGeminiKey, pickTranscriptionProvider]
  );

  const ensureMicStreamAndMeter = useCallback(
    async (onLevel?: (level: number) => void): Promise<MediaStream | null> => {
      try {
        let stream = streamRef.current;
        if (!stream || stream.getAudioTracks().every((t) => t.readyState === 'ended')) {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          streamRef.current = stream;
        }

        if (!audioCtxRef.current) {
          const Ctx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          if (Ctx) {
            const ctx = new Ctx();
            audioCtxRef.current = ctx;
            const src = ctx.createMediaStreamSource(stream);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 256;
            src.connect(analyser);
            const data = new Uint8Array(analyser.frequencyBinCount);

            const tick = () => {
              if (unmountedRef.current || !audioCtxRef.current) return;
              analyser.getByteFrequencyData(data);
              let sum = 0;
              for (let i = 0; i < data.length; i++) {
                sum += data[i];
              }
              const avg = sum / data.length;
              const lvl = Math.min(1, avg / 75);
              setAudioLevel(lvl);
              onLevel?.(lvl);
              rafRef.current = requestAnimationFrame(tick);
            };
            tick();
          }
        }
        return stream;
      } catch (err) {
        permissionDeniedRef.current = true;
        setVoiceError(
          err instanceof Error ? err.message : 'Microphone permission denied or unavailable.'
        );
        return null;
      }
    },
    []
  );

  const startVadLoopFallback = useCallback(async () => {
    setVoiceError(null);
    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : 'audio/mp4';

    const startSegmentRecorder = (stream: MediaStream) => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') return;
      const recorder = new MediaRecorder(stream, { mimeType });
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        vadActiveSpeechRef.current = false;
        const blob = new Blob(chunksRef.current, { type: mimeType });
        chunksRef.current = [];
        setInterimText('');
        await transcribeBlob(blob, mimeType, true);
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
    };

    const stream = await ensureMicStreamAndMeter((lvl) => {
      if (!alwaysWaitingRef.current) return;
      const now = Date.now();
      if (lvl > 0.16) {
        vadLastLoudAtRef.current = now;
        if (!vadActiveSpeechRef.current && streamRef.current) {
          vadActiveSpeechRef.current = true;
          setInterimText('Listening to request...');
          startSegmentRecorder(streamRef.current);
        }
      } else if (vadActiveSpeechRef.current && now - vadLastLoudAtRef.current > 1250) {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
          mediaRecorderRef.current.stop();
        }
      }
    });

    if (stream) {
      setListening(true);
    }
  }, [ensureMicStreamAndMeter, transcribeBlob]);

  const startManualRecordingFallback = useCallback(async () => {
    setVoiceError(null);
    const stream = await ensureMicStreamAndMeter();
    if (!stream) {
      stopMeter();
      setListening(false);
      return;
    }

    try {
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : 'audio/mp4';

      const recorder = new MediaRecorder(stream, { mimeType });
      chunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stopMeter();
        setListening(false);
        const blob = new Blob(chunksRef.current, { type: mimeType });
        chunksRef.current = [];
        await transcribeBlob(blob, mimeType, autoSendRef.current);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setListening(true);
    } catch (err) {
      stopMeter();
      setVoiceError(err instanceof Error ? err.message : 'Unable to record microphone.');
      setListening(false);
    }
  }, [ensureMicStreamAndMeter, stopMeter, transcribeBlob]);

  const stopListening = useCallback(() => {
    const manualTranscript = !alwaysWaitingRef.current
      ? `${finalBufferRef.current} ${lastInterimRef.current}`.trim()
      : '';

    clearTimers();
    finalBufferRef.current = '';
    lastInterimRef.current = '';
    consumedIndexRef.current = 0;
    vadActiveSpeechRef.current = false;
    setInterimText('');

    if (recognitionRef.current) {
      recognitionRef.current.onend = null;
      recognitionRef.current.onerror = null;
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors
      }
      recognitionRef.current = null;
      if (manualTranscript) {
        onTranscriptReadyRef.current(manualTranscript, autoSendRef.current);
      }
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // Ignore
      }
      mediaRecorderRef.current = null;
    }
    stopMeter();
    setListening(false);
  }, [clearTimers, stopMeter]);

  const startSpeechEngine = useCallback(
    async (continuousAmbient: boolean) => {
      if (unmountedRef.current) return;
      setVoiceError(null);
      setInterimText('');
      finalBufferRef.current = '';
      lastInterimRef.current = '';
      consumedIndexRef.current = 0;
      latestResultLenRef.current = 0;

      const win = window as unknown as {
        SpeechRecognition?: new () => SpeechRecognitionLike;
        webkitSpeechRecognition?: new () => SpeechRecognitionLike;
      };
      const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

      if (!SpeechRec) {
        if (continuousAmbient) {
          await startVadLoopFallback();
        } else {
          await startManualRecordingFallback();
        }
        return;
      }

      try {
        // Keep mic meter active (optional if stream permission granted)
        void ensureMicStreamAndMeter();

        const rec = new SpeechRec();
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = navigator.language || 'en-US';

        const commitAmbientUtterance = () => {
          const combined = `${finalBufferRef.current} ${lastInterimRef.current}`.trim();
          consumedIndexRef.current = latestResultLenRef.current;
          finalBufferRef.current = '';
          lastInterimRef.current = '';
          setInterimText('');

          const parsed = extractWakePhrase(combined, wakeWordOnlyRef.current);
          if (parsed) {
            onTranscriptReadyRef.current(parsed, true);
          }
        };

        rec.onresult = (event) => {
          latestResultLenRef.current = event.results.length;
          let interim = '';
          let finals = '';

          const startIdx = Math.max(event.resultIndex, consumedIndexRef.current);
          for (let i = startIdx; i < event.results.length; i++) {
            const res = event.results[i];
            const transcript = res[0]?.transcript || '';
            if (res.isFinal) {
              finals += ` ${transcript}`;
              consumedIndexRef.current = i + 1;
            } else {
              interim += ` ${transcript}`;
            }
          }

          if (finals.trim()) {
            finalBufferRef.current = `${finalBufferRef.current} ${finals}`.trim();
          }
          lastInterimRef.current = interim.trim();

          const displayPhrase = `${finalBufferRef.current} ${lastInterimRef.current}`.trim();
          setInterimText(displayPhrase);

          if (continuousAmbient && displayPhrase) {
            if (silenceCommitTimerRef.current !== null) {
              window.clearTimeout(silenceCommitTimerRef.current);
            }
            silenceCommitTimerRef.current = window.setTimeout(() => {
              commitAmbientUtterance();
            }, 1150);
          }
        };

        rec.onerror = (ev) => {
          if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
            permissionDeniedRef.current = true;
            setVoiceError('Microphone access denied.');
            stopListening();
          } else if (ev.error !== 'no-speech' && ev.error !== 'aborted') {
            rec.onend = null;
            recognitionRef.current = null;
            if (continuousAmbient) {
              void startVadLoopFallback();
            } else {
              stopMeter();
              setListening(false);
              void startManualRecordingFallback();
            }
          }
        };

        rec.onend = () => {
          recognitionRef.current = null;
          if (continuousAmbient && alwaysWaitingRef.current && !permissionDeniedRef.current && !unmountedRef.current) {
            const leftover = `${finalBufferRef.current} ${lastInterimRef.current}`.trim();
            if (leftover) {
              commitAmbientUtterance();
            }
            restartTimerRef.current = window.setTimeout(() => {
              if (alwaysWaitingRef.current && !unmountedRef.current) {
                void startSpeechEngine(true);
              }
            }, 220);
            return;
          }

          stopMeter();
          setListening(false);
          const finalText = finalBufferRef.current.trim();
          setInterimText('');
          if (finalText) {
            onTranscriptReadyRef.current(finalText, autoSendRef.current);
          }
        };

        recognitionRef.current = rec;
        rec.start();
        setListening(true);
      } catch {
        if (continuousAmbient) {
          await startVadLoopFallback();
        } else {
          await startManualRecordingFallback();
        }
      }
    },
    [ensureMicStreamAndMeter, startManualRecordingFallback, startVadLoopFallback, stopListening, stopMeter]
  );

  // Manage Always-Waiting Mode lifecycle automatically without requiring button clicks per request
  useEffect(() => {
    unmountedRef.current = false;
    if (!enabled) {
      stopListening();
      return () => {
        clearTimers();
      };
    }
    if (alwaysWaiting) {
      permissionDeniedRef.current = false;
      void startSpeechEngine(true);
    } else {
      stopListening();
    }

    return () => {
      clearTimers();
    };
  }, [enabled, alwaysWaiting, clearTimers, startSpeechEngine, stopListening]);

  useEffect(() => {
    return () => {
      unmountedRef.current = true;
      stopListening();
    };
  }, [stopListening]);

  const toggleVoice = useCallback(async () => {
    if (!enabled) return;
    if (listening) {
      stopListening();
      return;
    }
    permissionDeniedRef.current = false;
    await startSpeechEngine(alwaysWaitingRef.current);
  }, [enabled, listening, startSpeechEngine, stopListening]);

  return {
    listening,
    transcribing,
    interimText,
    voiceError,
    audioLevel,
    autoSendVoice,
    setAutoSendVoice,
    toggleVoice,
    stopListening,
  };
}
