export type ProviderType =
  | 'gemini'
  | 'openai'
  | 'anthropic'
  | 'groq'
  | 'openrouter'
  | 'deepseek'
  | 'ollama'
  | 'custom';

export interface ModelMetadata {
  id: string;
  displayName?: string;
  inputTokenLimit?: number;
  outputTokenLimit?: number;
  contextWindow?: number;
  capabilities?: string[];
}

export interface RateLimitSnapshot {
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

export interface ProviderProfile {
  id: string;
  name: string;
  providerType: ProviderType;
  apiKey: string;
  baseUrl: string;
  models: string[];
  modelDetails?: Record<string, ModelMetadata>;
  rateLimits?: RateLimitSnapshot;
  verificationStatus?: 'idle' | 'checking' | 'valid' | 'invalid';
  verificationError?: string;
  lastVerifiedAt?: string;
  enabled: boolean;
  useWorkspaceKey?: boolean;
}

export interface ApprovedApp {
  id: string;
  name: string;
  target: string;
  aliases: string[];
  enabled: boolean;
}

export type VpnBackend =
  | 'happ'
  | 'v2raytun'
  | 'incy'
  | 'hiddify'
  | 'v2rayn'
  | 'amnezia'
  | 'tailscale'
  | 'wireguard'
  | 'openvpn'
  | 'windows_ras'
  | 'macos_scutil'
  | 'linux_nmcli';

export interface SystemPermissions {
  allowOpenApp: boolean;
  allowMusic: boolean;
  allowVpn: boolean;
  requireConfirmation: boolean;
  alwaysWaitingMode: boolean;
  wakeWordOnly: boolean;
  bridgeMode: 'native_pc' | 'local_bridge' | 'sandbox';
  bridgeUrl: string;
  bridgeToken: string;
  vpnBackend: VpnBackend;
  vpnProfileName: string;
  vpnAppPath: string;
}

export type CommandKind =
  | 'open_app'
  | 'pause_music'
  | 'unpause_music'
  | 'toggle_music'
  | 'vpn_on'
  | 'vpn_off';

export type CommandStatus = 'pending' | 'executed' | 'blocked' | 'denied' | 'error';

export interface ParsedSystemCommand {
  id: string;
  rawToken: string;
  kind: CommandKind;
  arg?: string;
  status: CommandStatus;
  reason?: string;
  executionTarget?: 'native_pc' | 'local_bridge' | 'sandbox';
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  model?: string;
  providerName?: string;
  commands?: ParsedSystemCommand[];
  error?: string;
}

export interface ConversationThread {
  id: string;
  title: string;
  updatedAt: string;
  messages: ChatMessage[];
}

export interface AuditEntry {
  id: string;
  timestamp: string;
  rawCommand: string;
  kind: CommandKind;
  target: string;
  outcome: 'executed' | 'blocked' | 'denied' | 'error';
  mode: 'native_pc' | 'local_bridge' | 'sandbox';
  detail: string;
}

export interface PcState {
  musicPlaying: boolean;
  mediaStatus: 'playing' | 'paused' | 'stopped' | 'none';
  currentTrack: string;
  mediaArtist?: string;
  mediaPlayer?: string;
  vpnConnected: boolean;
  vpnProfile: string;
  vpnDetail?: string;
  runningApps: string[];
  bridgeConnected: boolean;
  bridgePlatform?: string;
  liveHardwareSynced?: boolean;
  lastCheckedAt?: string;
}

export interface PairedPcState {
  connected: boolean;
  host: string;
  token: string;
  pcName: string;
  version?: string;
  platform?: string;
  apps: ApprovedApp[];
  lastSyncedAt?: string;
}

export type SettingsTab = 'general' | 'providers' | 'pc' | 'apps';

export type AppView = 'assistant' | 'settings' | 'website';
