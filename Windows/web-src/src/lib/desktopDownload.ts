export interface DesktopExeInfo {
  available: boolean;
  pcVersion?: string;
  androidVersion?: string;
  webVersion?: string;
  fileName?: string;
  sizeBytes?: number;
  installerAvailable?: boolean;
  installerFileName?: string;
  installerSizeBytes?: number;
  portableAvailable?: boolean;
  portableFileName?: string;
  portableSizeBytes?: number;
  androidAvailable?: boolean;
  androidFileName?: string;
  androidSizeBytes?: number;
}

const DEFAULT_PC_VERSION = '0.5.500';
const DEFAULT_ANDROID_VERSION = '0.4.500';
const DEFAULT_WEB_VERSION = '0.2.150';

function triggerBlobDownload(blob: Blob, targetName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = targetName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function isValidHeader(bytes: Uint8Array, kind: 'installer' | 'portable' | 'android'): boolean {
  if (bytes.length < 2) return false;
  if (kind === 'android') {
    return bytes[0] === 0x50 && bytes[1] === 0x4b; // PK
  }
  return bytes[0] === 0x4d && bytes[1] === 0x5a; // MZ
}

async function tryDirectDownload(
  kind: 'installer' | 'portable' | 'android',
  targetName: string,
  onProgress: (percent: number) => void
): Promise<{ ok: boolean; error?: string }> {
  const candidates = [
    `/releases/${targetName}`,
    `../releases/${targetName}`,
    `/api/desktop/download?type=${kind}`,
  ];
  let lastErr = '';

  for (const url of candidates) {
    try {
      const res = await fetch(url, { cache: 'no-store', credentials: 'same-origin' });
      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || contentType.includes('text/html')) {
        lastErr = `${res.status} (${url})`;
        continue;
      }
      const rawBuf = await res.arrayBuffer();
      const header = new Uint8Array(rawBuf, 0, Math.min(2, rawBuf.byteLength));
      if (!isValidHeader(header, kind)) {
        lastErr = `Invalid binary header from ${url}`;
        continue;
      }
      onProgress(100);
      const mimeType =
        kind === 'android'
          ? 'application/vnd.android.package-archive'
          : 'application/octet-stream';
      triggerBlobDownload(new Blob([rawBuf], { type: mimeType }), targetName);
      return { ok: true };
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
    }
  }

  return { ok: false, error: lastErr || 'File not reachable.' };
}

export async function fetchDesktopExeInfo(): Promise<DesktopExeInfo> {
  try {
    const res = await fetch(`/api/desktop/exe-info?t=${Date.now()}`, {
      cache: 'no-store',
      credentials: 'same-origin',
    });
    const contentType = res.headers.get('content-type') || '';
    if (!res.ok || !contentType.includes('application/json')) {
      return {
        available: false,
        pcVersion: DEFAULT_PC_VERSION,
        androidVersion: DEFAULT_ANDROID_VERSION,
        webVersion: DEFAULT_WEB_VERSION,
      };
    }
    return (await res.json()) as DesktopExeInfo;
  } catch {
    return {
      available: false,
      pcVersion: DEFAULT_PC_VERSION,
      androidVersion: DEFAULT_ANDROID_VERSION,
      webVersion: DEFAULT_WEB_VERSION,
    };
  }
}

export async function downloadDesktopExeChunked(
  kind: 'installer' | 'portable' | 'android',
  onProgress: (percent: number) => void
): Promise<void> {
  const latestInfo = await fetchDesktopExeInfo();

  const totalBytes =
    kind === 'android'
      ? latestInfo.androidSizeBytes
      : kind === 'portable'
        ? latestInfo.portableSizeBytes || latestInfo.sizeBytes
        : latestInfo.installerSizeBytes || latestInfo.sizeBytes;
  const targetName =
    kind === 'android'
      ? latestInfo.androidFileName || `Aether-${latestInfo.androidVersion || DEFAULT_ANDROID_VERSION}.apk`
      : kind === 'portable'
        ? latestInfo.portableFileName || `Aether-${latestInfo.pcVersion || DEFAULT_PC_VERSION}-portable.exe`
        : latestInfo.installerFileName || `Aether-${latestInfo.pcVersion || DEFAULT_PC_VERSION}-Installer.exe`;

  if (!totalBytes) {
    const fallback = await tryDirectDownload(kind, targetName, onProgress);
    if (fallback.ok) return;
    throw new Error(
      kind === 'android'
        ? `Android .apk package is not available right now (${fallback.error}).`
        : `Windows executable is not packaged on this server (${fallback.error}).`
    );
  }

  const chunkSize = 2 * 1024 * 1024;
  const parts: ArrayBuffer[] = [];
  let received = 0;

  while (received < totalBytes) {
    const expectedLen = Math.min(chunkSize, totalBytes - received);
    let chunkBuf: ArrayBuffer | null = null;

    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await fetch(
        `/api/desktop/chunk?type=${kind}&offset=${received}&length=${expectedLen}&t=${Date.now()}`,
        { cache: 'no-store', credentials: 'same-origin' }
      );
      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || contentType.includes('text/html')) {
        if (attempt === 2) {
          const fallback = await tryDirectDownload(kind, targetName, onProgress);
          if (fallback.ok) return;
          throw new Error(
            `Download interrupted by proxy at ${Math.round(received / (1024 * 1024))} MB (${res.status} ${contentType}).`
          );
        }
        continue;
      }

      const rawBuf = await res.arrayBuffer();
      if (rawBuf.byteLength !== expectedLen) {
        if (attempt === 2) {
          const fallback = await tryDirectDownload(kind, targetName, onProgress);
          if (fallback.ok) return;
          throw new Error(
            `Incomplete chunk at offset ${received}: got ${rawBuf.byteLength} of ${expectedLen} bytes.`
          );
        }
        continue;
      }

      chunkBuf = rawBuf;
      break;
    }

    if (!chunkBuf) {
      throw new Error('Failed to fetch binary chunk.');
    }

    if (received === 0) {
      const header = new Uint8Array(chunkBuf, 0, Math.min(2, chunkBuf.byteLength));
      if (!isValidHeader(header, kind)) {
        throw new Error(
          kind === 'android'
            ? 'Downloaded stream is not a valid Android APK archive (missing PK header).'
            : 'Downloaded stream is not a valid Windows executable (missing MZ header).'
        );
      }
    }

    parts.push(chunkBuf);
    received += chunkBuf.byteLength;
    onProgress(Math.round((received / totalBytes) * 100));
  }

  const mimeType =
    kind === 'android'
      ? 'application/vnd.android.package-archive'
      : 'application/octet-stream';
  triggerBlobDownload(new Blob(parts, { type: mimeType }), targetName);
}
