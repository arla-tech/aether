import 'dotenv/config';
import { execFile } from 'child_process';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { promisify } from 'util';
import { GoogleGenAI } from '@google/genai';

const execFileAsync = promisify(execFile);
import {
  controlOsMusic,
  controlOsVpn,
  queryOsMediaState,
  queryOsVpnState,
  runOsOpenApp,
} from './pcControl.ts';

const resolvedDirname =
  typeof __dirname !== 'undefined' ? __dirname : path.dirname(fileURLToPath(import.meta.url));

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '16mb' }));

interface ChatInputMessage {
  role: 'user' | 'assistant';
  content: string;
}

interface ModelMetadataItem {
  id: string;
  displayName?: string;
  inputTokenLimit?: number;
  outputTokenLimit?: number;
  contextWindow?: number;
  capabilities?: string[];
}

interface RateLimitSnapshot {
  requestsLimit?: number;
  requestsRemaining?: number;
  requestsReset?: string;
  tokensLimit?: number;
  tokensRemaining?: number;
  tokensReset?: string;
  creditsRemainingUsd?: number;
  creditsLimitUsd?: number;
  tierLabel?: string;
  updatedAt: string;
  source: string;
}

const KNOWN_OPENAI_BASE_URLS: Record<string, string> = {
  openai: 'https://api.openai.com/v1',
  groq: 'https://api.groq.com/openai/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  deepseek: 'https://api.deepseek.com/v1',
};

function isBlockedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower === '0.0.0.0' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }

  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (ipv4Match) {
    const [, a, b] = ipv4Match.map(Number);
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) {
    return true;
  }

  return false;
}

function resolveOpenAICompatibleBaseUrl(providerType: string, customBaseUrl?: string): string {
  if (providerType in KNOWN_OPENAI_BASE_URLS) {
    return KNOWN_OPENAI_BASE_URLS[providerType];
  }

  if (providerType !== 'custom') {
    throw new Error(`Unsupported provider type: ${providerType}`);
  }

  if (!customBaseUrl || typeof customBaseUrl !== 'string') {
    throw new Error('Custom provider requires a valid HTTPS base URL.');
  }

  let parsed: URL;
  try {
    parsed = new URL(customBaseUrl.trim());
  } catch {
    throw new Error('Invalid custom base URL.');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Custom remote endpoints must use HTTPS.');
  }

  if (isBlockedHostname(parsed.hostname)) {
    throw new Error('Custom server proxy URL cannot target private or local network addresses.');
  }

  return parsed.toString().replace(/\/+$/, '');
}

function parseIntHeader(headers: Headers, name: string): number | undefined {
  const val = headers.get(name);
  if (!val) return undefined;
  const n = Number(val);
  return Number.isFinite(n) ? n : undefined;
}

function extractRateLimitSnapshot(headers: Headers, source: string): RateLimitSnapshot | undefined {
  const requestsLimit =
    parseIntHeader(headers, 'x-ratelimit-limit-requests') ??
    parseIntHeader(headers, 'anthropic-ratelimit-requests-limit');
  const requestsRemaining =
    parseIntHeader(headers, 'x-ratelimit-remaining-requests') ??
    parseIntHeader(headers, 'anthropic-ratelimit-requests-remaining');
  const requestsReset =
    headers.get('x-ratelimit-reset-requests') ||
    headers.get('anthropic-ratelimit-requests-reset') ||
    undefined;

  const tokensLimit =
    parseIntHeader(headers, 'x-ratelimit-limit-tokens') ??
    parseIntHeader(headers, 'anthropic-ratelimit-tokens-limit');
  const tokensRemaining =
    parseIntHeader(headers, 'x-ratelimit-remaining-tokens') ??
    parseIntHeader(headers, 'anthropic-ratelimit-tokens-remaining');
  const tokensReset =
    headers.get('x-ratelimit-reset-tokens') ||
    headers.get('anthropic-ratelimit-tokens-reset') ||
    undefined;

  if (
    requestsLimit === undefined &&
    requestsRemaining === undefined &&
    tokensLimit === undefined &&
    tokensRemaining === undefined
  ) {
    return undefined;
  }

  return {
    requestsLimit,
    requestsRemaining,
    requestsReset,
    tokensLimit,
    tokensRemaining,
    tokensReset,
    updatedAt: new Date().toISOString(),
    source,
  };
}

function inferProviderCandidatesFromKey(apiKey: string): string[] {
  const k = apiKey.trim();
  if (k.startsWith('AIza')) return ['gemini'];
  if (k.startsWith('sk-ant-')) return ['anthropic'];
  if (k.startsWith('sk-or-v1-') || k.startsWith('sk-or-')) return ['openrouter'];
  if (k.startsWith('gsk_')) return ['groq'];
  if (k.startsWith('sk-proj-')) return ['openai'];
  if (k.startsWith('sk-')) return ['openai', 'deepseek'];
  return ['openai', 'gemini', 'anthropic', 'groq', 'openrouter', 'deepseek'];
}

async function inspectProvider(params: {
  providerType: string;
  apiKey: string;
  baseUrl?: string;
  useWorkspaceKey?: boolean;
}): Promise<{
  providerType: string;
  models: string[];
  modelDetails: Record<string, ModelMetadataItem>;
  rateLimits?: RateLimitSnapshot;
}> {
  const { providerType, apiKey, baseUrl, useWorkspaceKey } = params;
  const trimmedKey = apiKey.trim();

  if (providerType === 'gemini') {
    const resolvedKey =
      trimmedKey || (useWorkspaceKey ? process.env.GEMINI_API_KEY?.trim() : undefined);
    if (!resolvedKey) {
      throw new Error('Gemini API key is required.');
    }

    const upstream = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models?pageSize=100',
      {
        headers: { 'x-goog-api-key': resolvedKey },
      }
    );

    const data = (await upstream.json().catch(() => ({}))) as {
      models?: Array<{
        name?: string;
        displayName?: string;
        inputTokenLimit?: number;
        outputTokenLimit?: number;
        supportedGenerationMethods?: string[];
      }>;
      error?: { message?: string };
    };

    if (!upstream.ok) {
      throw new Error(data.error?.message || `Gemini key check failed (${upstream.status}).`);
    }

    const modelDetails: Record<string, ModelMetadataItem> = {};
    const models: string[] = [];

    for (const m of data.models || []) {
      const id = (m.name || '').replace(/^models\//, '');
      if (!id) continue;
      const methods = m.supportedGenerationMethods || [];
      const isTextOrGen =
        methods.includes('generateContent') ||
        methods.includes('bidiGenerateContent') ||
        id.includes('gemini');
      if (!isTextOrGen) continue;

      models.push(id);
      const capabilities: string[] = ['chat'];
      if (id.includes('image')) capabilities.push('image');
      if (id.includes('live') || id.includes('transcribe') || id.includes('tts')) {
        capabilities.push('audio');
      }
      if (id.includes('neon') || id.includes('carbon') || id.includes('pro') || id.includes('thinking')) {
        capabilities.push('reasoning');
      }

      modelDetails[id] = {
        id,
        displayName: m.displayName,
        inputTokenLimit: m.inputTokenLimit,
        outputTokenLimit: m.outputTokenLimit,
        contextWindow: m.inputTokenLimit,
        capabilities,
      };
    }

    const headerLimits = extractRateLimitSnapshot(upstream.headers, 'Gemini API');
    const rateLimits: RateLimitSnapshot = headerLimits || {
      tierLabel: 'Verified Gemini Key',
      updatedAt: new Date().toISOString(),
      source: 'Gemini Model Metadata',
    };

    return {
      providerType: 'gemini',
      models: models.slice(0, 60),
      modelDetails,
      rateLimits,
    };
  }

  if (providerType === 'anthropic') {
    if (!trimmedKey) {
      throw new Error('Anthropic API key is required.');
    }
    const upstream = await fetch('https://api.anthropic.com/v1/models', {
      headers: {
        'x-api-key': trimmedKey,
        'anthropic-version': '2023-06-01',
      },
    });
    const data = (await upstream.json().catch(() => ({}))) as {
      data?: Array<{ id?: string; display_name?: string }>;
      error?: { message?: string };
    };
    if (!upstream.ok) {
      throw new Error(data.error?.message || `Anthropic key check failed (${upstream.status}).`);
    }

    const models: string[] = [];
    const modelDetails: Record<string, ModelMetadataItem> = {};
    for (const m of data.data || []) {
      if (!m.id) continue;
      models.push(m.id);
      modelDetails[m.id] = {
        id: m.id,
        displayName: m.display_name || m.id,
        contextWindow: 200000,
        inputTokenLimit: 200000,
        outputTokenLimit: m.id.includes('3-7') || m.id.includes('sonnet-4') ? 64000 : 8192,
        capabilities: ['chat', 'vision', 'reasoning'],
      };
    }

    const rateLimits = extractRateLimitSnapshot(upstream.headers, 'Anthropic Headers') || {
      tierLabel: 'Verified Anthropic Key',
      updatedAt: new Date().toISOString(),
      source: 'Anthropic Models API',
    };

    return {
      providerType: 'anthropic',
      models: models.slice(0, 40),
      modelDetails,
      rateLimits,
    };
  }

  const targetBaseUrl = resolveOpenAICompatibleBaseUrl(providerType, baseUrl);
  const headers: Record<string, string> = {};
  if (trimmedKey) {
    headers['Authorization'] = `Bearer ${trimmedKey}`;
  }

  const upstream = await fetch(`${targetBaseUrl}/models`, { headers });
  const data = (await upstream.json().catch(() => ({}))) as {
    data?: Array<{
      id?: string;
      name?: string;
      context_window?: number;
      context_length?: number;
      max_completion_tokens?: number;
      top_provider?: { context_length?: number; max_completion_tokens?: number };
    }>;
    error?: { message?: string } | string;
  };

  if (!upstream.ok) {
    const msg =
      typeof data.error === 'string'
        ? data.error
        : data.error?.message || `Model listing failed (${upstream.status}).`;
    throw new Error(msg);
  }

  const models: string[] = [];
  const modelDetails: Record<string, ModelMetadataItem> = {};

  for (const m of data.data || []) {
    if (!m.id) continue;
    models.push(m.id);
    const contextWindow = m.context_window ?? m.context_length ?? m.top_provider?.context_length;
    const outputLimit = m.max_completion_tokens ?? m.top_provider?.max_completion_tokens;
    modelDetails[m.id] = {
      id: m.id,
      displayName: m.name || m.id,
      contextWindow,
      inputTokenLimit: contextWindow,
      outputTokenLimit: outputLimit,
      capabilities: ['chat'],
    };
  }

  let rateLimits = extractRateLimitSnapshot(upstream.headers, `${providerType} Headers`);

  // For OpenRouter, also query /auth/key for exact credits & rate-limit details
  if (providerType === 'openrouter' && trimmedKey) {
    try {
      const keyRes = await fetch('https://openrouter.ai/api/v1/auth/key', {
        headers: { Authorization: `Bearer ${trimmedKey}` },
      });
      if (keyRes.ok) {
        const keyJson = (await keyRes.json()) as {
          data?: {
            limit?: number | null;
            limit_remaining?: number | null;
            usage?: number;
            is_free_tier?: boolean;
            rate_limit?: { requests?: number; interval?: string };
          };
        };
        const d = keyJson.data;
        if (d) {
          rateLimits = {
            ...(rateLimits || {}),
            creditsLimitUsd: typeof d.limit === 'number' ? d.limit : undefined,
            creditsRemainingUsd: typeof d.limit_remaining === 'number' ? d.limit_remaining : undefined,
            requestsLimit: d.rate_limit?.requests ?? rateLimits?.requestsLimit,
            requestsReset: d.rate_limit?.interval ?? rateLimits?.requestsReset,
            tierLabel: d.is_free_tier ? 'OpenRouter Free Tier' : 'OpenRouter Paid Credits',
            updatedAt: new Date().toISOString(),
            source: 'OpenRouter Key Endpoint',
          };
        }
      }
    } catch {
      // Ignore optional OpenRouter key metadata failures
    }
  }

  if (!rateLimits) {
    rateLimits = {
      tierLabel: `Verified ${providerType.toUpperCase()} Key`,
      updatedAt: new Date().toISOString(),
      source: 'Models Endpoint',
    };
  }

  return {
    providerType,
    models: models.slice(0, 80),
    modelDetails,
    rateLimits,
  };
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    hasServerGeminiKey: Boolean(
      process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0
    ),
  });
});

app.post('/api/ai/detect', async (req, res) => {
  try {
    const { apiKey, preferredProviderType, baseUrl, useWorkspaceKey } = req.body as {
      apiKey?: string;
      preferredProviderType?: string;
      baseUrl?: string;
      useWorkspaceKey?: boolean;
    };

    const cleanKey = typeof apiKey === 'string' ? apiKey.trim() : '';
    if (!cleanKey && !useWorkspaceKey && preferredProviderType !== 'custom') {
      res.status(400).json({ error: 'Provide an API key to inspect available models and limits.' });
      return;
    }

    const candidates = preferredProviderType
      ? [preferredProviderType]
      : inferProviderCandidatesFromKey(cleanKey);

    let lastError = 'Could not verify API key against supported providers.';
    for (const candidate of candidates) {
      try {
        const result = await inspectProvider({
          providerType: candidate,
          apiKey: cleanKey,
          baseUrl,
          useWorkspaceKey,
        });
        res.json(result);
        return;
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }
    }

    res.status(400).json({ error: lastError });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to detect provider.';
    res.status(500).json({ error: message });
  }
});

app.post('/api/ai/models', async (req, res) => {
  try {
    const { providerType, apiKey, baseUrl, useWorkspaceKey } = req.body as {
      providerType?: string;
      apiKey?: string;
      baseUrl?: string;
      useWorkspaceKey?: boolean;
    };

    if (!providerType) {
      res.status(400).json({ error: 'providerType is required.' });
      return;
    }

    const result = await inspectProvider({
      providerType,
      apiKey: typeof apiKey === 'string' ? apiKey : '',
      baseUrl,
      useWorkspaceKey,
    });

    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to fetch models from provider.';
    res.status(400).json({ error: message });
  }
});

app.post('/api/ai/chat', async (req, res) => {
  try {
    const {
      providerType,
      apiKey,
      baseUrl,
      model,
      systemInstruction,
      messages,
      useWorkspaceKey,
    } = req.body as {
      providerType?: string;
      apiKey?: string;
      baseUrl?: string;
      model?: string;
      systemInstruction?: string;
      messages?: ChatInputMessage[];
      useWorkspaceKey?: boolean;
    };

    if (!providerType || !model || !Array.isArray(messages) || messages.length === 0) {
      res.status(400).json({ error: 'providerType, model, and non-empty messages are required.' });
      return;
    }

    const cleanMessages = messages
      .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
      .map((m) => ({ role: m.role, content: m.content }));

    if (cleanMessages.length === 0) {
      res.status(400).json({ error: 'At least one valid message is required.' });
      return;
    }

    if (providerType === 'gemini') {
      const resolvedKey =
        typeof apiKey === 'string' && apiKey.trim().length > 0
          ? apiKey.trim()
          : useWorkspaceKey
            ? process.env.GEMINI_API_KEY?.trim()
            : undefined;

      if (!resolvedKey) {
        res.status(400).json({
          error: 'No Gemini API key provided. Enter your Gemini API key in API Keys & Models.',
        });
        return;
      }

      const ai = new GoogleGenAI({
        apiKey: resolvedKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const interactionInput =
        cleanMessages.length === 1
          ? cleanMessages[0].content
          : cleanMessages.map((m) =>
              m.role === 'assistant'
                ? {
                    type: 'model_output' as const,
                    content: [{ type: 'text' as const, text: m.content }],
                  }
                : {
                    type: 'user_input' as const,
                    content: [{ type: 'text' as const, text: m.content }],
                  }
            );

      const interaction = await ai.interactions.create({
        model: model.trim(),
        input: interactionInput,
        system_instruction: systemInstruction || undefined,
        store: false,
      });

      const text = interaction.output_text ?? '';
      res.json({ text });
      return;
    }

    const trimmedKey = typeof apiKey === 'string' ? apiKey.trim() : '';

    if (providerType === 'anthropic') {
      if (!trimmedKey) {
        res.status(400).json({ error: 'Anthropic API key is required.' });
        return;
      }

      const upstream = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': trimmedKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: model.trim(),
          max_tokens: 2048,
          system: systemInstruction || undefined,
          messages: cleanMessages.map((m) => ({
            role: m.role,
            content: m.content,
          })),
        }),
      });

      const data = (await upstream.json().catch(() => ({}))) as {
        content?: Array<{ type?: string; text?: string }>;
        error?: { message?: string };
      };

      const rateLimits = extractRateLimitSnapshot(upstream.headers, 'Anthropic Response Headers');

      if (!upstream.ok) {
        res.status(upstream.status).json({
          error: data.error?.message || `Anthropic request failed (${upstream.status}).`,
          rateLimits,
        });
        return;
      }

      const text = (data.content || [])
        .filter((block) => block.type === 'text' && typeof block.text === 'string')
        .map((block) => block.text)
        .join('');

      res.json({ text, rateLimits });
      return;
    }

    const targetBaseUrl = resolveOpenAICompatibleBaseUrl(providerType, baseUrl);
    if (!trimmedKey && providerType !== 'custom') {
      res.status(400).json({ error: `API key is required for ${providerType}.` });
      return;
    }

    const openAiMessages: Array<{ role: string; content: string }> = [];
    if (systemInstruction) {
      openAiMessages.push({ role: 'system', content: systemInstruction });
    }
    for (const m of cleanMessages) {
      openAiMessages.push({ role: m.role, content: m.content });
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (trimmedKey) {
      headers['Authorization'] = `Bearer ${trimmedKey}`;
    }
    if (providerType === 'openrouter') {
      headers['X-Title'] = 'Aether';
    }

    const upstream = await fetch(`${targetBaseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: model.trim(),
        messages: openAiMessages,
      }),
    });

    const data = (await upstream.json().catch(() => ({}))) as {
      choices?: Array<{ message?: { content?: string } }>;
      error?: { message?: string } | string;
    };

    const rateLimits = extractRateLimitSnapshot(upstream.headers, `${providerType} Response Headers`);

    if (!upstream.ok) {
      const errMsg =
        typeof data.error === 'string'
          ? data.error
          : data.error?.message || `Provider request failed (${upstream.status}).`;
      res.status(upstream.status).json({ error: errMsg, rateLimits });
      return;
    }

    const text = data.choices?.[0]?.message?.content ?? '';
    res.json({ text, rateLimits });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unexpected server error while contacting AI provider.';
    res.status(500).json({ error: message });
  }
});

app.post('/api/ai/transcribe', async (req, res) => {
  try {
    const { audioBase64, mimeType, providerType, apiKey, useWorkspaceKey } = req.body as {
      audioBase64?: string;
      mimeType?: string;
      providerType?: string;
      apiKey?: string;
      useWorkspaceKey?: boolean;
    };

    if (!audioBase64 || typeof audioBase64 !== 'string') {
      res.status(400).json({ error: 'Audio recording data is required.' });
      return;
    }

    const safeMime =
      typeof mimeType === 'string' && mimeType.startsWith('audio/')
        ? mimeType.split(';')[0]
        : 'audio/webm';

    const trimmedKey = typeof apiKey === 'string' ? apiKey.trim() : '';

    if (providerType === 'gemini' || (!trimmedKey && process.env.GEMINI_API_KEY)) {
      const resolvedKey =
        providerType === 'gemini' && trimmedKey
          ? trimmedKey
          : useWorkspaceKey || !trimmedKey
            ? process.env.GEMINI_API_KEY?.trim()
            : undefined;

      if (!resolvedKey) {
        res.status(400).json({ error: 'No Gemini API key available for audio transcription.' });
        return;
      }

      const audioAi = new GoogleGenAI({
        apiKey: resolvedKey,
        apiVersion: 'v1beta',
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.5-transcribe',
        input: [
          {
            type: 'audio',
            data: audioBase64,
            mime_type: safeMime,
          },
          {
            type: 'text',
            text: 'Transcribe this audio accurately. Output only the spoken words.',
          },
        ],
        store: false,
      });

      res.json({ text: (interaction.output_text ?? '').trim() });
      return;
    }

    if ((providerType === 'openai' || providerType === 'groq') && trimmedKey) {
      const audioBytes = Buffer.from(audioBase64, 'base64');
      const ext = safeMime.includes('mp4') ? 'mp4' : safeMime.includes('wav') ? 'wav' : 'webm';
      const form = new FormData();
      form.append('file', new Blob([audioBytes], { type: safeMime }), `voice.${ext}`);
      form.append(
        'model',
        providerType === 'groq' ? 'whisper-large-v3-turbo' : 'whisper-1'
      );

      const endpoint =
        providerType === 'groq'
          ? 'https://api.groq.com/openai/v1/audio/transcriptions'
          : 'https://api.openai.com/v1/audio/transcriptions';

      const upstream = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${trimmedKey}`,
        },
        body: form,
      });

      const data = (await upstream.json().catch(() => ({}))) as {
        text?: string;
        error?: { message?: string };
      };

      if (!upstream.ok) {
        res.status(upstream.status).json({
          error: data.error?.message || `Audio transcription failed (${upstream.status}).`,
        });
        return;
      }

      res.json({ text: (data.text ?? '').trim() });
      return;
    }

    res.status(400).json({
      error:
        'Voice audio fallback requires a Gemini, OpenAI, or Groq API key (or use Chrome/Edge live browser dictation).',
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Transcription error.';
    res.status(500).json({ error: message });
  }
});

function isNativeLocalPc(req: express.Request): boolean {
  if (process.env.RELAYPC_LOCAL_PC === 'true') return true;
  if (process.env.K_SERVICE) return false;
  const host = (req.hostname || '').toLowerCase();
  return host === '127.0.0.1' || host === 'localhost' || host === '::1';
}

app.get('/api/pc/status', async (req, res) => {
  const local = isNativeLocalPc(req);
  const vpnBackend = String(req.query.vpnBackend || 'happ');
  const vpnProfileName = String(req.query.vpnProfileName || '');

  if (!local) {
    res.json({
      nativePcAvailable: false,
      platform: os.platform(),
    });
    return;
  }

  try {
    const [media, vpn] = await Promise.all([
      queryOsMediaState(),
      queryOsVpnState(vpnBackend, vpnProfileName),
    ]);
    res.json({
      nativePcAvailable: true,
      platform: os.platform(),
      media,
      vpn,
    });
  } catch {
    res.json({
      nativePcAvailable: true,
      platform: os.platform(),
    });
  }
});

app.post('/api/pc/execute', async (req, res) => {
  if (!isNativeLocalPc(req)) {
    res.status(403).json({
      ok: false,
      error:
        'Native PC execution requires running Aether locally on your PC (or connecting the Local PC Bridge).',
    });
    return;
  }

  try {
    const { kind, target, vpnBackend, vpnProfileName, vpnAppPath } = req.body as {
      kind?: string;
      target?: string;
      vpnBackend?: string;
      vpnProfileName?: string;
      vpnAppPath?: string;
    };

    if (kind === 'open_app') {
      if (!target) {
        res.status(400).json({ ok: false, error: 'Missing application target.' });
        return;
      }
      const message = await runOsOpenApp(target);
      res.json({ ok: true, message });
      return;
    }

    if (kind === 'pause_music' || kind === 'unpause_music' || kind === 'toggle_music') {
      const result = await controlOsMusic(kind);
      res.json({ ok: true, message: result.message, media: result.media });
      return;
    }

    if (kind === 'vpn_on' || kind === 'vpn_off') {
      const result = await controlOsVpn(
        kind === 'vpn_on',
        vpnBackend || 'happ',
        vpnProfileName || '',
        vpnAppPath || ''
      );
      res.json({ ok: true, message: result.message, vpn: result.vpn });
      return;
    }

    res.status(400).json({ ok: false, error: 'Unsupported command kind.' });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Native PC execution error.',
    });
  }
});

interface OverlaySyncState {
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
  language?: 'en' | 'ru';
  overlayExpanded?: boolean;
  pendingPrompt?: string;
  promptNonce: number;
  unfoldNonce: number;
  toggleMicNonce: number;
  updatedAt: number;
}

let overlayState: OverlaySyncState = {
  alwaysWaiting: false,
  listening: false,
  transcribing: false,
  sending: false,
  audioLevel: 0,
  liveTranscript: '',
  lastUserPrompt: '',
  lastAiAnswer: '',
  actionSummary: '',
  voiceError: null,
  activeModel: '',
  folded: false,
  darkMode: true,
  language: 'en',
  overlayExpanded: false,
  pendingPrompt: '',
  promptNonce: 0,
  unfoldNonce: 0,
  toggleMicNonce: 0,
  updatedAt: Date.now(),
};

app.get('/api/overlay/state', (_req, res) => {
  res.json(overlayState);
});

app.post('/api/overlay/state', (req, res) => {
  const body = (req.body || {}) as Partial<OverlaySyncState>;
  overlayState = {
    alwaysWaiting:
      typeof body.alwaysWaiting === 'boolean' ? body.alwaysWaiting : overlayState.alwaysWaiting,
    listening: typeof body.listening === 'boolean' ? body.listening : overlayState.listening,
    transcribing:
      typeof body.transcribing === 'boolean' ? body.transcribing : overlayState.transcribing,
    sending: typeof body.sending === 'boolean' ? body.sending : overlayState.sending,
    audioLevel:
      typeof body.audioLevel === 'number' && Number.isFinite(body.audioLevel)
        ? Math.max(0, Math.min(1, body.audioLevel))
        : overlayState.audioLevel,
    liveTranscript:
      typeof body.liveTranscript === 'string'
        ? body.liveTranscript.slice(0, 600)
        : overlayState.liveTranscript,
    lastUserPrompt:
      typeof body.lastUserPrompt === 'string'
        ? body.lastUserPrompt.slice(0, 600)
        : overlayState.lastUserPrompt,
    lastAiAnswer:
      typeof body.lastAiAnswer === 'string'
        ? body.lastAiAnswer.slice(0, 2400)
        : overlayState.lastAiAnswer,
    actionSummary:
      typeof body.actionSummary === 'string'
        ? body.actionSummary.slice(0, 200)
        : overlayState.actionSummary,
    voiceError:
      typeof body.voiceError === 'string' || body.voiceError === null
        ? body.voiceError
        : overlayState.voiceError,
    activeModel:
      typeof body.activeModel === 'string' ? body.activeModel.slice(0, 120) : overlayState.activeModel,
    folded: typeof body.folded === 'boolean' ? body.folded : overlayState.folded,
    darkMode: typeof body.darkMode === 'boolean' ? body.darkMode : overlayState.darkMode,
    language:
      body.language === 'ru' || body.language === 'en' ? body.language : overlayState.language,
    overlayExpanded: overlayState.overlayExpanded,
    pendingPrompt: overlayState.pendingPrompt,
    promptNonce: overlayState.promptNonce,
    unfoldNonce: overlayState.unfoldNonce,
    toggleMicNonce: overlayState.toggleMicNonce,
    updatedAt: Date.now(),
  };
  res.json({
    ok: true,
    unfoldNonce: overlayState.unfoldNonce,
    toggleMicNonce: overlayState.toggleMicNonce,
    promptNonce: overlayState.promptNonce,
    pendingPrompt: overlayState.pendingPrompt,
  });
});

app.post('/api/overlay/action', (req, res) => {
  const { action, prompt, expanded } = (req.body || {}) as {
    action?: string;
    prompt?: string;
    expanded?: boolean;
  };
  if (action === 'unfold') {
    overlayState.folded = false;
    overlayState.overlayExpanded = false;
    overlayState.unfoldNonce += 1;
    overlayState.updatedAt = Date.now();
  } else if (action === 'toggle_mic') {
    overlayState.toggleMicNonce += 1;
    overlayState.updatedAt = Date.now();
  } else if (action === 'submit_prompt' && typeof prompt === 'string') {
    const clean = prompt.trim().slice(0, 600);
    if (clean) {
      overlayState.pendingPrompt = clean;
      overlayState.lastUserPrompt = clean;
      overlayState.sending = true;
      overlayState.promptNonce += 1;
      overlayState.updatedAt = Date.now();
    }
  } else if (action === 'set_expanded' && typeof expanded === 'boolean') {
    overlayState.overlayExpanded = expanded;
    overlayState.updatedAt = Date.now();
  }
  res.json({ ok: true, state: overlayState });
});

const PC_VERSION = '1.0.000';
const ANDROID_VERSION = '1.0.000';
const WEB_VERSION = '1.0.000';
const PAIR_BRIDGE_PORT = Number(process.env.AETHER_PAIR_PORT || 47821);
const PAIR_CONFIG_PATH = path.join(os.homedir(), '.aether-pair.json');

interface PairApprovedApp {
  id: string;
  name: string;
  target: string;
  aliases: string[];
  enabled: boolean;
}

interface PairConfig {
  token: string;
  apps: PairApprovedApp[];
}

function createRandomPairToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

function sanitizePairApps(raw: unknown): PairApprovedApp[] {
  if (!Array.isArray(raw)) return [];
  const out: PairApprovedApp[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    const target = typeof obj.target === 'string' ? obj.target.trim() : '';
    if (!name || !target) continue;
    const aliases = Array.isArray(obj.aliases)
      ? obj.aliases.filter((a): a is string => typeof a === 'string' && a.trim().length > 0).map((a) => a.trim())
      : [];
    out.push({
      id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `app-${out.length + 1}`,
      name,
      target,
      aliases,
      enabled: obj.enabled !== false,
    });
  }
  return out.slice(0, 100);
}

function loadPairConfig(): PairConfig {
  try {
    if (fs.existsSync(PAIR_CONFIG_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(PAIR_CONFIG_PATH, 'utf8')) as Partial<PairConfig>;
      if (typeof parsed.token === 'string' && parsed.token.trim().length >= 16) {
        return {
          token: parsed.token.trim(),
          apps: sanitizePairApps(parsed.apps),
        };
      }
    }
  } catch {
    // Regenerate below
  }
  const fresh: PairConfig = {
    token: createRandomPairToken(),
    apps: [],
  };
  savePairConfig(fresh);
  return fresh;
}

function savePairConfig(cfg: PairConfig): void {
  try {
    fs.writeFileSync(PAIR_CONFIG_PATH, JSON.stringify(cfg, null, 2), { encoding: 'utf8', mode: 0o600 });
  } catch {
    // Ignore read-only home dir errors
  }
}

function getLanIps(): string[] {
  const nets = os.networkInterfaces();
  const candidates: Array<{ ip: string; score: number }> = [];
  for (const [name, addrs] of Object.entries(nets)) {
    if (!addrs) continue;
    const lowerName = name.toLowerCase();
    const isVirtual = /vethernet|vmware|virtualbox|docker|wsl|hyper-v|loopback|tailscale|tun|tap/.test(
      lowerName
    );
    for (const addr of addrs) {
      if (addr.family !== 'IPv4' || addr.internal) continue;
      const ip = addr.address;
      if (ip.startsWith('169.254.')) continue;
      let score = 0;
      if (ip.startsWith('192.168.')) score += 30;
      else if (ip.startsWith('10.')) score += 20;
      else if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) score += 10;
      if (/wi-?fi|wlan|ethernet/.test(lowerName)) score += 15;
      if (isVirtual) score -= 25;
      candidates.push({ ip, score });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  return Array.from(new Set(candidates.map((c) => c.ip)));
}

function safeTokenEquals(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

let pairConfig: PairConfig = loadPairConfig();
let pairBridgeListening = false;

function buildPairInfoPayload() {
  const lanIps = getLanIps();
  const primaryIp = lanIps[0] || '127.0.0.1';
  const host = `http://${primaryIp}:${PAIR_BRIDGE_PORT}`;
  const pcName = os.hostname() || 'Windows PC';
  const qrPayload = JSON.stringify({
    type: 'aether_pair',
    host,
    token: pairConfig.token,
    pcName,
    version: PC_VERSION,
  });
  return {
    ok: true,
    pcName,
    version: PC_VERSION,
    port: PAIR_BRIDGE_PORT,
    host,
    lanIps,
    token: pairConfig.token,
    appsCount: pairConfig.apps.filter((a) => a.enabled).length,
    bridgeListening: pairBridgeListening,
    qrPayload,
  };
}

app.get('/api/pair/info', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!isNativeLocalPc(req)) {
    res.status(403).json({
      ok: false,
      error: 'Phone pairing QR is only available inside the local Aether PC app.',
    });
    return;
  }
  res.json(buildPairInfoPayload());
});

app.post('/api/pair/rotate', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!isNativeLocalPc(req)) {
    res.status(403).json({ ok: false, error: 'Local PC only.' });
    return;
  }
  pairConfig = {
    ...pairConfig,
    token: createRandomPairToken(),
  };
  savePairConfig(pairConfig);
  res.json(buildPairInfoPayload());
});

app.post('/api/pair/sync-apps', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!isNativeLocalPc(req)) {
    res.status(403).json({ ok: false, error: 'Local PC only.' });
    return;
  }
  pairConfig = {
    ...pairConfig,
    apps: sanitizePairApps(req.body?.apps),
  };
  savePairConfig(pairConfig);
  res.json({ ok: true, appsCount: pairConfig.apps.filter((a) => a.enabled).length });
});

const WINDOWS_PORTABLE_EXE_PATH = path.resolve(
  resolvedDirname,
  'desktop',
  'release',
  `Aether-${PC_VERSION}-portable.exe`
);
const WINDOWS_INSTALLER_EXE_PATH = path.resolve(
  resolvedDirname,
  'desktop',
  'release',
  `Aether-${PC_VERSION}-Installer.exe`
);
const ANDROID_APK_PATH = path.resolve(
  resolvedDirname,
  'android',
  'release',
  `Aether-${ANDROID_VERSION}.apk`
);

interface InstallerActionState {
  action: 'idle' | 'close' | 'launch';
  exePath: string;
  nonce: number;
}

let installerActionState: InstallerActionState = {
  action: 'idle',
  exePath: '',
  nonce: 0,
};

interface WindowActionState {
  action: 'idle' | 'minimize' | 'toggle_maximize' | 'toggle_fullscreen' | 'close';
  nonce: number;
  maximized: boolean;
  fullscreen: boolean;
}

const windowActionState: WindowActionState = {
  action: 'idle',
  nonce: 0,
  maximized: false,
  fullscreen: false,
};

app.get('/api/window/state', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(windowActionState);
});

app.post('/api/window/action', (req, res) => {
  const raw = String(req.body?.action || '');
  if (
    raw === 'minimize' ||
    raw === 'toggle_maximize' ||
    raw === 'toggle_fullscreen' ||
    raw === 'close'
  ) {
    windowActionState.action = raw;
    windowActionState.nonce += 1;
    res.json({ ok: true, state: windowActionState });
    return;
  }
  res.status(400).json({ ok: false, error: 'Invalid window action.' });
});

app.post('/api/window/sync', (req, res) => {
  if (typeof req.body?.maximized === 'boolean') {
    windowActionState.maximized = req.body.maximized;
  }
  if (typeof req.body?.fullscreen === 'boolean') {
    windowActionState.fullscreen = req.body.fullscreen;
  }
  res.json({ ok: true, state: windowActionState });
});

let lastInstalledExePath = '';

app.get('/api/installer/info', (req, res) => {
  const isWin = os.platform() === 'win32';
  const defaultInstallDir = isWin
    ? path.win32.join(
        process.env.LOCALAPPDATA || path.win32.join(os.homedir(), 'AppData', 'Local'),
        'Programs',
        'Aether'
      )
    : 'C:\\Users\\User\\AppData\\Local\\Programs\\Aether';

  const canInstallLocally =
    isWin && isNativeLocalPc(req) && Boolean(process.env.AETHER_PORTABLE_EXE);
  const alreadyInstalled = isWin
    ? fs.existsSync(path.win32.join(defaultInstallDir, 'Aether.exe'))
    : false;

  res.json({
    canInstallLocally,
    platform: os.platform(),
    defaultInstallDir,
    alreadyInstalled,
    version: PC_VERSION,
  });
});

app.post('/api/installer/install', async (req, res) => {
  if (os.platform() !== 'win32' || !isNativeLocalPc(req)) {
    res.status(403).json({
      ok: false,
      error: 'Direct disk installation is only available inside the Windows desktop installer.',
    });
    return;
  }

  const portableExe = process.env.AETHER_PORTABLE_EXE || '';
  if (!portableExe || !fs.existsSync(portableExe)) {
    res.status(400).json({
      ok: false,
      error: 'Source installer executable path unavailable.',
    });
    return;
  }

  const { installDir, desktopShortcut, startMenuShortcut, launchOnStartup } = (req.body ||
    {}) as {
    installDir?: string;
    desktopShortcut?: boolean;
    startMenuShortcut?: boolean;
    launchOnStartup?: boolean;
  };

  const rawDir = typeof installDir === 'string' ? installDir.trim() : '';
  if (!rawDir || rawDir.includes('..') || /[<>"|?*]/.test(rawDir.replace(/^[A-Za-z]:/, ''))) {
    res.status(400).json({ ok: false, error: 'Invalid Windows installation folder path.' });
    return;
  }

  const resolvedDir = path.win32.resolve(rawDir);
  if (!/^[A-Za-z]:\\/.test(resolvedDir)) {
    res.status(400).json({ ok: false, error: 'Install folder must be an absolute drive path.' });
    return;
  }

  const warnings: string[] = [];
  const encodePs = (script: string) => Buffer.from(script, 'utf16le').toString('base64');
  const psSingleQuote = (val: string) => val.replace(/'/g, "''");

  try {
    fs.mkdirSync(resolvedDir, { recursive: true });
    const targetExe = path.win32.join(resolvedDir, 'Aether.exe');

    // Gracefully stop any running installed copy from targetDir so updating never hits EBUSY
    if (fs.existsSync(targetExe)) {
      try {
        const stopPs = [
          `$target = '${psSingleQuote(targetExe.toLowerCase())}'`,
          `Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {`,
          `  $_.ExecutablePath -and $_.ExecutablePath.ToLower() -eq $target -and $_.ProcessId -ne ${process.pid} -and $_.ProcessId -ne ${process.ppid}`,
          `} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`,
          `Start-Sleep -Milliseconds 350`,
        ].join('\n');
        await execFileAsync(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-EncodedCommand', encodePs(stopPs)],
          { windowsHide: true, timeout: 10000 }
        );
      } catch {
        // Non-fatal: copy retry below handles locks
      }
    }

    let copyErr: unknown = null;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        fs.copyFileSync(portableExe, targetExe);
        copyErr = null;
        break;
      } catch (err) {
        copyErr = err;
        const code = (err as { code?: string })?.code;
        if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') {
          await new Promise((r) => setTimeout(r, 400 + attempt * 200));
          continue;
        }
        break;
      }
    }
    if (copyErr) {
      throw copyErr;
    }

    const iconSrc = process.env.AETHER_ICON_PATH || '';
    const targetIco = path.win32.join(resolvedDir, 'Aether.ico');
    try {
      if (iconSrc && fs.existsSync(iconSrc)) {
        fs.copyFileSync(iconSrc, targetIco);
      }
    } catch {
      warnings.push('Could not update shortcut icon file.');
    }

    const desktopLnk = desktopShortcut
      ? path.win32.join(os.homedir(), 'Desktop', 'Aether.lnk')
      : '';
    const appData = process.env.APPDATA || path.win32.join(os.homedir(), 'AppData', 'Roaming');
    const startMenuDir = path.win32.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs');
    const startMenuLnk = startMenuShortcut ? path.win32.join(startMenuDir, 'Aether.lnk') : '';
    const uninstallPsPath = path.win32.join(resolvedDir, 'uninstall.ps1');

    try {
      const uninstallScript = [
        `$desk = '${psSingleQuote(path.win32.join(os.homedir(), 'Desktop', 'Aether.lnk'))}'`,
        `$start = '${psSingleQuote(path.win32.join(startMenuDir, 'Aether.lnk'))}'`,
        `if (Test-Path $desk) { Remove-Item $desk -Force -ErrorAction SilentlyContinue }`,
        `if (Test-Path $start) { Remove-Item $start -Force -ErrorAction SilentlyContinue }`,
        `Remove-Item 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Aether' -Force -ErrorAction SilentlyContinue`,
        `Remove-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -Name 'Aether' -ErrorAction SilentlyContinue`,
        `Stop-Process -Name 'Aether' -Force -ErrorAction SilentlyContinue`,
        `Start-Sleep -Milliseconds 350`,
        `Remove-Item '${psSingleQuote(resolvedDir)}' -Recurse -Force -ErrorAction SilentlyContinue`,
      ].join('\r\n');
      fs.writeFileSync(uninstallPsPath, uninstallScript, 'utf8');
    } catch {
      warnings.push('Could not write uninstall helper script.');
    }

    try {
      const setupPs = [
        `$ErrorActionPreference = 'SilentlyContinue'`,
        `$ws = New-Object -ComObject WScript.Shell`,
        `$exe = $env:AETHER_INST_EXE`,
        `$ico = $env:AETHER_INST_ICO`,
        `$dir = $env:AETHER_INST_DIR`,
        `if ($env:AETHER_DESK_LNK) {`,
        `  $s = $ws.CreateShortcut($env:AETHER_DESK_LNK)`,
        `  $s.TargetPath = $exe`,
        `  $s.Arguments = '--app'`,
        `  $s.WorkingDirectory = $dir`,
        `  if ($ico -and (Test-Path $ico)) { $s.IconLocation = "$ico,0" }`,
        `  $s.Save()`,
        `}`,
        `if ($env:AETHER_START_LNK) {`,
        `  $startParent = Split-Path -Parent $env:AETHER_START_LNK`,
        `  if (-not (Test-Path $startParent)) { New-Item -ItemType Directory -Path $startParent -Force | Out-Null }`,
        `  $s2 = $ws.CreateShortcut($env:AETHER_START_LNK)`,
        `  $s2.TargetPath = $exe`,
        `  $s2.Arguments = '--app'`,
        `  $s2.WorkingDirectory = $dir`,
        `  if ($ico -and (Test-Path $ico)) { $s2.IconLocation = "$ico,0" }`,
        `  $s2.Save()`,
        `}`,
        `$uninstKey = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Aether'`,
        `New-Item -Path $uninstKey -Force | Out-Null`,
        `Set-ItemProperty -Path $uninstKey -Name 'DisplayName' -Value 'Aether AI Assistant'`,
        `Set-ItemProperty -Path $uninstKey -Name 'DisplayVersion' -Value '${PC_VERSION}'`,
        `Set-ItemProperty -Path $uninstKey -Name 'Publisher' -Value 'Aether'`,
        `Set-ItemProperty -Path $uninstKey -Name 'InstallLocation' -Value $dir`,
        `if ($ico -and (Test-Path $ico)) { Set-ItemProperty -Path $uninstKey -Name 'DisplayIcon' -Value $ico }`,
        `$uninstCmd = 'powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $env:AETHER_UNINSTALL_PS + '"'`,
        `Set-ItemProperty -Path $uninstKey -Name 'UninstallString' -Value $uninstCmd`,
        `$runKey = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'`,
        `if ($env:AETHER_STARTUP -eq '1') {`,
        `  New-Item -Path $runKey -Force | Out-Null`,
        `  Set-ItemProperty -Path $runKey -Name 'Aether' -Value ('"' + $exe + '" --app')`,
        `} else {`,
        `  Remove-ItemProperty -Path $runKey -Name 'Aether' -ErrorAction SilentlyContinue`,
        `}`,
        `exit 0`,
      ].join('\n');

      await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-EncodedCommand', encodePs(setupPs)],
        {
          windowsHide: true,
          timeout: 30000,
          env: {
            ...process.env,
            AETHER_INST_EXE: targetExe,
            AETHER_INST_DIR: resolvedDir,
            AETHER_INST_ICO: targetIco,
            AETHER_DESK_LNK: desktopLnk,
            AETHER_START_LNK: startMenuLnk,
            AETHER_UNINSTALL_PS: uninstallPsPath,
            AETHER_STARTUP: launchOnStartup ? '1' : '0',
          },
        }
      );
    } catch {
      warnings.push('Aether was installed, but shortcuts or registry metadata could not be updated.');
    }

    lastInstalledExePath = targetExe;
    res.json({ ok: true, installedExePath: targetExe, warnings });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Installation step failed.',
    });
  }
});

app.get('/api/installer/state', (_req, res) => {
  res.json(installerActionState);
});

app.post('/api/installer/launch', (req, res) => {
  if (!isNativeLocalPc(req) || !lastInstalledExePath || !fs.existsSync(lastInstalledExePath)) {
    res.status(400).json({ ok: false, error: 'Installed binary not found.' });
    return;
  }
  installerActionState = {
    action: 'launch',
    exePath: lastInstalledExePath,
    nonce: installerActionState.nonce + 1,
  };
  res.json({ ok: true });
});

app.post('/api/installer/close', (_req, res) => {
  installerActionState = {
    action: 'close',
    exePath: '',
    nonce: installerActionState.nonce + 1,
  };
  res.json({ ok: true });
});

function resolveAndroidApkPath(): string {
  const candidates = [
    ANDROID_APK_PATH,
    path.resolve(resolvedDirname, 'web', 'releases', `Aether-${ANDROID_VERSION}.apk`),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  const searchDirs = [
    path.resolve(resolvedDirname, 'android', 'release'),
    path.resolve(resolvedDirname, 'web', 'releases'),
  ];
  for (const dir of searchDirs) {
    if (!fs.existsSync(dir)) continue;
    const apks = fs
      .readdirSync(dir)
      .filter((f) => f.toLowerCase().endsWith('.apk'))
      .map((f) => {
        const full = path.join(dir, f);
        return { full, mtime: fs.statSync(full).mtimeMs };
      })
      .sort((a, b) => b.mtime - a.mtime);
    if (apks.length > 0) {
      return apks[0].full;
    }
  }
  return ANDROID_APK_PATH;
}

interface ExePartsManifest {
  fileName: string;
  sizeBytes: number;
  partSize: number;
  parts: string[];
  sha256?: string;
}

const EXE_PARTS_DIR = path.resolve(resolvedDirname, 'desktop', 'release', 'exe-parts');
const EXE_PARTS_MANIFEST_PATH = path.join(EXE_PARTS_DIR, 'manifest.json');

function loadExePartsManifest(): ExePartsManifest | null {
  try {
    if (!fs.existsSync(EXE_PARTS_MANIFEST_PATH)) return null;
    const raw = JSON.parse(fs.readFileSync(EXE_PARTS_MANIFEST_PATH, 'utf-8')) as Partial<ExePartsManifest>;
    if (
      !raw ||
      typeof raw.sizeBytes !== 'number' ||
      raw.sizeBytes <= 0 ||
      typeof raw.partSize !== 'number' ||
      raw.partSize <= 0 ||
      !Array.isArray(raw.parts) ||
      raw.parts.length === 0
    ) {
      return null;
    }
    let total = 0;
    for (const name of raw.parts) {
      if (typeof name !== 'string' || !name || name.includes('..') || name.includes('/') || name.includes('\\')) {
        return null;
      }
      const p = path.join(EXE_PARTS_DIR, name);
      if (!fs.existsSync(p)) return null;
      total += fs.statSync(p).size;
    }
    if (total !== raw.sizeBytes) return null;
    return {
      fileName: typeof raw.fileName === 'string' && raw.fileName ? raw.fileName : `Aether-${PC_VERSION}-Installer.exe`,
      sizeBytes: raw.sizeBytes,
      partSize: raw.partSize,
      parts: raw.parts,
      sha256: typeof raw.sha256 === 'string' ? raw.sha256 : undefined,
    };
  } catch {
    return null;
  }
}

function readRangeFromExeParts(manifest: ExePartsManifest, offset: number, length: number): Buffer {
  const toRead = Math.min(length, manifest.sizeBytes - offset);
  const out = Buffer.allocUnsafe(toRead);
  let written = 0;
  let cursor = 0;

  for (const partName of manifest.parts) {
    const partPath = path.join(EXE_PARTS_DIR, partName);
    const partSize = fs.statSync(partPath).size;
    const partStart = cursor;
    const partEnd = cursor + partSize;
    cursor = partEnd;

    if (partEnd <= offset) continue;
    if (partStart >= offset + toRead) break;

    const readStart = Math.max(0, offset - partStart);
    const readEnd = Math.min(partSize, offset + toRead - partStart);
    const chunkLen = readEnd - readStart;

    const fd = fs.openSync(partPath, 'r');
    try {
      let localRead = 0;
      while (localRead < chunkLen) {
        const n = fs.readSync(fd, out, written + localRead, chunkLen - localRead, readStart + localRead);
        if (n <= 0) break;
        localRead += n;
      }
      written += localRead;
    } finally {
      fs.closeSync(fd);
    }
  }

  return written === out.length ? out : out.subarray(0, written);
}

function streamExePartsToResponse(
  res: express.Response,
  manifest: ExePartsManifest,
  downloadFileName: string
): void {
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Disposition', `attachment; filename="${downloadFileName}"`);
  res.setHeader('Content-Length', String(manifest.sizeBytes));
  res.setHeader('Accept-Ranges', 'none');

  let idx = 0;
  const pipeNext = () => {
    if (res.writableEnded || res.destroyed) return;
    if (idx >= manifest.parts.length) {
      res.end();
      return;
    }
    const partPath = path.join(EXE_PARTS_DIR, manifest.parts[idx]);
    idx += 1;
    const stream = fs.createReadStream(partPath);
    stream.on('error', () => {
      if (!res.headersSent) {
        res.status(500).json({ error: 'Failed reading packaged binary chunk.' });
      } else {
        res.destroy();
      }
    });
    stream.on('end', pipeNext);
    stream.pipe(res, { end: false });
  };

  pipeNext();
}

const fileSha256Cache = new Map<string, { sig: string; sha256: string }>();
function getFileSha256Cached(filePath: string): string | undefined {
  try {
    const st = fs.statSync(filePath);
    const sig = `${st.size}:${st.mtimeMs}`;
    const cached = fileSha256Cache.get(filePath);
    if (cached && cached.sig === sig) return cached.sha256;
    const h = crypto.createHash('sha256');
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.allocUnsafe(64 * 1024);
    try {
      let n = 0;
      while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
        h.update(buf.subarray(0, n));
      }
    } finally {
      fs.closeSync(fd);
    }
    const sha256 = h.digest('hex');
    fileSha256Cache.set(filePath, { sig, sha256 });
    return sha256;
  } catch {
    return undefined;
  }
}

function resolveWindowsExePath(kind: 'installer' | 'portable'): string {
  const names =
    kind === 'portable'
      ? [`Aether-${PC_VERSION}-portable.exe`, `Aether-${PC_VERSION}-Installer.exe`]
      : [`Aether-${PC_VERSION}-Installer.exe`, `Aether-${PC_VERSION}-portable.exe`];
  const dirs = [
    path.resolve(resolvedDirname, 'desktop-native', 'release'),
    path.resolve(resolvedDirname, 'Aether', 'releases'),
    path.resolve(resolvedDirname, 'desktop', 'release'),
    path.resolve(resolvedDirname, 'web', 'releases'),
  ];
  for (const name of names) {
    for (const dir of dirs) {
      const candidate = path.join(dir, name);
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }
  }
  return kind === 'portable' ? WINDOWS_PORTABLE_EXE_PATH : WINDOWS_INSTALLER_EXE_PATH;
}

app.get('/api/desktop/exe-info', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  try {
    const installerPath = resolveWindowsExePath('installer');
    const portablePath = resolveWindowsExePath('portable');
    const hasInstallerDirect = fs.existsSync(installerPath);
    const hasPortableDirect = fs.existsSync(portablePath);
    const partsManifest = !hasInstallerDirect || !hasPortableDirect ? loadExePartsManifest() : null;
    const hasInstaller = hasInstallerDirect || Boolean(partsManifest);
    const hasPortable = hasPortableDirect || Boolean(partsManifest);
    const androidApkPath = resolveAndroidApkPath();
    const hasAndroid = fs.existsSync(androidApkPath);
    const installerSize = hasInstallerDirect
      ? fs.statSync(installerPath).size
      : partsManifest?.sizeBytes;
    const portableSize = hasPortableDirect
      ? fs.statSync(portablePath).size
      : partsManifest?.sizeBytes;
    const installerSha256 = hasInstallerDirect
      ? getFileSha256Cached(installerPath)
      : partsManifest?.sha256;
    const portableSha256 = hasPortableDirect
      ? getFileSha256Cached(portablePath)
      : partsManifest?.sha256;
    const androidStat = hasAndroid ? fs.statSync(androidApkPath) : null;

    res.json({
      available: hasInstaller || hasPortable || hasAndroid,
      pcVersion: PC_VERSION,
      androidVersion: ANDROID_VERSION,
      webVersion: WEB_VERSION,
      fileName: hasInstaller ? `Aether-${PC_VERSION}-Installer.exe` : undefined,
      sizeBytes: installerSize ?? portableSize,
      installerAvailable: hasInstaller,
      installerFileName: `Aether-${PC_VERSION}-Installer.exe`,
      installerSizeBytes: installerSize,
      installerSha256,
      portableAvailable: hasPortable,
      portableFileName: `Aether-${PC_VERSION}-portable.exe`,
      portableSizeBytes: portableSize,
      portableSha256,
      androidAvailable: hasAndroid,
      androidFileName: hasAndroid ? path.basename(androidApkPath) : `Aether-${ANDROID_VERSION}.apk`,
      androidSizeBytes: androidStat?.size,
    });
    return;
  } catch {
    // Ignore stat errors
  }
  res.json({ available: false, pcVersion: PC_VERSION, androidVersion: ANDROID_VERSION, webVersion: WEB_VERSION });
});

function resolveDesktopExeTarget(kind: string): string {
  const normalized = kind.toLowerCase();
  if (normalized === 'android') {
    return resolveAndroidApkPath();
  }
  if (normalized === 'portable') {
    return resolveWindowsExePath('portable');
  }
  return resolveWindowsExePath('installer');
}

app.get('/api/desktop/chunk', (req, res) => {
  const kind = String(req.query.type || 'installer').toLowerCase();
  const isAndroid = kind === 'android';
  const target = resolveDesktopExeTarget(kind);
  const directExists = fs.existsSync(target);
  const partsManifest = !isAndroid && !directExists ? loadExePartsManifest() : null;

  if (!directExists && !partsManifest) {
    res.status(404).json({
      error: isAndroid
        ? 'Android .apk has not been packaged yet.'
        : 'Windows .exe has not been packaged yet.',
    });
    return;
  }

  const totalSize = directExists ? fs.statSync(target).size : partsManifest!.sizeBytes;
  const rawOffset = Number(req.query.offset ?? 0);
  const rawLength = Number(req.query.length ?? 2 * 1024 * 1024);

  const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;
  const maxChunk = 4 * 1024 * 1024;
  const length =
    Number.isFinite(rawLength) && rawLength > 0
      ? Math.min(Math.floor(rawLength), maxChunk)
      : 2 * 1024 * 1024;

  if (offset >= totalSize) {
    res.status(416).json({ error: 'Offset exceeds file size', totalSize });
    return;
  }

  let payload: Buffer;
  if (directExists) {
    const toRead = Math.min(length, totalSize - offset);
    const buf = Buffer.allocUnsafe(toRead);
    const fd = fs.openSync(target, 'r');
    let bytesRead = 0;
    try {
      while (bytesRead < toRead) {
        const n = fs.readSync(fd, buf, bytesRead, toRead - bytesRead, offset + bytesRead);
        if (n <= 0) break;
        bytesRead += n;
      }
    } finally {
      fs.closeSync(fd);
    }
    payload = bytesRead === buf.length ? buf : buf.subarray(0, bytesRead);
  } else {
    payload = readRangeFromExeParts(partsManifest!, offset, length);
  }

  const downloadName = isAndroid
    ? path.basename(target)
    : kind === 'portable'
      ? `Aether-${PC_VERSION}-portable.exe`
      : `Aether-${PC_VERSION}-Installer.exe`;

  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Total-Size', String(totalSize));
  res.setHeader('X-Chunk-Offset', String(offset));
  res.setHeader('X-Chunk-Length', String(payload.length));
  res.setHeader('X-File-Name', downloadName);
  res.status(200).send(payload);
});

app.get('/api/desktop/download', (req, res) => {
  const kind = String(req.query.type || 'installer').toLowerCase();
  const isAndroid = kind === 'android';
  const target = resolveDesktopExeTarget(kind);

  if (fs.existsSync(target)) {
    if (isAndroid) {
      res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    }
    const downloadName = isAndroid
      ? path.basename(target)
      : kind === 'portable'
        ? `Aether-${PC_VERSION}-portable.exe`
        : `Aether-${PC_VERSION}-Installer.exe`;
    res.setHeader('Cache-Control', 'no-store');
    res.download(target, downloadName);
    return;
  }

  if (!isAndroid) {
    const partsManifest = loadExePartsManifest();
    if (partsManifest) {
      const downloadName =
        kind === 'portable'
          ? `Aether-${PC_VERSION}-portable.exe`
          : `Aether-${PC_VERSION}-Installer.exe`;
      streamExePartsToResponse(res, partsManifest, downloadName);
      return;
    }
  }

  res.status(404).json({
    error: isAndroid
      ? 'Android .apk has not been packaged yet. Run "bash android/build-apk.sh" first.'
      : 'Windows .exe has not been packaged yet. Run "npm --prefix desktop run dist:win" first.',
  });
});

app.get('/releases/:fileName', (req, res, next) => {
  const fileName = path.basename(String(req.params.fileName || ''));
  if (!/^Aether-[\w.-]+-(Installer|portable)\.exe$/i.test(fileName)) {
    next();
    return;
  }
  const kind = fileName.toLowerCase().includes('portable') ? 'portable' : 'installer';
  const directPath = resolveWindowsExePath(kind);
  if (fs.existsSync(directPath)) {
    res.setHeader('Cache-Control', 'no-store');
    res.download(directPath, fileName);
    return;
  }
  const partsManifest = loadExePartsManifest();
  if (partsManifest) {
    streamExePartsToResponse(res, partsManifest, fileName);
    return;
  }
  next();
});

app.use(
  '/releases',
  express.static(path.resolve(resolvedDirname, 'web', 'releases'), {
    setHeaders: (res, filePath) => {
      if (filePath.toLowerCase().endsWith('.apk')) {
        res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      }
      res.setHeader('Cache-Control', 'no-store');
    },
  })
);
app.use(
  '/releases',
  express.static(path.resolve(resolvedDirname, 'android', 'release'), {
    setHeaders: (res, filePath) => {
      if (filePath.toLowerCase().endsWith('.apk')) {
        res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      }
      res.setHeader('Cache-Control', 'no-store');
    },
  })
);

// Serve Aether Notes website, compiled web app, and releases on the live server
const aetherNotesStaticDir = path.resolve(resolvedDirname, 'Aether Notes');
const aetherNotesExePartsDir = path.resolve(
  resolvedDirname,
  'notes-app',
  'desktop',
  'release',
  'exe-parts'
);
const aetherNotesApkPath = path.resolve(
  aetherNotesStaticDir,
  'releases',
  'Aether-Notes-0.2.000.apk'
);

interface NotesExePartsManifest {
  fileName: string;
  sizeBytes: number;
  partSize: number;
  parts: string[];
  sha256?: string;
}

function loadNotesExePartsManifest(): NotesExePartsManifest | null {
  try {
    const manifestPath = path.join(aetherNotesExePartsDir, 'manifest.json');
    if (!fs.existsSync(manifestPath)) return null;
    const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Partial<NotesExePartsManifest> & {
      totalBytes?: number;
    };
    const sizeBytes = raw.sizeBytes ?? raw.totalBytes;
    if (!Array.isArray(raw.parts) || raw.parts.length === 0 || !sizeBytes) return null;
    return {
      fileName: raw.fileName || 'Aether-Notes-0.2.000-Installer.exe',
      sizeBytes,
      partSize: raw.partSize || 20 * 1024 * 1024,
      parts: raw.parts,
      sha256: raw.sha256,
    };
  } catch {
    return null;
  }
}

function readRangeFromDirParts(
  dir: string,
  manifest: NotesExePartsManifest,
  offset: number,
  length: number
): Buffer {
  const end = Math.min(offset + length, manifest.sizeBytes);
  const out = Buffer.allocUnsafe(Math.max(0, end - offset));
  let written = 0;
  let cursor = offset;

  while (cursor < end) {
    const partIndex = Math.floor(cursor / manifest.partSize);
    const partOffset = cursor - partIndex * manifest.partSize;
    const partName = manifest.parts[partIndex];
    if (!partName) break;
    const partPath = path.join(dir, path.basename(partName));
    if (!fs.existsSync(partPath)) break;
    const partStat = fs.statSync(partPath);
    const toRead = Math.min(end - cursor, partStat.size - partOffset);
    if (toRead <= 0) break;
    const fd = fs.openSync(partPath, 'r');
    try {
      const n = fs.readSync(fd, out, written, toRead, partOffset);
      if (n <= 0) break;
      written += n;
      cursor += n;
    } finally {
      fs.closeSync(fd);
    }
  }

  return written === out.length ? out : out.subarray(0, written);
}

function resolveNotesExePath(kind: 'installer' | 'portable'): string {
  const fileName =
    kind === 'portable'
      ? 'Aether-Notes-0.2.000-portable.exe'
      : 'Aether-Notes-0.2.000-Installer.exe';
  const candidates = [
    path.resolve(resolvedDirname, 'notes-app', 'windows-native', 'release', fileName),
    path.join(aetherNotesStaticDir, 'releases', fileName),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return candidates[1];
}

app.get('/api/notes/exe-info', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const directInstaller = resolveNotesExePath('installer');
  const directPortable = resolveNotesExePath('portable');
  const hasInstallerDirect = fs.existsSync(directInstaller);
  const hasPortableDirect = fs.existsSync(directPortable);
  const manifest = !hasInstallerDirect || !hasPortableDirect ? loadNotesExePartsManifest() : null;
  const hasApk = fs.existsSync(aetherNotesApkPath);
  const apkSize = hasApk ? fs.statSync(aetherNotesApkPath).size : undefined;
  const installerSize = hasInstallerDirect ? fs.statSync(directInstaller).size : manifest?.sizeBytes;
  const portableSize = hasPortableDirect ? fs.statSync(directPortable).size : manifest?.sizeBytes;
  const installerSha256 = hasInstallerDirect
    ? getFileSha256Cached(directInstaller)
    : manifest?.sha256;
  const portableSha256 = hasPortableDirect
    ? getFileSha256Cached(directPortable)
    : manifest?.sha256;

  res.json({
    available: Boolean(installerSize || portableSize || apkSize),
    version: '0.2.000',
    installerAvailable: Boolean(installerSize),
    installerFileName: 'Aether-Notes-0.2.000-Installer.exe',
    installerSizeBytes: installerSize,
    installerSha256,
    portableAvailable: Boolean(portableSize),
    portableFileName: 'Aether-Notes-0.2.000-portable.exe',
    portableSizeBytes: portableSize,
    portableSha256,
    androidAvailable: hasApk,
    androidFileName: 'Aether-Notes-0.2.000.apk',
    androidSizeBytes: apkSize,
  });
});

app.get('/api/notes/chunk', (req, res) => {
  const kind = String(req.query.type || 'installer').toLowerCase();
  const isAndroid = kind === 'android';
  const directPath = isAndroid
    ? aetherNotesApkPath
    : resolveNotesExePath(kind === 'portable' ? 'portable' : 'installer');
  const directExists = fs.existsSync(directPath);
  const manifest = !isAndroid && !directExists ? loadNotesExePartsManifest() : null;

  if (!directExists && !manifest) {
    res.status(404).json({ error: 'Aether Notes binary not found on server.' });
    return;
  }

  const totalSize = directExists ? fs.statSync(directPath).size : manifest!.sizeBytes;
  const rawOffset = Number(req.query.offset ?? 0);
  const rawLength = Number(req.query.length ?? 2 * 1024 * 1024);
  const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;
  const length =
    Number.isFinite(rawLength) && rawLength > 0
      ? Math.min(Math.floor(rawLength), 4 * 1024 * 1024)
      : 2 * 1024 * 1024;

  if (offset >= totalSize) {
    res.status(416).json({ error: 'Offset exceeds file size', totalSize });
    return;
  }

  let payload: Buffer;
  if (directExists) {
    const toRead = Math.min(length, totalSize - offset);
    const buf = Buffer.allocUnsafe(toRead);
    const fd = fs.openSync(directPath, 'r');
    let bytesRead = 0;
    try {
      while (bytesRead < toRead) {
        const n = fs.readSync(fd, buf, bytesRead, toRead - bytesRead, offset + bytesRead);
        if (n <= 0) break;
        bytesRead += n;
      }
    } finally {
      fs.closeSync(fd);
    }
    payload = bytesRead === buf.length ? buf : buf.subarray(0, bytesRead);
  } else {
    payload = readRangeFromDirParts(aetherNotesExePartsDir, manifest!, offset, length);
  }

  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Total-Size', String(totalSize));
  res.setHeader('X-Chunk-Offset', String(offset));
  res.setHeader('X-Chunk-Length', String(payload.length));
  res.status(200).send(payload);
});

app.use('/aether-notes', (req, res, next) => {
  if (req.originalUrl === '/aether-notes') {
    res.redirect(301, '/aether-notes/');
    return;
  }
  next();
});

app.get('/aether-notes/releases/:fileName', (req, res, next) => {
  const fileName = path.basename(String(req.params.fileName || ''));
  if (!/^Aether-Notes-[\w.-]+-(Installer|portable)\.exe$/i.test(fileName)) {
    next();
    return;
  }
  const directPath = path.join(aetherNotesStaticDir, 'releases', fileName);
  if (fs.existsSync(directPath)) {
    res.setHeader('Cache-Control', 'no-store');
    res.download(directPath, fileName);
    return;
  }
  const manifest = loadNotesExePartsManifest();
  if (manifest) {
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Length', String(manifest.sizeBytes));
    const sendNext = (idx: number) => {
      if (idx >= manifest.parts.length || res.destroyed) {
        res.end();
        return;
      }
      const partPath = path.join(aetherNotesExePartsDir, path.basename(manifest.parts[idx]));
      if (!fs.existsSync(partPath)) {
        res.end();
        return;
      }
      const rs = fs.createReadStream(partPath);
      rs.on('error', () => res.end());
      rs.on('end', () => sendNext(idx + 1));
      rs.pipe(res, { end: false });
    };
    sendNext(0);
    return;
  }
  next();
});

app.use(
  '/aether-notes',
  express.static(aetherNotesStaticDir, {
    index: 'index.html',
    setHeaders: (res, filePath) => {
      if (filePath.toLowerCase().endsWith('.apk')) {
        res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      }
      res.setHeader('Cache-Control', 'no-store');
    },
  })
);

app.get('/Aether%20Notes/*', (_req, res) => {
  res.redirect(302, '/aether-notes/');
});

app.use('/Aether', (req, res, next) => {
  if (req.originalUrl === '/Aether') {
    res.redirect(301, '/Aether/');
    return;
  }
  next();
});

app.use(
  '/Aether',
  express.static(path.resolve(resolvedDirname, 'Aether'), {
    index: 'index.html',
    setHeaders: (res) => {
      res.setHeader('Cache-Control', 'no-store');
    },
  })
);

function startPairLanBridge() {
  if (process.env.RELAYPC_LOCAL_PC !== 'true') {
    return;
  }

  const pairApp = express();
  pairApp.use(express.json({ limit: '1mb' }));

  pairApp.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Bridge-Token');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    const provided = String(req.headers['x-bridge-token'] || '');
    if (!safeTokenEquals(provided, pairConfig.token)) {
      res.status(401).json({ ok: false, error: 'Invalid or expired pairing token.' });
      return;
    }
    next();
  });

  pairApp.get('/health', async (_req, res) => {
    try {
      const media = await queryOsMediaState();
      res.json({
        ok: true,
        pcName: os.hostname() || 'Windows PC',
        platform: os.platform(),
        version: PC_VERSION,
        apps: pairConfig.apps.filter((a) => a.enabled),
        media,
      });
    } catch {
      res.json({
        ok: true,
        pcName: os.hostname() || 'Windows PC',
        platform: os.platform(),
        version: PC_VERSION,
        apps: pairConfig.apps.filter((a) => a.enabled),
      });
    }
  });

  pairApp.get('/apps', (_req, res) => {
    res.json({
      ok: true,
      apps: pairConfig.apps.filter((a) => a.enabled),
    });
  });

  pairApp.post('/execute', async (req, res) => {
    try {
      const { kind, target, appName } = (req.body || {}) as {
        kind?: string;
        target?: string;
        appName?: string;
      };

      if (kind === 'open_app') {
        const lookup = String(appName || target || '').trim().toLowerCase();
        if (!lookup) {
          res.status(400).json({ ok: false, error: 'Missing application name.' });
          return;
        }
        const matched = pairConfig.apps.find((a) => {
          if (!a.enabled) return false;
          if (a.name.toLowerCase() === lookup) return true;
          if (a.target.toLowerCase() === lookup) return true;
          return (a.aliases || []).some((al) => al.trim().toLowerCase() === lookup);
        });
        if (!matched) {
          res.status(403).json({
            ok: false,
            error: `"${appName || target}" is not in the enabled Approved Apps list on your PC.`,
          });
          return;
        }
        const message = await runOsOpenApp(matched.target);
        res.json({ ok: true, message });
        return;
      }

      if (kind === 'pause_music' || kind === 'unpause_music' || kind === 'toggle_music') {
        const result = await controlOsMusic(kind);
        res.json({ ok: true, message: result.message, media: result.media });
        return;
      }

      res.status(400).json({ ok: false, error: 'Unsupported remote command kind.' });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Remote PC command failed.',
      });
    }
  });

  const bridgeServer = pairApp.listen(PAIR_BRIDGE_PORT, '0.0.0.0', () => {
    pairBridgeListening = true;
    console.log(`Aether LAN phone bridge listening on http://0.0.0.0:${PAIR_BRIDGE_PORT}`);
  });
  bridgeServer.on('error', (err: NodeJS.ErrnoException) => {
    pairBridgeListening = false;
    if (err.code === 'EADDRINUSE') {
      console.warn(`Aether LAN bridge port ${PAIR_BRIDGE_PORT} already in use.`);
    } else {
      console.warn(`Aether LAN bridge error: ${err.message}`);
    }
  });
}

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = process.env.AETHER_DIST_DIR
      ? path.resolve(process.env.AETHER_DIST_DIR)
      : path.resolve(resolvedDirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  const bindHost = process.env.AETHER_LOCALHOST_ONLY === 'true' ? '127.0.0.1' : '0.0.0.0';
  app.listen(PORT, bindHost, () => {
    console.log(`Aether server listening on http://${bindHost}:${PORT}`);
  });
  startPairLanBridge();
}

startServer();
