/**
 * J15: `<StraitUpdateSheet />`, the default "please update the app" sheet (React Native entry only). Mount it once
 * at your app's root; the SDK shows it when a link needs a newer app than this one. A bottom sheet over the app,
 * the app visible behind it. Without it mounted the SDK uses an Alert with the same words.
 */
// @ts-expect-error optional peer dependency, present in React Native apps
import { createElement as h, useEffect, useState } from 'react';
// @ts-expect-error optional peer dependency, present in React Native apps
import { Image, Linking, Modal, Platform, Pressable, Text, useColorScheme, View } from 'react-native';
import { updateSheetWords, type UpdateRequiredInfo } from './core.js';
import { attachUpdateSheet, type StraitUpdateSheetProps } from './update-prompt.js';

export function StraitUpdateSheet(props: StraitUpdateSheetProps = {}) {
  const [info, setInfo] = useState(null as UpdateRequiredInfo | null);
  useEffect(() => attachUpdateSheet(setInfo), []);
  const dark = useColorScheme() === 'dark';
  const w = updateSheetWords(Platform.OS, props.appName);
  const close = () => setInfo(null);
  const update = () => {
    const url = info?.storeUrl;
    close();
    if (url) void Linking.openURL(url).catch(() => undefined);
  };
  const fg = dark ? '#ffffff' : '#111111';
  const brand = props.color ?? fg;
  return h(
    Modal,
    { visible: info !== null, transparent: true, animationType: 'slide', onRequestClose: close },
    h(
      View,
      { style: s.scrim },
      h(Pressable, { style: s.fill, onPress: close, accessibilityLabel: w.notNow }),
      h(
        View,
        { style: [s.sheet, { backgroundColor: dark ? '#1c1c1e' : '#ffffff' }], accessibilityViewIsModal: true },
        props.icon ? h(Image, { source: props.icon, style: s.icon, accessibilityIgnoresInvertColors: true }) : null,
        h(Text, { style: [s.title, { color: fg }], accessibilityRole: 'header' }, w.title),
        h(Text, { style: [s.line, { color: fg }] }, w.message),
        h(
          Pressable,
          { style: [s.button, { backgroundColor: brand }], accessibilityRole: 'button', onPress: update },
          h(Text, { style: [s.buttonText, { color: props.color ? '#ffffff' : dark ? '#111111' : '#ffffff' }] }, w.update),
        ),
        h(
          Pressable,
          { style: s.button, accessibilityRole: 'button', onPress: close },
          h(Text, { style: [s.buttonText, { color: fg }] }, w.notNow),
        ),
      ),
    ),
  );
}

const s = {
  scrim: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.4)' },
  fill: { flex: 1 },
  sheet: { borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingHorizontal: 24, paddingTop: 24, paddingBottom: 32, alignItems: 'center' },
  icon: { width: 56, height: 56, borderRadius: 12, marginBottom: 16 },
  title: { fontSize: 20, fontWeight: '600', textAlign: 'center', marginBottom: 8 },
  line: { fontSize: 16, lineHeight: 22, textAlign: 'center', opacity: 0.8, marginBottom: 24 },
  button: { alignSelf: 'stretch', minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  buttonText: { fontSize: 17, fontWeight: '600' },
};
