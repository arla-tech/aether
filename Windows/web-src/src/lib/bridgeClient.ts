import type { CommandKind, SystemPermissions } from '../types';

export interface MediaTelemetry {
  available: boolean;
  isPlaying: boolean;
  status: 'playing' | 'paused' | 'stopped' | 'none';
  title: string;
  artist?: string;
  player?: string;
}

export interface VpnTelemetry {
  connected: boolean;
  detail: string;
}

function isPrivateLanHost(hostname: string): boolean {
  if (hostname === '127.0.0.1' || hostname === 'localhost') return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(hostname)) return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname)) return true;
  const m = hostname.match(/^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (m) {
    const second = Number(m[1]);
    return second >= 16 && second <= 31;
  }
  return false;
}

function validateBridgeUrl(bridgeUrl: string, allowLan = false): string {
  let parsed: URL;
  try {
    parsed = new URL(bridgeUrl.trim());
  } catch {
    throw new Error('Invalid PC Bridge URL.');
  }
  if (parsed.protocol !== 'http:') {
    throw new Error('PC Bridge must use http:// on your local network.');
  }
  if (allowLan) {
    if (!isPrivateLanHost(parsed.hostname)) {
      throw new Error('Remote PC pairing is restricted to local Wi-Fi/LAN IP addresses.');
    }
  } else if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') {
    throw new Error('Local PC Bridge is restricted to 127.0.0.1 or localhost for safety.');
  }
  return parsed.toString().replace(/\/+$/, '');
}

export async function pingPairedPc(
  host: string,
  token: string
): Promise<{
  connected: boolean;
  pcName?: string;
  platform?: string;
  version?: string;
  apps?: Array<{ id: string; name: string; target: string; aliases: string[]; enabled: boolean }>;
  media?: MediaTelemetry;
  vpn?: VpnTelemetry;
  error?: string;
}> {
  try {
    const base = validateBridgeUrl(host, true);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const response = await fetch(`${base}/health`, {
      method: 'GET',
      headers: { 'X-Bridge-Token': token },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!response.ok) {
      return {
        connected: false,
        error:
          response.status === 401
            ? 'Pairing token expired or rejected. Scan a fresh QR code from your PC.'
            : `PC returned HTTP ${response.status}.`,
      };
    }
    const data = (await response.json()) as {
      ok?: boolean;
      pcName?: string;
      platform?: string;
      version?: string;
      apps?: Array<{ id: string; name: string; target: string; aliases: string[]; enabled: boolean }>;
      media?: MediaTelemetry;
      vpn?: VpnTelemetry;
    };
    return {
      connected: Boolean(data.ok),
      pcName: data.pcName,
      platform: data.platform,
      version: data.version,
      apps: Array.isArray(data.apps) ? data.apps : [],
      media: data.media,
      vpn: data.vpn,
    };
  } catch (err) {
    return {
      connected: false,
      error:
        err instanceof Error
          ? err.message
          : 'Could not reach PC over Wi-Fi. Make sure both devices are on the same network.',
    };
  }
}

export async function executeOnPairedPc(
  host: string,
  token: string,
  payload: { kind: CommandKind; target?: string; appName?: string }
): Promise<{
  ok: boolean;
  detail: string;
  media?: MediaTelemetry;
  vpn?: VpnTelemetry;
}> {
  const base = validateBridgeUrl(host, true);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6500);
  try {
    const response = await fetch(`${base}/execute`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Bridge-Token': token,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timer);
    const data = (await response.json().catch(() => ({}))) as {
      ok?: boolean;
      message?: string;
      error?: string;
      media?: MediaTelemetry;
      vpn?: VpnTelemetry;
    };
    if (!response.ok || !data.ok) {
      return {
        ok: false,
        detail: data.error || data.message || `Paired PC returned status ${response.status}.`,
      };
    }
    return {
      ok: true,
      detail: data.message || 'Executed on paired PC.',
      media: data.media,
      vpn: data.vpn,
    };
  } catch (err) {
    clearTimeout(timer);
    return {
      ok: false,
      detail: err instanceof Error ? err.message : 'Paired PC unreachable on Wi-Fi.',
    };
  }
}

export async function checkNativePcStatus(permissions?: SystemPermissions): Promise<{
  nativePcAvailable: boolean;
  platform?: string;
  media?: MediaTelemetry;
  vpn?: VpnTelemetry;
}> {
  try {
    const qs = new URLSearchParams();
    if (permissions?.vpnBackend) qs.set('vpnBackend', permissions.vpnBackend);
    if (permissions?.vpnProfileName) qs.set('vpnProfileName', permissions.vpnProfileName);
    const res = await fetch(`/api/pc/status?${qs.toString()}`);
    if (!res.ok) return { nativePcAvailable: false };
    return (await res.json()) as {
      nativePcAvailable: boolean;
      platform?: string;
      media?: MediaTelemetry;
      vpn?: VpnTelemetry;
    };
  } catch {
    return { nativePcAvailable: false };
  }
}

export async function executeOnNativePc(
  permissions: SystemPermissions,
  payload: {
    kind: CommandKind;
    target?: string;
    appName?: string;
  }
): Promise<{
  ok: boolean;
  detail: string;
  media?: MediaTelemetry;
  vpn?: VpnTelemetry;
}> {
  try {
    const response = await fetch('/api/pc/execute', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: payload.kind,
        target: payload.target,
        appName: payload.appName,
        vpnBackend: permissions.vpnBackend,
        vpnProfileName: permissions.vpnProfileName,
        vpnAppPath: permissions.vpnAppPath,
      }),
    });
    const data = (await response.json().catch(() => ({}))) as {
      ok?: boolean;
      message?: string;
      error?: string;
      media?: MediaTelemetry;
      vpn?: VpnTelemetry;
    };
    if (!response.ok || !data.ok) {
      return {
        ok: false,
        detail: data.error || data.message || `PC execution failed (${response.status}).`,
      };
    }
    return {
      ok: true,
      detail: data.message || 'Executed directly on PC.',
      media: data.media,
      vpn: data.vpn,
    };
  } catch (err) {
    return {
      ok: false,
      detail: err instanceof Error ? err.message : 'Unable to reach local PC backend.',
    };
  }
}

export async function pingLocalBridge(permissions: SystemPermissions): Promise<{
  connected: boolean;
  platform?: string;
  media?: MediaTelemetry;
  vpn?: VpnTelemetry;
  error?: string;
}> {
  try {
    const base = validateBridgeUrl(permissions.bridgeUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);

    const response = await fetch(`${base}/health`, {
      method: 'GET',
      headers: {
        'X-Bridge-Token': permissions.bridgeToken,
      },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!response.ok) {
      return {
        connected: false,
        error:
          response.status === 401
            ? 'Pairing token rejected by local bridge.'
            : `Bridge returned ${response.status}.`,
      };
    }

    const data = (await response.json()) as {
      ok?: boolean;
      platform?: string;
      media?: MediaTelemetry;
      vpn?: VpnTelemetry;
    };
    return {
      connected: Boolean(data.ok),
      platform: data.platform,
      media: data.media,
      vpn: data.vpn,
    };
  } catch (err) {
    return {
      connected: false,
      error: err instanceof Error ? err.message : 'Unable to reach local PC bridge.',
    };
  }
}

export async function executeOnLocalBridge(
  permissions: SystemPermissions,
  payload: {
    kind: CommandKind;
    target?: string;
    appName?: string;
  }
): Promise<{
  ok: boolean;
  detail: string;
  media?: MediaTelemetry;
  vpn?: VpnTelemetry;
}> {
  const base = validateBridgeUrl(permissions.bridgeUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6500);

  try {
    const response = await fetch(`${base}/execute`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Bridge-Token': permissions.bridgeToken,
      },
      body: JSON.stringify({
        kind: payload.kind,
        appName: payload.appName,
        target: payload.target,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    const data = (await response.json().catch(() => ({}))) as {
      ok?: boolean;
      message?: string;
      error?: string;
      media?: MediaTelemetry;
      vpn?: VpnTelemetry;
    };

    if (!response.ok || !data.ok) {
      return {
        ok: false,
        detail: data.error || data.message || `Local bridge returned status ${response.status}.`,
      };
    }

    return {
      ok: true,
      detail: data.message || 'Executed on local PC.',
      media: data.media,
      vpn: data.vpn,
    };
  } catch (err) {
    clearTimeout(timer);
    return {
      ok: false,
      detail: err instanceof Error ? err.message : 'Local bridge unreachable.',
    };
  }
}
