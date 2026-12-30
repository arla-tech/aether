import type {
  ModelMetadata,
  ProviderProfile,
  ProviderType,
  RateLimitSnapshot,
} from '../types';

export interface AiChatPayload {
  provider: ProviderProfile;
  model: string;
  systemInstruction: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
}

export interface InspectResult {
  providerType: ProviderType;
  models: string[];
  modelDetails: Record<string, ModelMetadata>;
  rateLimits?: RateLimitSnapshot;
}

function isLocalHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'http:' &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
    );
  } catch {
    return false;
  }
}

function isStandaloneAndroid(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { AetherAndroid?: unknown }).AetherAndroid)
  );
}

const DIRECT_OPENAI_BASE_URLS: Record<string, string> = {
  openai: 'https://api.openai.com/v1',
  groq: 'https://api.groq.com/openai/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  deepseek: 'https://api.deepseek.com/v1',
};

function parseDirectRateLimits(headers: Headers, source: string): RateLimitSnapshot | undefined {
  const num = (k: string) => {
    const v = headers.get(k);
    if (!v) return undefined;
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  };
  const requestsLimit = num('x-ratelimit-limit-requests') ?? num('anthropic-ratelimit-requests-limit');
  const requestsRemaining =
    num('x-ratelimit-remaining-requests') ?? num('anthropic-ratelimit-requests-remaining');
  const tokensLimit = num('x-ratelimit-limit-tokens') ?? num('anthropic-ratelimit-tokens-limit');
  const tokensRemaining =
    num('x-ratelimit-remaining-tokens') ?? num('anthropic-ratelimit-tokens-remaining');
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
    tokensLimit,
    tokensRemaining,
    updatedAt: new Date().toISOString(),
    source,
  };
}

function inferAndroidCandidates(apiKey: string): ProviderType[] {
  const k = apiKey.trim();
  if (k.startsWith('AIza')) return ['gemini'];
  if (k.startsWith('sk-ant-')) return ['anthropic'];
  if (k.startsWith('sk-or-')) return ['openrouter'];
  if (k.startsWith('gsk_')) return ['groq'];
  if (k.startsWith('sk-proj-')) return ['openai'];
  if (k.startsWith('sk-')) return ['openai', 'deepseek'];
  return ['gemini', 'openai', 'anthropic', 'groq', 'openrouter', 'deepseek'];
}

async function directAndroidInspect(
  providerType: ProviderType,
  apiKey: string,
  baseUrl?: string
): Promise<InspectResult> {
  const key = apiKey.trim();
  if (!key) throw new Error('API key is required.');

  if (providerType === 'gemini') {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?pageSize=100`,
      { headers: { 'x-goog-api-key': key } }
    );
    const data = (await res.json().catch(() => ({}))) as {
      models?: Array<{
        name?: string;
        displayName?: string;
        inputTokenLimit?: number;
        outputTokenLimit?: number;
      }>;
      error?: { message?: string };
    };
    if (!res.ok) throw new Error(data.error?.message || `Gemini check failed (${res.status})`);
    const models: string[] = [];
    const modelDetails: Record<string, ModelMetadata> = {};
    for (const m of data.models || []) {
      const id = (m.name || '').replace(/^models\//, '');
      if (!id) continue;
      models.push(id);
      modelDetails[id] = {
        id,
        displayName: m.displayName || id,
        inputTokenLimit: m.inputTokenLimit,
        outputTokenLimit: m.outputTokenLimit,
        contextWindow: m.inputTokenLimit,
      };
    }
    return {
      providerType: 'gemini',
      models,
      modelDetails,
      rateLimits: {
        tierLabel: 'Gemini API',
        updatedAt: new Date().toISOString(),
        source: 'Direct Android HTTPS',
      },
    };
  }

  if (providerType === 'anthropic') {
    const res = await fetch('https://api.anthropic.com/v1/models', {
      headers: {
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
    });
    const data = (await res.json().catch(() => ({}))) as {
      data?: Array<{ id?: string; display_name?: string }>;
      error?: { message?: string };
    };
    if (!res.ok) throw new Error(data.error?.message || `Anthropic check failed (${res.status})`);
    const models = (data.data || []).map((m) => m.id || '').filter(Boolean);
    const modelDetails: Record<string, ModelMetadata> = {};
    for (const m of data.data || []) {
      if (m.id) modelDetails[m.id] = { id: m.id, displayName: m.display_name || m.id };
    }
    return {
      providerType: 'anthropic',
      models,
      modelDetails,
      rateLimits: parseDirectRateLimits(res.headers, 'Anthropic Headers'),
    };
  }

  const base =
    DIRECT_OPENAI_BASE_URLS[providerType] || (baseUrl || '').trim().replace(/\/+$/, '');
  if (!base) throw new Error('Provider base URL is required.');
  const res = await fetch(`${base}/models`, {
    headers: { Authorization: `Bearer ${key}` },
  });
  const data = (await res.json().catch(() => ({}))) as {
    data?: Array<{ id?: string; context_length?: number }>;
    error?: { message?: string };
  };
  if (!res.ok) throw new Error(data.error?.message || `Provider check failed (${res.status})`);
  const models = (data.data || []).map((m) => m.id || '').filter(Boolean);
  const modelDetails: Record<string, ModelMetadata> = {};
  for (const m of data.data || []) {
    if (m.id) {
      modelDetails[m.id] = { id: m.id, displayName: m.id, contextWindow: m.context_length };
    }
  }
  return {
    providerType,
    models,
    modelDetails,
    rateLimits: parseDirectRateLimits(res.headers, `${providerType} Headers`),
  };
}

async function directAndroidChat(payload: AiChatPayload): Promise<{
  text: string;
  rateLimits?: RateLimitSnapshot;
}> {
  const { provider, model, systemInstruction, messages } = payload;
  const key = provider.apiKey.trim();
  if (!key) throw new Error('Please add an API key in API Keys & Limits.');

  if (provider.providerType === 'gemini') {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': key,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents: messages.map((m) => ({
            role: m.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: m.content }],
          })),
        }),
      }
    );
    const data = (await res.json().catch(() => ({}))) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      error?: { message?: string };
    };
    if (!res.ok) throw new Error(data.error?.message || `Gemini request failed (${res.status})`);
    const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
    return { text };
  }

  if (provider.providerType === 'anthropic') {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model,
        max_tokens: 2048,
        system: systemInstruction,
        messages: messages.map((m) => ({ role: m.role, content: m.content })),
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      content?: Array<{ text?: string }>;
      error?: { message?: string };
    };
    if (!res.ok) throw new Error(data.error?.message || `Anthropic request failed (${res.status})`);
    return {
      text: (data.content || []).map((c) => c.text || '').join(''),
      rateLimits: parseDirectRateLimits(res.headers, 'Anthropic Headers'),
    };
  }

  const base =
    DIRECT_OPENAI_BASE_URLS[provider.providerType] || provider.baseUrl.trim().replace(/\/+$/, '');
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: systemInstruction },
        ...messages.map((m) => ({ role: m.role, content: m.content })),
      ],
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    choices?: Array<{ message?: { content?: string } }>;
    error?: { message?: string };
  };
  if (!res.ok) throw new Error(data.error?.message || `AI request failed (${res.status})`);
  return {
    text: data.choices?.[0]?.message?.content ?? '',
    rateLimits: parseDirectRateLimits(res.headers, `${provider.providerType} Headers`),
  };
}

export async function sendAiChat({
  provider,
  model,
  systemInstruction,
  messages,
}: AiChatPayload): Promise<{ text: string; rateLimits?: RateLimitSnapshot }> {
  if (provider.providerType === 'ollama') {
    const base = provider.baseUrl.trim().replace(/\/+$/, '');
    if (!isLocalHttpUrl(base)) {
      throw new Error(
        'Ollama base URL must be http://127.0.0.1:11434/v1 or http://localhost:11434/v1'
      );
    }

    const openAiMessages = [
      { role: 'system', content: systemInstruction },
      ...messages.map((m) => ({ role: m.role, content: m.content })),
    ];

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (provider.apiKey.trim()) {
      headers['Authorization'] = `Bearer ${provider.apiKey.trim()}`;
    }

    const response = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ model, messages: openAiMessages }),
    });

    const data = (await response.json().catch(() => ({}))) as {
      choices?: Array<{ message?: { content?: string } }>;
      error?: { message?: string };
    };

    if (!response.ok) {
      throw new Error(data.error?.message || `Ollama error (${response.status})`);
    }
    return { text: data.choices?.[0]?.message?.content ?? '' };
  }

  if (isStandaloneAndroid()) {
    return directAndroidChat({ provider, model, systemInstruction, messages });
  }

  const response = await fetch('/api/ai/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      providerType: provider.providerType,
      apiKey: provider.apiKey,
      baseUrl: provider.baseUrl,
      model,
      systemInstruction,
      messages,
      useWorkspaceKey: provider.useWorkspaceKey,
    }),
  });

  const data = (await response.json().catch(() => ({}))) as {
    text?: string;
    rateLimits?: RateLimitSnapshot;
    error?: string;
  };

  if (!response.ok) {
    throw new Error(data.error || `AI request failed (${response.status})`);
  }

  return { text: data.text ?? '', rateLimits: data.rateLimits };
}

export async function inspectProviderModels(provider: ProviderProfile): Promise<InspectResult> {
  if (provider.providerType === 'ollama') {
    const base = provider.baseUrl.trim().replace(/\/+$/, '');
    if (!isLocalHttpUrl(base)) {
      throw new Error('Ollama base URL must target localhost or 127.0.0.1.');
    }
    const response = await fetch(`${base}/models`);
    const data = (await response.json().catch(() => ({}))) as {
      data?: Array<{ id?: string }>;
    };
    if (!response.ok) {
      throw new Error(`Could not connect to local Ollama (${response.status}).`);
    }
    const models = (data.data || []).map((m) => m.id || '').filter(Boolean);
    const modelDetails: Record<string, ModelMetadata> = {};
    for (const id of models) {
      modelDetails[id] = { id, displayName: id, capabilities: ['chat', 'local'] };
    }
    return {
      providerType: 'ollama',
      models,
      modelDetails,
      rateLimits: {
        tierLabel: 'Local Hardware (Unlimited API Requests)',
        updatedAt: new Date().toISOString(),
        source: 'Local Ollama',
      },
    };
  }

  if (isStandaloneAndroid()) {
    return directAndroidInspect(provider.providerType, provider.apiKey, provider.baseUrl);
  }

  const response = await fetch('/api/ai/models', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      providerType: provider.providerType,
      apiKey: provider.apiKey,
      baseUrl: provider.baseUrl,
      useWorkspaceKey: provider.useWorkspaceKey,
    }),
  });

  const data = (await response.json().catch(() => ({}))) as Partial<InspectResult> & {
    error?: string;
  };

  if (!response.ok || !data.models) {
    throw new Error(data.error || `Failed to inspect provider (${response.status})`);
  }

  return {
    providerType: (data.providerType || provider.providerType) as ProviderType,
    models: data.models,
    modelDetails: data.modelDetails || {},
    rateLimits: data.rateLimits,
  };
}

export async function autoDetectApiKey(params: {
  apiKey: string;
  preferredProviderType?: ProviderType;
  baseUrl?: string;
  useWorkspaceKey?: boolean;
}): Promise<InspectResult> {
  if (isStandaloneAndroid()) {
    const candidates = params.preferredProviderType
      ? [params.preferredProviderType]
      : inferAndroidCandidates(params.apiKey);
    let lastError = 'Unable to verify API key.';
    for (const candidate of candidates) {
      try {
        return await directAndroidInspect(candidate, params.apiKey, params.baseUrl);
      } catch (err) {
        lastError = err instanceof Error ? err.message : lastError;
      }
    }
    throw new Error(lastError);
  }

  const response = await fetch('/api/ai/detect', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });

  const data = (await response.json().catch(() => ({}))) as Partial<InspectResult> & {
    error?: string;
  };

  if (!response.ok || !data.models) {
    throw new Error(data.error || `API key detection failed (${response.status})`);
  }

  return {
    providerType: data.providerType as ProviderType,
    models: data.models,
    modelDetails: data.modelDetails || {},
    rateLimits: data.rateLimits,
  };
}

export async function transcribeAudioClip(params: {
  audioBase64: string;
  mimeType: string;
  providerType: ProviderType;
  apiKey: string;
  useWorkspaceKey?: boolean;
}): Promise<string> {
  if (isStandaloneAndroid()) {
    if (params.providerType === 'gemini' && params.apiKey.trim()) {
      const res = await fetch(
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': params.apiKey.trim(),
          },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: 'Transcribe this audio verbatim. Return only the spoken text.' },
                  { inlineData: { mimeType: params.mimeType, data: params.audioBase64 } },
                ],
              },
            ],
          }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        error?: { message?: string };
      };
      if (!res.ok) throw new Error(data.error?.message || `Audio transcription failed (${res.status})`);
      return (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
    }
    throw new Error('On Android APK, use live Speech Recognition or a Gemini API key for voice.');
  }

  const response = await fetch('/api/ai/transcribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });

  const data = (await response.json().catch(() => ({}))) as {
    text?: string;
    error?: string;
  };

  if (!response.ok) {
    throw new Error(data.error || `Audio transcription failed (${response.status}).`);
  }

  return data.text ?? '';
}
