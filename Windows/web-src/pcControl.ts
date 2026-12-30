import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile, spawn } from 'child_process';

export interface MediaStateResult {
  available: boolean;
  isPlaying: boolean;
  status: 'playing' | 'paused' | 'stopped' | 'none';
  title: string;
  artist?: string;
  player?: string;
}

export interface VpnStateResult {
  connected: boolean;
  detail: string;
}

interface VpnClientSpec {
  label: string;
  processNames: string[];
  winPaths: string[];
  macAppName: string;
  linuxBins: string[];
}

const VPN_CLIENT_SPECS: Record<string, VpnClientSpec> = {
  happ: {
    label: 'Happ',
    processNames: ['Happ', 'happ', 'happ-desktop'],
    winPaths: [
      '%LOCALAPPDATA%\\Programs\\Happ\\Happ.exe',
      '%ProgramFiles%\\Happ\\Happ.exe',
      '%ProgramFiles(x86)%\\Happ\\Happ.exe',
    ],
    macAppName: 'Happ',
    linuxBins: ['happ', 'happ-desktop'],
  },
  v2raytun: {
    label: 'V2RayTun',
    processNames: ['v2rayTun', 'V2RayTun', 'v2raytun'],
    winPaths: [
      '%LOCALAPPDATA%\\Programs\\v2rayTun\\v2rayTun.exe',
      '%ProgramFiles%\\v2rayTun\\v2rayTun.exe',
      '%LOCALAPPDATA%\\Programs\\V2RayTun\\V2RayTun.exe',
    ],
    macAppName: 'V2RayTun',
    linuxBins: ['v2raytun'],
  },
  incy: {
    label: 'INCY',
    processNames: ['INCY', 'Incy', 'incy'],
    winPaths: [
      '%LOCALAPPDATA%\\Programs\\INCY\\INCY.exe',
      '%ProgramFiles%\\INCY\\INCY.exe',
    ],
    macAppName: 'INCY',
    linuxBins: ['incy'],
  },
  hiddify: {
    label: 'Hiddify',
    processNames: ['Hiddify', 'HiddifyCli', 'hiddify'],
    winPaths: [
      '%LOCALAPPDATA%\\Programs\\Hiddify\\Hiddify.exe',
      '%ProgramFiles%\\Hiddify\\Hiddify.exe',
    ],
    macAppName: 'Hiddify',
    linuxBins: ['hiddify'],
  },
  v2rayn: {
    label: 'v2rayN / Nekoray',
    processNames: ['v2rayN', 'nekoray', 'nekobox', 'clash-verge'],
    winPaths: [
      '%LOCALAPPDATA%\\Programs\\v2rayN\\v2rayN.exe',
      '%ProgramFiles%\\v2rayN\\v2rayN.exe',
    ],
    macAppName: 'v2rayN',
    linuxBins: ['v2rayn', 'nekoray', 'clash-verge'],
  },
  amnezia: {
    label: 'AmneziaVPN',
    processNames: ['AmneziaVPN', 'amnezia-vpn'],
    winPaths: [
      '%ProgramFiles%\\AmneziaVPN\\AmneziaVPN.exe',
      '%LOCALAPPDATA%\\Programs\\AmneziaVPN\\AmneziaVPN.exe',
    ],
    macAppName: 'AmneziaVPN',
    linuxBins: ['AmneziaVPN', 'amneziavpn'],
  },
};

export function execFilePromise(bin: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { windowsHide: true, timeout: 6000 }, (err, stdout, stderr) => {
      if (err) {
        reject(new Error((stderr || err.message || 'OS command failed').trim()));
      } else {
        resolve((stdout || '').trim());
      }
    });
  });
}

function expandWinEnvPath(template: string): string {
  return template.replace(/%([^%]+)%/g, (_m, varName: string) => process.env[varName] || '');
}

function sanitizeSafeArg(val: string, label: string): string {
  const clean = val.trim();
  if (/[\0\r\n]/.test(clean)) {
    throw new Error(`Invalid ${label}.`);
  }
  return clean;
}

export async function runOsOpenApp(target: string): Promise<string> {
  const cleanTarget = sanitizeSafeArg(target, 'application target');
  if (!cleanTarget) throw new Error('Application target cannot be empty.');

  const platform = os.platform();
  if (platform === 'darwin') {
    await execFilePromise('open', ['-a', cleanTarget]);
    return `Opened ${cleanTarget} on macOS.`;
  }
  if (platform === 'win32') {
    await execFilePromise('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      'Start-Process',
      '-FilePath',
      cleanTarget,
    ]);
    return `Launched ${cleanTarget} on Windows.`;
  }
  return new Promise((resolve, reject) => {
    const child = spawn(cleanTarget, [], { detached: true, stdio: 'ignore' });
    child.on('error', (err) => reject(new Error(err.message)));
    child.unref();
    resolve(`Launched ${cleanTarget} on Linux.`);
  });
}

const WIN_MEDIA_HELPER_PS = `
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'
})[0]
function Await-WinRT($op, $type) {
  $netTask = $asTaskGeneric.MakeGenericMethod($type).Invoke($null, @($op))
  $netTask.Wait(-1) | Out-Null
  return $netTask.Result
}
$mgr = Await-WinRT ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
$session = $mgr.GetCurrentSession()
`;

export async function queryOsMediaState(): Promise<MediaStateResult> {
  const platform = os.platform();

  if (platform === 'win32') {
    const ps = `${WIN_MEDIA_HELPER_PS}
if ($null -eq $session) {
  @{ available=$true; isPlaying=$false; status='none'; title='No active media session'; artist=''; player='' } | ConvertTo-Json -Compress
  exit 0
}
$info = $session.GetPlaybackInfo()
$rawStatus = $info.PlaybackStatus.ToString()
$status = if ($rawStatus -eq 'Playing') { 'playing' } elseif ($rawStatus -eq 'Paused') { 'paused' } elseif ($rawStatus -eq 'Stopped') { 'stopped' } else { 'none' }
$props = Await-WinRT ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
@{
  available = $true
  isPlaying = ($status -eq 'playing')
  status = $status
  title = [string]$props.Title
  artist = [string]$props.Artist
  player = [string]$session.SourceAppUserModelId
} | ConvertTo-Json -Compress
`;
    try {
      const out = await execFilePromise('powershell.exe', [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        ps,
      ]);
      const parsed = JSON.parse(out) as Partial<MediaStateResult>;
      return {
        available: true,
        isPlaying: Boolean(parsed.isPlaying),
        status: parsed.status || 'none',
        title: parsed.title || 'No active media session',
        artist: parsed.artist || undefined,
        player: parsed.player || undefined,
      };
    } catch {
      return { available: false, isPlaying: false, status: 'none', title: 'Media telemetry unavailable' };
    }
  }

  if (platform === 'darwin') {
    const script = `
set outStatus to "none"
set outTitle to ""
set outArtist to ""
set outPlayer to ""
if application "Spotify" is running then
  tell application "Spotify"
    set st to player state as string
    if st is "playing" or st is "paused" then
      set outStatus to st
      set outPlayer to "Spotify"
      try
        set outTitle to name of current track
        set outArtist to artist of current track
      end try
    end if
  end tell
end if
if outStatus is "none" and application "Music" is running then
  tell application "Music"
    set st to player state as string
    if st is "playing" or st is "paused" then
      set outStatus to st
      set outPlayer to "Music"
      try
        set outTitle to name of current track
        set outArtist to artist of current track
      end try
    end if
  end tell
end if
return outStatus & "||" & outPlayer & "||" & outTitle & "||" & outArtist
`;
    try {
      const out = await execFilePromise('osascript', ['-e', script]);
      const [st, player, title, artist] = out.split('||');
      const status = st === 'playing' ? 'playing' : st === 'paused' ? 'paused' : 'none';
      return {
        available: true,
        isPlaying: status === 'playing',
        status,
        title: title || (status === 'none' ? 'No active media session' : 'Playing audio'),
        artist: artist || undefined,
        player: player || undefined,
      };
    } catch {
      return { available: false, isPlaying: false, status: 'none', title: 'No active media session' };
    }
  }

  // Linux via playerctl
  try {
    const rawStatus = (await execFilePromise('playerctl', ['status'])).toLowerCase();
    const status: MediaStateResult['status'] =
      rawStatus === 'playing' ? 'playing' : rawStatus === 'paused' ? 'paused' : 'stopped';
    let meta = '';
    try {
      meta = await execFilePromise('playerctl', [
        'metadata',
        '--format',
        '{{playerName}}||{{title}}||{{artist}}',
      ]);
    } catch {
      meta = '';
    }
    const [player, title, artist] = meta.split('||');
    return {
      available: true,
      isPlaying: status === 'playing',
      status,
      title: title || 'Active media',
      artist: artist || undefined,
      player: player || undefined,
    };
  } catch {
    return { available: false, isPlaying: false, status: 'none', title: 'No active media session' };
  }
}

export async function controlOsMusic(
  kind: 'pause_music' | 'unpause_music' | 'toggle_music'
): Promise<{ message: string; media: MediaStateResult }> {
  const platform = os.platform();

  if (platform === 'win32') {
    const actionMode = kind;
    const ps = `${WIN_MEDIA_HELPER_PS}
if ($null -eq $session) {
  throw "No active media player session found on Windows."
}
$info = $session.GetPlaybackInfo()
$isNowPlaying = ($info.PlaybackStatus.ToString() -eq 'Playing')
if ('${actionMode}' -eq 'pause_music') {
  if ($isNowPlaying) {
    Await-WinRT ($session.TryPauseAsync()) ([bool]) | Out-Null
    $msg = 'Paused media playback.'
  } else {
    $msg = 'Music is already paused.'
  }
} elseif ('${actionMode}' -eq 'unpause_music') {
  if (-not $isNowPlaying) {
    Await-WinRT ($session.TryPlayAsync()) ([bool]) | Out-Null
    $msg = 'Resumed media playback.'
  } else {
    $msg = 'Music is already playing.'
  }
} else {
  Await-WinRT ($session.TryTogglePlayPauseAsync()) ([bool]) | Out-Null
  $msg = 'Toggled media playback.'
}
Write-Output $msg
`;
    const message = await execFilePromise('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      ps,
    ]);
    const media = await queryOsMediaState();
    return { message: message || 'Updated Windows media playback.', media };
  }

  if (platform === 'darwin') {
    const action =
      kind === 'pause_music' ? 'pause' : kind === 'unpause_music' ? 'play' : 'playpause';
    const script = `
if application "Spotify" is running then
  tell application "Spotify" to ${action}
  return "Spotify ${action} executed."
else if application "Music" is running then
  tell application "Music" to ${action}
  return "Apple Music ${action} executed."
else if application "VLC" is running then
  tell application "VLC" to play
  return "VLC playback updated."
else
  error "No supported music app (Spotify, Music, VLC) is running."
end if
`;
    const message = await execFilePromise('osascript', ['-e', script]);
    const media = await queryOsMediaState();
    return { message, media };
  }

  const action =
    kind === 'pause_music' ? 'pause' : kind === 'unpause_music' ? 'play' : 'play-pause';
  await execFilePromise('playerctl', [action]);
  const media = await queryOsMediaState();
  return { message: `playerctl ${action} executed.`, media };
}

export async function queryOsVpnState(
  vpnBackend: string,
  vpnProfileName: string
): Promise<VpnStateResult> {
  const platform = os.platform();
  const profile = sanitizeSafeArg(vpnProfileName || '', 'VPN profile');

  if (vpnBackend === 'tailscale') {
    try {
      const out = await execFilePromise('tailscale', ['status', '--json']);
      const data = JSON.parse(out) as { BackendState?: string };
      const connected = data.BackendState === 'Running';
      return { connected, detail: `Tailscale ${data.BackendState || 'unknown'}` };
    } catch {
      return { connected: false, detail: 'Tailscale CLI not detected' };
    }
  }

  if (vpnBackend === 'windows_ras' && platform === 'win32') {
    try {
      const out = await execFilePromise('rasdial', []);
      const connected = profile
        ? out.toLowerCase().includes(profile.toLowerCase())
        : !out.toLowerCase().includes('no connections');
      return { connected, detail: connected ? `RAS connected (${profile || 'active'})` : 'Disconnected' };
    } catch {
      return { connected: false, detail: 'Disconnected' };
    }
  }

  if (vpnBackend === 'macos_scutil' && platform === 'darwin' && profile) {
    try {
      const out = await execFilePromise('scutil', ['--nc', 'status', profile]);
      const connected = out.toLowerCase().includes('connected') && !out.toLowerCase().includes('disconnected');
      return { connected, detail: connected ? `Connected (${profile})` : 'Disconnected' };
    } catch {
      return { connected: false, detail: 'Disconnected' };
    }
  }

  if (vpnBackend === 'linux_nmcli' && platform === 'linux' && profile) {
    try {
      const out = await execFilePromise('nmcli', ['-t', '-f', 'NAME', 'connection', 'show', '--active']);
      const connected = out.split('\n').some((line) => line.trim() === profile);
      return { connected, detail: connected ? `Active (${profile})` : 'Disconnected' };
    } catch {
      return { connected: false, detail: 'Disconnected' };
    }
  }

  const spec = VPN_CLIENT_SPECS[vpnBackend];
  if (spec) {
    if (platform === 'win32') {
      const namesArg = spec.processNames.map((n) => `'${n}'`).join(',');
      const ps = `
$procs = Get-Process -Name @(${namesArg}) -ErrorAction SilentlyContinue
$proxy = (Get-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\CurrentVersion\\Internet Settings' -Name ProxyEnable -ErrorAction SilentlyContinue).ProxyEnable
$tun = Get-NetAdapter -ErrorAction SilentlyContinue | Where-Object { $_.Status -eq 'Up' -and ($_.InterfaceDescription -match 'Wintun|WireGuard|TAP|TUN|Sing|Happ|V2Ray|INCY|Hiddify|Amnezia') }
@{
  procRunning = ($null -ne $procs)
  proxyOn = ($proxy -eq 1)
  tunUp = ($null -ne $tun)
} | ConvertTo-Json -Compress
`;
      try {
        const out = await execFilePromise('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps]);
        const state = JSON.parse(out) as { procRunning?: boolean; proxyOn?: boolean; tunUp?: boolean };
        const connected = Boolean(state.procRunning && (state.proxyOn || state.tunUp));
        const reason = state.tunUp
          ? `${spec.label} TUN active`
          : state.proxyOn && state.procRunning
            ? `${spec.label} Proxy active`
            : state.procRunning
              ? `${spec.label} open (tunnel idle)`
              : `${spec.label} closed`;
        return { connected, detail: reason };
      } catch {
        return { connected: false, detail: `${spec.label} status unavailable` };
      }
    }

    if (platform === 'darwin') {
      try {
        await execFilePromise('pgrep', ['-fi', spec.processNames[0]]);
        return { connected: true, detail: `${spec.label} running` };
      } catch {
        return { connected: false, detail: `${spec.label} closed` };
      }
    }

    try {
      await execFilePromise('pgrep', ['-fi', spec.processNames[0]]);
      return { connected: true, detail: `${spec.label} running` };
    } catch {
      return { connected: false, detail: `${spec.label} closed` };
    }
  }

  return { connected: false, detail: 'Disconnected' };
}

export async function controlOsVpn(
  enable: boolean,
  vpnBackend: string,
  vpnProfileName: string,
  vpnAppPath = ''
): Promise<{ message: string; vpn: VpnStateResult }> {
  const platform = os.platform();
  const profile = sanitizeSafeArg(vpnProfileName || '', 'VPN profile');
  const customPath = sanitizeSafeArg(vpnAppPath || '', 'VPN executable path');

  if (vpnBackend === 'tailscale') {
    await execFilePromise('tailscale', [enable ? 'up' : 'down']);
    const vpn = await queryOsVpnState(vpnBackend, profile);
    return { message: `Tailscale ${enable ? 'connected' : 'disconnected'}.`, vpn };
  }

  if (vpnBackend === 'wireguard') {
    if (!profile) throw new Error('WireGuard tunnel name is required.');
    if (platform === 'win32') {
      await execFilePromise('wireguard.exe', [
        enable ? '/installtunnelservice' : '/uninstalltunnelservice',
        profile,
      ]);
    } else {
      await execFilePromise('wg-quick', [enable ? 'up' : 'down', profile]);
    }
    const vpn = await queryOsVpnState(vpnBackend, profile);
    return { message: `WireGuard (${profile}) ${enable ? 'connected' : 'disconnected'}.`, vpn };
  }

  if (vpnBackend === 'openvpn') {
    if (platform === 'win32') {
      if (!profile) throw new Error('OpenVPN config/profile name is required.');
      await execFilePromise('openvpn-gui.exe', ['--command', enable ? 'connect' : 'disconnect', profile]);
      const vpn = await queryOsVpnState(vpnBackend, profile);
      return { message: `OpenVPN (${profile}) ${enable ? 'connected' : 'disconnected'}.`, vpn };
    }
    if (platform === 'linux') {
      if (!profile) throw new Error('OpenVPN profile name is required.');
      await execFilePromise('nmcli', ['connection', enable ? 'up' : 'down', profile]);
      const vpn = await queryOsVpnState(vpnBackend, profile);
      return { message: `OpenVPN (${profile}) ${enable ? 'connected' : 'disconnected'}.`, vpn };
    }
  }

  if (vpnBackend === 'windows_ras') {
    if (!profile) throw new Error('Windows VPN profile name is required.');
    const args = enable ? [profile] : [profile, '/disconnect'];
    await execFilePromise('rasdial', args);
    const vpn = await queryOsVpnState(vpnBackend, profile);
    return { message: `Windows VPN (${profile}) ${enable ? 'connected' : 'disconnected'}.`, vpn };
  }

  if (vpnBackend === 'macos_scutil') {
    if (!profile) throw new Error('macOS VPN service name is required.');
    await execFilePromise('scutil', ['--nc', enable ? 'start' : 'stop', profile]);
    const vpn = await queryOsVpnState(vpnBackend, profile);
    return { message: `macOS VPN (${profile}) ${enable ? 'started' : 'stopped'}.`, vpn };
  }

  if (vpnBackend === 'linux_nmcli') {
    if (!profile) throw new Error('NetworkManager profile name is required.');
    await execFilePromise('nmcli', ['connection', enable ? 'up' : 'down', profile]);
    const vpn = await queryOsVpnState(vpnBackend, profile);
    return { message: `NetworkManager (${profile}) ${enable ? 'connected' : 'disconnected'}.`, vpn };
  }

  const spec = VPN_CLIENT_SPECS[vpnBackend];
  if (spec) {
    if (enable) {
      if (platform === 'win32') {
        const candidates = [
          ...(customPath ? [customPath] : []),
          ...spec.winPaths.map(expandWinEnvPath),
        ].filter(Boolean);
        const found = candidates.find((p) => fs.existsSync(p));
        const launchTarget = found || customPath || spec.processNames[0];
        await execFilePromise('powershell.exe', [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          'Start-Process',
          '-FilePath',
          launchTarget,
        ]);
      } else if (platform === 'darwin') {
        await execFilePromise('open', ['-a', customPath || spec.macAppName]);
      } else {
        const targetBin = customPath || spec.linuxBins[0];
        const child = spawn(targetBin, [], { detached: true, stdio: 'ignore' });
        child.unref();
      }
      const vpn = await queryOsVpnState(vpnBackend, profile);
      return { message: `Started ${spec.label} client.`, vpn };
    } else {
      // Turn VPN off cleanly: disable system proxy (so traffic isn't blackholed) & stop VPN client/core
      if (platform === 'win32') {
        const allProcs = [...spec.processNames, 'xray', 'sing-box', 'mihomo', 'clash']
          .map((n) => `'${n}'`)
          .join(',');
        const ps = `
Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\CurrentVersion\\Internet Settings' -Name ProxyEnable -Value 0 -ErrorAction SilentlyContinue
Stop-Process -Name @(${allProcs}) -Force -ErrorAction SilentlyContinue
`;
        await execFilePromise('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps]);
      } else if (platform === 'darwin') {
        for (const proc of spec.processNames) {
          try {
            await execFilePromise('pkill', ['-ix', proc]);
          } catch {
            // Process may not be running
          }
        }
      } else {
        for (const proc of spec.processNames) {
          try {
            await execFilePromise('pkill', ['-ix', proc]);
          } catch {
            // Process may not be running
          }
        }
      }
      const vpn = await queryOsVpnState(vpnBackend, profile);
      return { message: `Disconnected ${spec.label} and cleared system proxy.`, vpn };
    }
  }

  throw new Error(`Unsupported VPN client: ${vpnBackend}`);
}
