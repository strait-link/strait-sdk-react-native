/**
 * J15: the default "please update the app" prompt (no React import here, so it runs and is tested in Node).
 * A mounted `<StraitUpdateSheet />` (update-sheet.ts) draws the bottom sheet; without one the SDK falls back to
 * an Alert with the same words and buttons. An app that set `onUpdateRequired` never reaches this.
 */
import { updateSheetWords, type UpdateRequiredInfo } from './core.js';

let mountedSheet: ((info: UpdateRequiredInfo) => void) | null = null;

/** A mounted StraitUpdateSheet takes the prompts while attached; returns the detach. */
export function attachUpdateSheet(show: (info: UpdateRequiredInfo) => void): () => void {
  mountedSheet = show;
  return () => {
    if (mountedSheet === show) mountedSheet = null;
  };
}

/** The default prompt from React Native's Alert, Linking and Platform. */
export function reactNativeUpdatePrompt(rn: {
  Alert: { alert(title: string, message?: string, buttons?: Array<{ text: string; style?: string; onPress?: () => void }>): void };
  Linking: { openURL(url: string): Promise<unknown> };
  Platform: { OS: string };
}): (info: UpdateRequiredInfo) => void {
  return (info) => {
    if (!info.storeUrl) {
      console.log(`[strait] app ${info.appVersion} is older than ${info.minVersion}, which this link needs; no store link is known (set the App Store ID / package on the Apps page)`);
      return;
    }
    if (mountedSheet) return mountedSheet(info);
    const w = updateSheetWords(rn.Platform.OS);
    const storeUrl = info.storeUrl;
    rn.Alert.alert(w.title, w.message, [
      { text: w.notNow, style: 'cancel' },
      { text: w.update, onPress: () => void rn.Linking.openURL(storeUrl).catch(() => undefined) },
    ]);
  };
}

/** Props of `<StraitUpdateSheet />`; all optional. */
export interface StraitUpdateSheetProps {
  /** Your app's name for the sheet's line ("This page needs a newer <appName> app."). Left out = "a newer version of this app". */
  appName?: string;
  /** Your app icon, shown at the top (an Image source, e.g. `require('./assets/icon.png')`). */
  icon?: unknown;
  /** The store button's colour (your brand colour). Default: near black (white in dark mode). */
  color?: string;
}

/**
 * The update sheet, mounted once at your app's root. On a phone the React Native entry exports the real sheet
 * (update-sheet.ts); this stand-in (Node, plain web builds) draws nothing.
 */
export function StraitUpdateSheet(_props: StraitUpdateSheetProps = {}): null {
  return null;
}
