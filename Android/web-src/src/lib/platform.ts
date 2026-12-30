export interface AetherAndroidBridge {
  getVersion?: () => string;
  getPlatform?: () => string;
  canDrawOverlays?: () => boolean;
  requestOverlayPermission?: () => void;
  minimizeToOverlay?: () => void;
  updateOverlayState?: (prompt: string, answer: string, model: string, sending: boolean) => void;
  openMainApp?: () => void;
  sendToNotes?: (title: string, content: string) => void;
  copyToClipboard?: (text: string) => boolean;
  setLanguage?: (lang: string) => void;
}

declare global {
  interface Window {
    AetherAndroid?: AetherAndroidBridge;
    __aetherSubmitFromOverlay?: (prompt: string) => void;
  }
}

export type DeviceType = 'pc' | 'android' | 'web';

export const APP_VERSIONS: Record<DeviceType, string> = {
  pc: '0.5.500',
  android: '0.4.500',
  web: '0.2.150',
};

export function isStandaloneAndroidApp(): boolean {
  return typeof window !== 'undefined' && Boolean(window.AetherAndroid);
}

export function getDeviceType(nativePcAvailable: boolean): DeviceType {
  if (isStandaloneAndroidApp()) return 'android';
  if (nativePcAvailable) return 'pc';
  return 'web';
}

export function supportsDocumentPiP(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.documentPictureInPicture?.requestWindow === 'function'
  );
}

export function sendTextToAndroidNotes(title: string, content: string): boolean {
  const cleanTitle = title.trim();
  const cleanContent = content.trim();
  if (!cleanTitle && !cleanContent) return false;
  if (typeof window !== 'undefined' && typeof window.AetherAndroid?.sendToNotes === 'function') {
    window.AetherAndroid.sendToNotes(cleanTitle, cleanContent);
    return true;
  }
  return false;
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof window === 'undefined') return false;

  // 1. Native Android ClipboardManager bridge (most reliable inside Android APK WebView)
  if (typeof window.AetherAndroid?.copyToClipboard === 'function') {
    try {
      if (window.AetherAndroid.copyToClipboard(text)) return true;
    } catch {
      // Fall through to browser clipboard APIs
    }
  }

  // 2. Modern Clipboard API
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }

  // 3. Fallback for Electron HTTP, iframes, and older WebViews
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}
