import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';

// The morning brief notification is a LOCAL daily notification scheduled on
// the phone itself: no push server, no Expo push token, nothing leaves the
// device. Tapping it opens the Brief screen, which then fetches from SANA.

const PREF_KEY = 'sana_brief_notification'; // JSON: { enabled, hour, minute }
export const BRIEF_NOTIFICATION_ID = 'sana-morning-brief';
const DEFAULT_PREF = { enabled: false, hour: 7, minute: 30 };

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

export const getBriefPref = async () => {
  try {
    const raw = await AsyncStorage.getItem(PREF_KEY);
    return raw ? { ...DEFAULT_PREF, ...JSON.parse(raw) } : DEFAULT_PREF;
  } catch (e) {
    return DEFAULT_PREF;
  }
};

const ensurePermission = async () => {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  const asked = await Notifications.requestPermissionsAsync();
  return asked.granted;
};

// Saves the preference and (re)schedules the daily notification.
// Returns the saved pref; enabled comes back false if permission was refused.
export const setBriefPref = async (pref) => {
  const next = { ...DEFAULT_PREF, ...pref };
  await Notifications.cancelScheduledNotificationAsync(BRIEF_NOTIFICATION_ID).catch(() => {});
  if (next.enabled) {
    if (!(await ensurePermission())) {
      next.enabled = false;
    } else {
      await Notifications.scheduleNotificationAsync({
        identifier: BRIEF_NOTIFICATION_ID,
        content: {
          title: 'Your morning brief is ready',
          body: "Tap to see today's schedule and tasks.",
          data: { screen: 'brief' },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DAILY,
          hour: next.hour,
          minute: next.minute,
        },
      });
    }
  }
  await AsyncStorage.setItem(PREF_KEY, JSON.stringify(next));
  return next;
};

// Calls onOpenBrief when the user taps the brief notification, including the
// tap that launched the app from closed. Returns an unsubscribe function.
export const listenForBriefTaps = (onOpenBrief) => {
  const isBrief = (response) =>
    response && response.notification.request.content.data && response.notification.request.content.data.screen === 'brief';

  Notifications.getLastNotificationResponseAsync()
    .then((response) => {
      if (isBrief(response)) {
        onOpenBrief();
        // So a later relaunch doesn't reopen the brief from the same old tap.
        if (Notifications.clearLastNotificationResponseAsync) {
          Notifications.clearLastNotificationResponseAsync().catch(() => {});
        }
      }
    })
    .catch(() => {});

  const sub = Notifications.addNotificationResponseReceivedListener((response) => {
    if (isBrief(response)) onOpenBrief();
  });
  return () => sub.remove();
};
