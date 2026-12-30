import type { ApprovedApp, SystemPermissions } from '../types';

export function generateBridgeScript(
  apps: ApprovedApp[],
  permissions: SystemPermissions
): string {
  const enabledApps = apps.filter((a) => a.enabled);
  const allowlistObj: Record<string, string> = {};
  for (const app of enabledApps) {
    allowlistObj[app.name.toLowerCase()] = app.target;
    for (const alias of app.aliases) {
      const clean = alias.trim().toLowerCase();
      if (clean) {
        allowlistObj[clean] = app.target;
      }
    }
  }

  let port = 47821;
  try {
    const u = new URL(permissions.bridgeUrl);
    if (u.port) port = Number(u.port);
  } catch {
    port = 47821;
  }

  return `#!/usr/bin/env node
/**
 * Aether Local PC Bridge Agent (Zero Dependencies)
 * Runs strictly on 127.0.0.1:${port}, reads live music & VPN telemetry,
 * and executes ONLY allowlisted commands.
 * Usage: node pc-bridge.mjs
 */

import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import { execFile, spawn } from 'node:child_process';

const HOST = '127.0.0.1';
const PORT = ${port};
const BRIDGE_TOKEN = ${JSON.stringify(permissions.bridgeToken)};

const PERMISSIONS = ${JSON.stringify(
    {
      allowOpenApp: permissions.allowOpenApp,
      allowMusic: permissions.allowMusic,
      allowVpn: permissions.allowVpn,
      vpnBackend: permissions.vpnBackend,
      vpnProfileName: permissions.vpnProfileName,
      vpnAppPath: permissions.vpnAppPath,
    },
    null,
    2
  )};

const APPROVED_APPS = ${JSON.stringify(allowlistObj, null, 2)};
const PLATFORM = os.platform();

const VPN_SPECS = {
  happ: {
    label: 'Happ',
    procs: ['Happ', 'happ', 'happ-desktop'],
    winPaths: ['%LOCALAPPDATA%\\\\Programs\\\\Happ\\\\Happ.exe', '%ProgramFiles%\\\\Happ\\\\Happ.exe'],
    macApp: 'Happ',
    linuxBin: 'happ',
  },
  v2raytun: {
    label: 'V2RayTun',
    procs: ['v2rayTun', 'V2RayTun', 'v2raytun'],
    winPaths: ['%LOCALAPPDATA%\\\\Programs\\\\v2rayTun\\\\v2rayTun.exe', '%ProgramFiles%\\\\v2rayTun\\\\v2rayTun.exe'],
    macApp: 'V2RayTun',
    linuxBin: 'v2raytun',
  },
  incy: {
    label: 'INCY',
    procs: ['INCY', 'Incy', 'incy'],
    winPaths: ['%LOCALAPPDATA%\\\\Programs\\\\INCY\\\\INCY.exe', '%ProgramFiles%\\\\INCY\\\\INCY.exe'],
    macApp: 'INCY',
    linuxBin: 'incy',
  },
  hiddify: {
    label: 'Hiddify',
    procs: ['Hiddify', 'HiddifyCli', 'hiddify'],
    winPaths: ['%LOCALAPPDATA%\\\\Programs\\\\Hiddify\\\\Hiddify.exe', '%ProgramFiles%\\\\Hiddify\\\\Hiddify.exe'],
    macApp: 'Hiddify',
    linuxBin: 'hiddify',
  },
  v2rayn: {
    label: 'v2rayN / Nekoray',
    procs: ['v2rayN', 'nekoray', 'nekobox', 'clash-verge'],
    winPaths: ['%LOCALAPPDATA%\\\\Programs\\\\v2rayN\\\\v2rayN.exe'],
    macApp: 'v2rayN',
    linuxBin: 'v2rayn',
  },
  amnezia: {
    label: 'AmneziaVPN',
    procs: ['AmneziaVPN', 'amneziavpn'],
    winPaths: ['%ProgramFiles%\\\\AmneziaVPN\\\\AmneziaVPN.exe'],
    macApp: 'AmneziaVPN',
    linuxBin: 'AmneziaVPN',
  },
};

function expandWinPath(t) {
  return t.replace(/%([^%]+)%/g, (_, v) => process.env[v] || '');
}

function verifyToken(incoming) {
  if (typeof incoming !== 'string' || !BRIDGE_TOKEN) return false;
  const a = Buffer.from(incoming);
  const b = Buffer.from(BRIDGE_TOKEN);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function runFile(bin, args) {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { windowsHide: true, timeout: 6000 }, (err, stdout, stderr) => {
      if (err) reject(new Error((stderr || err.message || 'Command failed').trim()));
      else resolve((stdout || '').trim());
    });
  });
}

const WIN_MEDIA_HELPER = \`
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\\\`1'
})[0]
function Await-WinRT($op, $type) {
  $netTask = $asTaskGeneric.MakeGenericMethod($type).Invoke($null, @($op))
  $netTask.Wait(-1) | Out-Null
  return $netTask.Result
}
$mgr = Await-WinRT ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
$session = $mgr.GetCurrentSession()
\`;

async function queryMediaState() {
  if (PLATFORM === 'win32') {
    const ps = WIN_MEDIA_HELPER + \`
if ($null -eq $session) {
  @{ available=$true; isPlaying=$false; status='none'; title='No active media session'; artist=''; player='' } | ConvertTo-Json -Compress
  exit 0
}
$info = $session.GetPlaybackInfo()
$rawStatus = $info.PlaybackStatus.ToString()
$status = if ($rawStatus -eq 'Playing') { 'playing' } elseif ($rawStatus -eq 'Paused') { 'paused' } elseif ($rawStatus -eq 'Stopped') { 'stopped' } else { 'none' }
$props = Await-WinRT ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
@{ available=$true; isPlaying=($status -eq 'playing'); status=$status; title=[string]$props.Title; artist=[string]$props.Artist; player=[string]$session.SourceAppUserModelId } | ConvertTo-Json -Compress
\`;
    try {
      const out = await runFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps]);
      return JSON.parse(out);
    } catch {
      return { available: false, isPlaying: false, status: 'none', title: 'Media unavailable' };
    }
  }

  if (PLATFORM === 'darwin') {
    const script = \`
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
\`;
    try {
      const out = await runFile('osascript', ['-e', script]);
      const [st, player, title, artist] = out.split('||');
      const status = st === 'playing' ? 'playing' : st === 'paused' ? 'paused' : 'none';
      return { available: true, isPlaying: status === 'playing', status, title: title || 'No active media session', artist, player };
    } catch {
      return { available: false, isPlaying: false, status: 'none', title: 'No active media session' };
    }
  }

  try {
    const st = (await runFile('playerctl', ['status'])).toLowerCase();
    const status = st === 'playing' ? 'playing' : st === 'paused' ? 'paused' : 'stopped';
    const meta = await runFile('playerctl', ['metadata', '--format', '{{playerName}}||{{title}}||{{artist}}']).catch(() => '');
    const [player, title, artist] = meta.split('||');
    return { available: true, isPlaying: status === 'playing', status, title: title || 'Active media', artist, player };
  } catch {
    return { available: false, isPlaying: false, status: 'none', title: 'No active media session' };
  }
}

async function controlMusic(kind) {
  if (PLATFORM === 'win32') {
    const ps = WIN_MEDIA_HELPER + \`
if ($null -eq $session) { throw "No active media player session found on Windows." }
$info = $session.GetPlaybackInfo()
$isNowPlaying = ($info.PlaybackStatus.ToString() -eq 'Playing')
if ('\${kind}' -eq 'pause_music') {
  if ($isNowPlaying) { Await-WinRT ($session.TryPauseAsync()) ([bool]) | Out-Null; $msg = 'Paused media playback.' }
  else { $msg = 'Music is already paused.' }
} elseif ('\${kind}' -eq 'unpause_music') {
  if (-not $isNowPlaying) { Await-WinRT ($session.TryPlayAsync()) ([bool]) | Out-Null; $msg = 'Resumed media playback.' }
  else { $msg = 'Music is already playing.' }
} else {
  Await-WinRT ($session.TryTogglePlayPauseAsync()) ([bool]) | Out-Null; $msg = 'Toggled media playback.'
}
Write-Output $msg
\`;
    const message = await runFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps]);
    const media = await queryMediaState();
    return { message, media };
  }

  if (PLATFORM === 'darwin') {
    const action = kind === 'pause_music' ? 'pause' : kind === 'unpause_music' ? 'play' : 'playpause';
    const script = \`
if application "Spotify" is running then
  tell application "Spotify" to \${action}
  return "Spotify \${action} executed."
else if application "Music" is running then
  tell application "Music" to \${action}
  return "Apple Music \${action} executed."
else
  error "No supported music app (Spotify, Music) is running."
end if
\`;
    const message = await runFile('osascript', ['-e', script]);
    const media = await queryMediaState();
    return { message, media };
  }

  const action = kind === 'pause_music' ? 'pause' : kind === 'unpause_music' ? 'play' : 'play-pause';
  await runFile('playerctl', [action]);
  const media = await queryMediaState();
  return { message: \`playerctl \${action} executed.\`, media };
}

async function queryVpnState() {
  const b = PERMISSIONS.vpnBackend;
  const profile = PERMISSIONS.vpnProfileName || '';
  if (b === 'tailscale') {
    try {
      const out = await runFile('tailscale', ['status', '--json']);
      const data = JSON.parse(out);
      return { connected: data.BackendState === 'Running', detail: \`Tailscale \${data.BackendState}\` };
    } catch {
      return { connected: false, detail: 'Tailscale unavailable' };
    }
  }
  const spec = VPN_SPECS[b];
  if (spec) {
    if (PLATFORM === 'win32') {
      const names = spec.procs.map((n) => \`'\${n}'\`).join(',');
      const ps = \`
$procs = Get-Process -Name @(\${names}) -ErrorAction SilentlyContinue
$proxy = (Get-ItemProperty -Path 'HKCU:\\\\Software\\\\Microsoft\\\\CurrentVersion\\\\Internet Settings' -Name ProxyEnable -ErrorAction SilentlyContinue).ProxyEnable
$tun = Get-NetAdapter -ErrorAction SilentlyContinue | Where-Object { $_.Status -eq 'Up' -and ($_.InterfaceDescription -match 'Wintun|WireGuard|TAP|TUN|Sing|Happ|V2Ray|INCY|Hiddify|Amnezia') }
@{ procRunning = ($null -ne $procs); proxyOn = ($proxy -eq 1); tunUp = ($null -ne $tun) } | ConvertTo-Json -Compress
\`;
      try {
        const st = JSON.parse(await runFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps]));
        const connected = Boolean(st.procRunning && (st.proxyOn || st.tunUp));
        return { connected, detail: connected ? \`\${spec.label} active\` : st.procRunning ? \`\${spec.label} idle\` : \`\${spec.label} closed\` };
      } catch {
        return { connected: false, detail: \`\${spec.label} status unavailable\` };
      }
    }
    try {
      await runFile('pgrep', ['-fi', spec.procs[0]]);
      return { connected: true, detail: \`\${spec.label} running\` };
    } catch {
      return { connected: false, detail: \`\${spec.label} closed\` };
    }
  }
  return { connected: false, detail: profile || b };
}

async function controlVpn(enable) {
  const b = PERMISSIONS.vpnBackend;
  const profile = PERMISSIONS.vpnProfileName || '';
  const customPath = PERMISSIONS.vpnAppPath || '';

  if (b === 'tailscale') {
    await runFile('tailscale', [enable ? 'up' : 'down']);
    return { message: \`Tailscale \${enable ? 'connected' : 'disconnected'}.\`, vpn: await queryVpnState() };
  }
  if (b === 'wireguard') {
    if (!profile) throw new Error('WireGuard profile name is empty.');
    if (PLATFORM === 'win32') await runFile('wireguard.exe', [enable ? '/installtunnelservice' : '/uninstalltunnelservice', profile]);
    else await runFile('wg-quick', [enable ? 'up' : 'down', profile]);
    return { message: \`WireGuard (\${profile}) \${enable ? 'up' : 'down'}.\`, vpn: await queryVpnState() };
  }
  if (b === 'windows_ras') {
    await runFile('rasdial', enable ? [profile] : [profile, '/disconnect']);
    return { message: \`Windows VPN (\${profile}) \${enable ? 'connected' : 'disconnected'}.\`, vpn: await queryVpnState() };
  }
  if (b === 'macos_scutil') {
    await runFile('scutil', ['--nc', enable ? 'start' : 'stop', profile]);
    return { message: \`macOS VPN (\${profile}) \${enable ? 'started' : 'stopped'}.\`, vpn: await queryVpnState() };
  }
  if (b === 'linux_nmcli') {
    await runFile('nmcli', ['connection', enable ? 'up' : 'down', profile]);
    return { message: \`NetworkManager (\${profile}) \${enable ? 'up' : 'down'}.\`, vpn: await queryVpnState() };
  }

  const spec = VPN_SPECS[b];
  if (spec) {
    if (enable) {
      if (PLATFORM === 'win32') {
        const candidates = [...(customPath ? [customPath] : []), ...spec.winPaths.map(expandWinPath)].filter(Boolean);
        const target = candidates.find((p) => fs.existsSync(p)) || customPath || spec.procs[0];
        await runFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Start-Process', '-FilePath', target]);
      } else if (PLATFORM === 'darwin') {
        await runFile('open', ['-a', customPath || spec.macApp]);
      } else {
        const child = spawn(customPath || spec.linuxBin, [], { detached: true, stdio: 'ignore' });
        child.unref();
      }
      return { message: \`Started \${spec.label}.\`, vpn: await queryVpnState() };
    } else {
      if (PLATFORM === 'win32') {
        const names = [...spec.procs, 'xray', 'sing-box', 'mihomo', 'clash'].map((n) => \`'\${n}'\`).join(',');
        const ps = \`
Set-ItemProperty -Path 'HKCU:\\\\Software\\\\Microsoft\\\\CurrentVersion\\\\Internet Settings' -Name ProxyEnable -Value 0 -ErrorAction SilentlyContinue
Stop-Process -Name @(\${names}) -Force -ErrorAction SilentlyContinue
\`;
        await runFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps]);
      } else {
        for (const p of spec.procs) {
          await runFile('pkill', ['-ix', p]).catch(() => {});
        }
      }
      return { message: \`Disconnected \${spec.label} and cleared proxy.\`, vpn: await queryVpnState() };
    }
  }
  throw new Error(\`Unsupported VPN backend: \${b}\`);
}

function launchApprovedApp(requestedName) {
  const key = String(requestedName || '').trim().toLowerCase();
  const target = APPROVED_APPS[key];
  if (!target) throw new Error(\`App "\${requestedName}" is not in APPROVED_APPS.\`);

  return new Promise((resolve, reject) => {
    if (PLATFORM === 'darwin') {
      execFile('open', ['-a', target], (err) => {
        if (err) reject(new Error(err.message));
        else resolve(\`Opened \${target} via macOS open -a.\`);
      });
      return;
    }
    if (PLATFORM === 'win32') {
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Start-Process', '-FilePath', target], { windowsHide: true }, (err) => {
        if (err) reject(new Error(err.message));
        else resolve(\`Launched \${target} on Windows.\`);
      });
      return;
    }
    const child = spawn(target, [], { detached: true, stdio: 'ignore' });
    child.on('error', (err) => reject(new Error(err.message)));
    child.unref();
    resolve(\`Launched \${target} on Linux.\`);
  });
}

function setCorsHeaders(req, res) {
  const origin = req.headers.origin;
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Bridge-Token');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
}

const server = http.createServer(async (req, res) => {
  setCorsHeaders(req, res);
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  if (!verifyToken(req.headers['x-bridge-token'])) {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: false, error: 'Unauthorized: invalid X-Bridge-Token.' }));
    return;
  }

  if (req.method === 'GET' && req.url === '/health') {
    const [media, vpn] = await Promise.all([queryMediaState(), queryVpnState()]);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, platform: PLATFORM, media, vpn, approvedCount: Object.keys(APPROVED_APPS).length }));
    return;
  }

  if (req.method === 'POST' && req.url === '/execute') {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; if (raw.length > 65536) req.destroy(); });
    req.on('end', async () => {
      try {
        const body = JSON.parse(raw || '{}');
        const { kind, appName } = body;

        if (kind === 'open_app') {
          if (!PERMISSIONS.allowOpenApp) throw new Error('App launching is disabled.');
          const message = await launchApprovedApp(appName);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, message }));
          return;
        }
        if (kind === 'pause_music' || kind === 'unpause_music' || kind === 'toggle_music') {
          if (!PERMISSIONS.allowMusic) throw new Error('Music control is disabled.');
          const result = await controlMusic(kind);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, message: result.message, media: result.media }));
          return;
        }
        if (kind === 'vpn_on' || kind === 'vpn_off') {
          if (!PERMISSIONS.allowVpn) throw new Error('VPN control is disabled.');
          const result = await controlVpn(kind === 'vpn_on');
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, message: result.message, vpn: result.vpn }));
          return;
        }
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'Unsupported command kind.' }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Execution error' }));
      }
    });
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ ok: false, error: 'Not found' }));
});

server.listen(PORT, HOST, () => {
  console.log(\`Aether PC Bridge running on http://\${HOST}:\${PORT} (\${PLATFORM})\`);
});
`;
}
