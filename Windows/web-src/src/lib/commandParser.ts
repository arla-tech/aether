import type {
  ApprovedApp,
  CommandKind,
  PairedPcState,
  ParsedSystemCommand,
  PcState,
  SystemPermissions,
} from '../types';
import { APP_VERSIONS, type DeviceType } from './platform';

function describeDevice(
  deviceType: DeviceType,
  osPlatform?: string,
  pairedPc?: PairedPcState | null
): string {
  if (deviceType === 'android') {
    if (pairedPc?.connected) {
      return `Android app (Aether v${APP_VERSIONS.android} — paired over Wi-Fi with PC "${pairedPc.pcName}"; can open approved PC apps and control PC music through the PC app, plus Send to Notes export).`;
    }
    return `Android app (Aether v${APP_VERSIONS.android} — text chat, floating overlay bar, Send to Notes export, and optional PC QR pairing; no Voice-to-Text or Always Waiting).`;
  }
  if (deviceType === 'pc') {
    const osLabel =
      osPlatform === 'darwin'
        ? 'macOS PC'
        : osPlatform === 'linux'
          ? 'Linux PC'
          : 'Windows PC';
    return `${osLabel} desktop app (Aether v${APP_VERSIONS.pc} — full desktop shell with Voice-to-Text, Always Waiting top bar, Phone QR pairing, and allowlisted PC controls).`;
  }
  return `Web browser version (Aether Web v${APP_VERSIONS.web} — clean browser AI chat with optional voice dictation; no PC control or floating bar).`;
}

export function buildSystemInstruction(
  apps: ApprovedApp[],
  permissions: SystemPermissions,
  pcState?: PcState,
  deviceType: DeviceType = 'web',
  osPlatform?: string,
  pairedPc?: PairedPcState | null
): string {
  if (deviceType === 'web') {
    const deviceLine = `Current Device: ${describeDevice(deviceType, osPlatform, pairedPc)}`;
    return [
      'You are Aether, an intelligent, versatile AI assistant with full conversational, coding, writing, and analytical capabilities.',
      deviceLine,
      'You have NO PC control, NO app launching, NO music control, NO VPN control, NO arbitrary shell access, and NO file-system access on the Web version.',
      '',
      'Strict Rules:',
      '- Answer general questions, coding, research, and creative tasks naturally with full capability.',
      '- Never emit any {{...}} control commands.',
      '- Keep responses clear, concise, and helpful.',
    ].join('\n');
  }

  const isAndroidPaired = deviceType === 'android' && Boolean(pairedPc?.connected);
  const canOpenApps = deviceType === 'pc' || isAndroidPaired;
  const effectiveApps = isAndroidPaired ? pairedPc?.apps || [] : apps;
  const enabledApps = effectiveApps.filter((a) => a.enabled);
  const capabilities: string[] = [];

  if (canOpenApps) {
    if (isAndroidPaired || permissions.allowOpenApp) {
      const appList =
        enabledApps.length > 0
          ? enabledApps.map((a) => `"${a.name}"`).join(', ')
          : 'None currently approved on PC';
      capabilities.push(
        `1. Open an approved application on ${isAndroidPaired ? `the paired PC ("${pairedPc?.pcName}")` : 'this PC'} ONLY from this exact list: [${appList}].\n` +
          `   Command format: {{OPEN_APP (Exact App Name)}}\n` +
          `   Example: {{OPEN_APP (App Name)}}`
      );
    } else {
      capabilities.push('1. Opening applications is currently DISABLED by the user.');
    }
  }

  if (deviceType !== 'android' || isAndroidPaired) {
    const musicIndex = canOpenApps ? '2' : '1';
    if (isAndroidPaired || permissions.allowMusic) {
      capabilities.push(
        `${musicIndex}. Pause or unpause ${isAndroidPaired ? 'the paired PC\'s' : 'PC'} music playback:\n` +
          `   Pause music: {{PAUSE_MUSIC}}\n` +
          `   Unpause / resume music: {{UNPAUSE_MUSIC}}`
      );
    } else {
      capabilities.push(`${musicIndex}. Music playback control is currently DISABLED by the user.`);
    }

    if (deviceType !== 'android') {
      const vpnIndex = canOpenApps ? '3' : '2';
      if (permissions.allowVpn) {
        capabilities.push(
          `${vpnIndex}. Turn PC VPN on or off (client: "${permissions.vpnBackend}", profile: "${permissions.vpnProfileName || 'Default'}", works when desktop/bridge is connected):\n` +
            `   Turn VPN on: {{VPN_ON}}\n` +
            `   Turn VPN off: {{VPN_OFF}}`
        );
      } else {
        capabilities.push(`${vpnIndex}. VPN control is currently DISABLED by the user.`);
      }
    }
  }

  const liveContextLines: string[] = [];
  if (pcState && (deviceType !== 'android' || isAndroidPaired)) {
    const musicSummary =
      pcState.mediaStatus === 'playing'
        ? `PLAYING ("${pcState.currentTrack}"${pcState.mediaArtist ? ` by ${pcState.mediaArtist}` : ''}${pcState.mediaPlayer ? ` on ${pcState.mediaPlayer}` : ''})`
        : pcState.mediaStatus === 'paused'
          ? `PAUSED ("${pcState.currentTrack}"${pcState.mediaPlayer ? ` on ${pcState.mediaPlayer}` : ''})`
          : 'No active media playing';

    liveContextLines.push(
      `Live PC State (${pcState.liveHardwareSynced || isAndroidPaired ? 'real PC telemetry' : 'sandbox state'}):`,
      `- Music playback: ${musicSummary}`
    );
    if (deviceType !== 'android') {
      liveContextLines.push(
        `- VPN status (${permissions.vpnBackend}): ${pcState.vpnConnected ? 'CONNECTED' : 'DISCONNECTED'}${pcState.vpnDetail ? ` (${pcState.vpnDetail})` : ''}`
      );
    }
  }

  const deviceLine = `Current Device: ${describeDevice(deviceType, osPlatform, pairedPc)}`;

  return [
    'You are Aether, an intelligent, versatile AI assistant with full conversational, coding, writing, and analytical capabilities.',
    deviceLine,
    'You have NO arbitrary shell access and NO file-system access.',
    ...(capabilities.length > 0
      ? [
          'When the user asks to perform one of the supported actions below, include the exact control token in your response:',
          '',
          ...capabilities,
        ]
      : [
          'Device control commands are currently unavailable on this Android device. Ask the user to pair with their PC via QR code (Menu → Pair PC) to open approved PC apps or control PC music.',
        ]),
    ...(liveContextLines.length > 0 ? ['', ...liveContextLines] : []),
    '',
    'Strict Rules:',
    '- Answer general questions, coding, research, and creative tasks naturally with full capability.',
    '- Tailor tips, shortcuts, and explanations to the Current Device above.',
    '- Never invent new {{...}} commands outside the ones listed above.',
    canOpenApps
      ? '- Never emit {{OPEN_APP (...)}} for any application not in the approved list. If asked to open an unapproved app, politely explain it is not on their Approved Apps list.'
      : '- Opening apps is NOT supported on this device unless paired to a PC. Never emit {{OPEN_APP (...)}}.',
    ...(deviceType !== 'android' || isAndroidPaired
      ? ['- Use the Live PC State above when answering whether music is playing.']
      : []),
    '- Keep responses clear, concise, and helpful.',
  ].join('\n');
}

const TOKEN_REGEX = /\{\{\s*([A-Za-z0-9_]+)(?:\s*[:\s]\s*(.+?))?\s*\}\}/g;

export function parseCommandsFromText(text: string): ParsedSystemCommand[] {
  const results: ParsedSystemCommand[] = [];
  let match: RegExpExecArray | null;
  const regex = new RegExp(TOKEN_REGEX.source, 'g');
  let index = 0;

  while ((match = regex.exec(text)) !== null) {
    const rawToken = match[0];
    const directive = match[1].toUpperCase();
    const rawArg = match[2]?.trim();
    index += 1;
    const id = `cmd-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 7)}`;

    if (directive === 'OPEN_APP') {
      let appName = rawArg || '';
      if (appName.startsWith('(') && appName.endsWith(')')) {
        appName = appName.slice(1, -1).trim();
      }
      if (
        (appName.startsWith('"') && appName.endsWith('"')) ||
        (appName.startsWith("'") && appName.endsWith("'"))
      ) {
        appName = appName.slice(1, -1).trim();
      }

      results.push({
        id,
        rawToken,
        kind: 'open_app',
        arg: appName,
        status: 'pending',
      });
      continue;
    }

    const kindMap: Record<string, CommandKind> = {
      PAUSE_MUSIC: 'pause_music',
      MEDIA_PAUSE: 'pause_music',
      MUSIC_PAUSE: 'pause_music',
      UNPAUSE_MUSIC: 'unpause_music',
      PLAY_MUSIC: 'unpause_music',
      RESUME_MUSIC: 'unpause_music',
      MEDIA_PLAY: 'unpause_music',
      MUSIC_PLAY: 'unpause_music',
      MEDIA_TOGGLE: 'toggle_music',
      TOGGLE_MUSIC: 'toggle_music',
      VPN_ON: 'vpn_on',
      VPN_CONNECT: 'vpn_on',
      VPN_OFF: 'vpn_off',
      VPN_DISCONNECT: 'vpn_off',
    };

    const mappedKind = kindMap[directive];
    if (mappedKind) {
      results.push({
        id,
        rawToken,
        kind: mappedKind,
        status: 'pending',
      });
    }
  }

  return results;
}

export function validateCommand(
  cmd: ParsedSystemCommand,
  apps: ApprovedApp[],
  permissions: SystemPermissions,
  deviceType: DeviceType = 'web',
  pairedPc?: PairedPcState | null
): { allowed: boolean; matchedApp?: ApprovedApp; reason?: string } {
  const isAndroidPaired = deviceType === 'android' && Boolean(pairedPc?.connected);
  const effectiveApps = isAndroidPaired ? pairedPc?.apps || [] : apps;

  if (cmd.kind === 'open_app') {
    if (deviceType !== 'pc' && !isAndroidPaired) {
      return {
        allowed: false,
        reason:
          deviceType === 'android'
            ? 'Pair your phone with your PC (Menu → Pair PC) to open approved PC apps.'
            : 'Opening apps is not supported on the Web version.',
      };
    }
    if (!isAndroidPaired && !permissions.allowOpenApp) {
      return { allowed: false, reason: 'App launching is disabled in PC App & Bridge settings.' };
    }
    const requested = (cmd.arg || '').trim().toLowerCase();
    if (!requested) {
      return { allowed: false, reason: 'No application name was provided.' };
    }
    const matched = effectiveApps.find((app) => {
      if (!app.enabled) return false;
      if (app.name.toLowerCase() === requested) return true;
      if (app.target.toLowerCase() === requested) return true;
      return (app.aliases || []).some((alias) => alias.trim().toLowerCase() === requested);
    });
    if (!matched) {
      return {
        allowed: false,
        reason: `"${cmd.arg}" is not in the enabled Approved Apps allowlist on your PC.`,
      };
    }
    return { allowed: true, matchedApp: matched };
  }

  if (deviceType === 'web') {
    return { allowed: false, reason: 'PC controls are not available on the Web version.' };
  }

  if (cmd.kind === 'pause_music' || cmd.kind === 'unpause_music' || cmd.kind === 'toggle_music') {
    if (deviceType === 'android' && !isAndroidPaired) {
      return {
        allowed: false,
        reason: 'Pair your phone with your PC (Menu → Pair PC) to control PC music.',
      };
    }
    if (!isAndroidPaired && !permissions.allowMusic) {
      return { allowed: false, reason: 'Music playback control is disabled in PC App & Bridge settings.' };
    }
    return { allowed: true };
  }

  if (deviceType === 'android') {
    return { allowed: false, reason: 'This PC control is not available on Android.' };
  }

  if (cmd.kind === 'vpn_on' || cmd.kind === 'vpn_off') {
    if (!permissions.allowVpn) {
      return { allowed: false, reason: 'VPN toggling is disabled in PC App & Bridge settings.' };
    }
    return { allowed: true };
  }

  return { allowed: false, reason: 'Unrecognized command directive.' };
}
