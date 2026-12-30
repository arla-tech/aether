import type { ApprovedApp, PcState, ProviderProfile, SystemPermissions } from '../types';

export function generateRandomToken(): string {
  const bytes = new Uint8Array(24);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export const DEFAULT_PROVIDERS: ProviderProfile[] = [
  {
    id: 'prov-gemini',
    name: 'Google Gemini',
    providerType: 'gemini',
    apiKey: '',
    baseUrl: 'https://generativelanguage.googleapis.com',
    models: ['gemini-4-hydrogen', 'gemini-4-neon', 'gemini-3.5-flash-lite'],
    enabled: true,
    useWorkspaceKey: false,
  },
  {
    id: 'prov-openai',
    name: 'OpenAI',
    providerType: 'openai',
    apiKey: '',
    baseUrl: 'https://api.openai.com/v1',
    models: ['gpt-4o', 'gpt-4o-mini', 'gpt-4.1', 'o3-mini'],
    enabled: true,
  },
  {
    id: 'prov-anthropic',
    name: 'Anthropic Claude',
    providerType: 'anthropic',
    apiKey: '',
    baseUrl: 'https://api.anthropic.com/v1',
    models: ['claude-sonnet-4-5', 'claude-3-7-sonnet-latest', 'claude-3-5-haiku-latest'],
    enabled: true,
  },
  {
    id: 'prov-openrouter',
    name: 'OpenRouter',
    providerType: 'openrouter',
    apiKey: '',
    baseUrl: 'https://openrouter.ai/api/v1',
    models: ['anthropic/claude-3.5-sonnet', 'openai/gpt-4o', 'meta-llama/llama-3.3-70b-instruct'],
    enabled: true,
  },
  {
    id: 'prov-groq',
    name: 'Groq',
    providerType: 'groq',
    apiKey: '',
    baseUrl: 'https://api.groq.com/openai/v1',
    models: ['llama-3.3-70b-versatile', 'mixtral-8x7b-32768'],
    enabled: true,
  },
  {
    id: 'prov-deepseek',
    name: 'DeepSeek',
    providerType: 'deepseek',
    apiKey: '',
    baseUrl: 'https://api.deepseek.com/v1',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    enabled: true,
  },
  {
    id: 'prov-ollama',
    name: 'Ollama (Local PC)',
    providerType: 'ollama',
    apiKey: '',
    baseUrl: 'http://127.0.0.1:11434/v1',
    models: ['llama3.2', 'qwen2.5:14b', 'mistral'],
    enabled: true,
  },
];

export const DEFAULT_APPROVED_APPS: ApprovedApp[] = [];

export const DEFAULT_PERMISSIONS: SystemPermissions = {
  allowOpenApp: true,
  allowMusic: true,
  allowVpn: true,
  requireConfirmation: false,
  alwaysWaitingMode: false,
  wakeWordOnly: false,
  bridgeMode: 'sandbox',
  bridgeUrl: 'http://127.0.0.1:47821',
  bridgeToken: generateRandomToken(),
  vpnBackend: 'happ',
  vpnProfileName: 'Happ',
  vpnAppPath: '',
};

export const INITIAL_PC_STATE: PcState = {
  musicPlaying: false,
  mediaStatus: 'none',
  currentTrack: 'No active media session',
  vpnConnected: false,
  vpnProfile: 'Happ',
  runningApps: [],
  bridgeConnected: false,
  liveHardwareSynced: false,
};
