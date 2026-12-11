import { Platform } from 'react-native';
import * as Haptics from 'expo-haptics';

// Small wrappers so every call site is one word and never throws (web has no
// haptics, and a failed buzz should never break a tap).
const run = (fn) => {
  if (Platform.OS === 'web') return;
  fn().catch(() => {});
};

export const tap = () => run(() => Haptics.selectionAsync());
export const bump = () => run(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
export const success = () => run(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
export const warn = () => run(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning));
