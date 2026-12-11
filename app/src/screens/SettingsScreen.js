import React, { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import {
  SERVERS,
  checkHealth,
  setServer,
  setCustomUrl,
  clearCustomUrl,
  getCustomUrl,
  getFacts,
  deleteFact,
} from '../services/api';
import { getBriefPref, setBriefPref } from '../services/notifications';
import { useStyles, useTheme, type, radius } from '../theme';
import { tap, success } from '../haptics';
import Sheet from '../components/Sheet';
import IconButton from '../components/IconButton';

const pad2 = (n) => String(n).padStart(2, '0');

function Section({ title, footer, children, styles }) {
  return (
    <View style={styles.section}>
      {title ? <Text style={styles.sectionTitle}>{title}</Text> : null}
      <View style={styles.card}>{children}</View>
      {footer ? <Text style={styles.sectionFooter}>{footer}</Text> : null}
    </View>
  );
}

// Leading rounded-square icon, like iOS Settings.
function RowIcon({ name, tint, styles }) {
  return (
    <View style={[styles.rowIcon, { backgroundColor: tint }]}>
      <Ionicons name={name} size={16} color="#fff" />
    </View>
  );
}

export default function SettingsScreen({ onClose, currentServerId, onServerChanged, onDeleteAll }) {
  const styles = useStyles(makeStyles);
  const { colors, pref, setPref } = useTheme();
  const [statuses, setStatuses] = useState({});
  const [customUrl, setCustomUrlInput] = useState('');
  const [briefPref, setBriefPrefState] = useState({ enabled: false, hour: 7, minute: 30 });
  const [facts, setFacts] = useState([]);

  useEffect(() => {
    getCustomUrl().then(setCustomUrlInput).catch(() => {});
    getBriefPref().then(setBriefPrefState).catch(() => {});
    getFacts().then(setFacts).catch(() => setFacts([]));
    // Probe every server in parallel so the dots fill in together.
    Object.values(SERVERS).forEach((s) => {
      checkHealth(s.url).then((r) => setStatuses((prev) => ({ ...prev, [s.id]: r.status })));
    });
  }, []);

  const selectServer = async (id) => {
    tap();
    try {
      await setServer(id);
      onServerChanged(id);
    } catch (e) {
      Alert.alert('Error', 'Failed to switch server');
    }
  };

  const saveCustom = async () => {
    if (!customUrl.trim()) {
      Alert.alert('Empty URL', 'Enter a server URL first, like http://100.x.x.x:8000');
      return;
    }
    try {
      await setCustomUrl(customUrl.trim());
      success();
      onServerChanged('custom');
    } catch (e) {
      Alert.alert('Error', 'Failed to save URL');
    }
  };

  const clearCustom = async () => {
    try {
      await clearCustomUrl();
      setCustomUrlInput('');
      await setServer('tunnel');
      onServerChanged('tunnel');
    } catch (e) {
      Alert.alert('Error', 'Failed to clear URL');
    }
  };

  const saveBrief = async (changes) => {
    try {
      const saved = await setBriefPref({ ...briefPref, ...changes });
      setBriefPrefState(saved);
      if (changes.enabled && !saved.enabled) {
        Alert.alert('Notifications are off', 'Allow notifications for SANA in your phone settings to get the morning brief.');
      }
    } catch (e) {
      Alert.alert('Error', 'Could not schedule the morning brief');
    }
  };

  // Step the brief time by 15 minutes, wrapping around midnight.
  const shiftBrief = (delta) => {
    const total = (briefPref.hour * 60 + briefPref.minute + delta + 1440) % 1440;
    saveBrief({ hour: Math.floor(total / 60), minute: total % 60 });
  };

  const forget = (fact) => {
    Alert.alert('Forget this?', '"' + fact.fact + '"', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Forget',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteFact(fact.id);
            setFacts((prev) => prev.filter((f) => f.id !== fact.id));
          } catch (e) {
            Alert.alert('Error', 'Failed to delete');
          }
        },
      },
    ]);
  };

  const statusColor = (s) => (s === 'online' ? colors.success : s === 'offline' ? colors.danger : colors.textFaint);
  const statusLabel = (s) => (s === 'online' ? 'Online' : s === 'offline' ? 'Offline' : 'Checking…');

  return (
    <Sheet title="Settings" onClose={onClose}>
      <ScrollView style={styles.flex} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Section title="Server" styles={styles} footer="SANA runs on your own machines. Nothing goes to the cloud.">
          {Object.values(SERVERS).map((s, i) => {
            const active = currentServerId === s.id;
            return (
              <View key={s.id}>
                {i > 0 && <View style={styles.divider} />}
                <Pressable
                  onPress={() => selectServer(s.id)}
                  style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={s.name + ', ' + s.description + ', ' + statusLabel(statuses[s.id])}
                >
                  <RowIcon name={s.id === 'jetson' ? 'hardware-chip-outline' : s.id === 'mac' ? 'laptop-outline' : 'globe-outline'} tint={colors.accent} styles={styles} />
                  <View style={styles.flex}>
                    <Text style={styles.rowTitle}>{s.name}</Text>
                    <View style={styles.statusRow}>
                      <View style={[styles.dot, { backgroundColor: statusColor(statuses[s.id]) }]} />
                      <Text style={styles.rowSub}>{statusLabel(statuses[s.id]) + ' · ' + s.description}</Text>
                    </View>
                  </View>
                  {active && <Ionicons name="checkmark-circle" size={22} color={colors.accentText} />}
                </Pressable>
              </View>
            );
          })}
        </Section>

        <Section title="Custom server" styles={styles}>
          <View style={styles.padded}>
            <TextInput
              style={styles.input}
              value={customUrl}
              onChangeText={setCustomUrlInput}
              placeholder="http://100.x.x.x:8000"
              placeholderTextColor={colors.textFaint}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              accessibilityLabel="Custom server URL"
            />
            <View style={styles.btnRow}>
              <Pressable onPress={saveCustom} style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]} accessibilityRole="button">
                <Text style={styles.primaryBtnText}>{currentServerId === 'custom' ? 'Update' : 'Use custom'}</Text>
              </Pressable>
              <Pressable onPress={clearCustom} style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]} accessibilityRole="button">
                <Text style={styles.secondaryBtnText}>Clear</Text>
              </Pressable>
            </View>
          </View>
        </Section>

        <Section title="Appearance" styles={styles}>
          <View style={styles.padded}>
            <View style={styles.segment} accessibilityRole="radiogroup">
              {[
                { id: 'system', label: 'System', icon: 'phone-portrait-outline' },
                { id: 'light', label: 'Light', icon: 'sunny-outline' },
                { id: 'dark', label: 'Dark', icon: 'moon-outline' },
              ].map((o) => {
                const on = pref === o.id;
                return (
                  <Pressable
                    key={o.id}
                    onPress={() => {
                      tap();
                      setPref(o.id);
                    }}
                    style={[styles.segmentItem, on && styles.segmentItemOn]}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={o.label + ' theme'}
                  >
                    <Ionicons name={o.icon} size={15} color={on ? colors.text : colors.textMuted} />
                    <Text style={[styles.segmentText, on && styles.segmentTextOn]}>{o.label}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </Section>

        <Section title="Morning brief" styles={styles} footer="A notification on this phone each morning. Tap it to see today's schedule and tasks.">
          <View style={styles.row}>
            <RowIcon name="sunny" tint={colors.warning} styles={styles} />
            <Text style={[styles.rowTitle, styles.flex]}>Daily notification</Text>
            <Switch
              value={briefPref.enabled}
              onValueChange={(v) => saveBrief({ enabled: v })}
              trackColor={{ true: colors.accent, false: colors.surfaceAlt }}
              thumbColor="#fff"
              accessibilityLabel="Daily morning brief notification"
            />
          </View>
          <View style={styles.divider} />
          <View style={[styles.row, !briefPref.enabled && styles.dimmed]}>
            <RowIcon name="time" tint={colors.textFaint} styles={styles} />
            <Text style={[styles.rowTitle, styles.flex]}>Time</Text>
            <IconButton name="remove" label="Fifteen minutes earlier" size={32} onPress={() => shiftBrief(-15)} />
            <Text style={styles.time} accessibilityLabel={'Brief time ' + pad2(briefPref.hour) + ':' + pad2(briefPref.minute)}>
              {pad2(briefPref.hour) + ':' + pad2(briefPref.minute)}
            </Text>
            <IconButton name="add" label="Fifteen minutes later" size={32} onPress={() => shiftBrief(15)} />
          </View>
        </Section>

        <Section title="What SANA remembers" styles={styles} footer="Tell SANA about yourself in chat, or ask it to forget something.">
          {facts.length === 0 ? (
            <View style={styles.row}>
              <RowIcon name="sparkles" tint={colors.accent} styles={styles} />
              <Text style={[styles.rowSub, styles.flex]}>Nothing saved yet.</Text>
            </View>
          ) : (
            facts.map((f, i) => (
              <View key={f.id}>
                {i > 0 && <View style={styles.divider} />}
                <View style={styles.row}>
                  <RowIcon name="sparkles" tint={colors.accent} styles={styles} />
                  <Text style={[styles.rowTitle, styles.flex]}>{f.fact}</Text>
                  <IconButton name="close" label={'Forget: ' + f.fact} variant="ghost" size={30} iconSize={16} color={colors.textFaint} onPress={() => forget(f)} />
                </View>
              </View>
            ))
          )}
        </Section>

        <Section title="Data" styles={styles}>
          <Pressable onPress={onDeleteAll} style={({ pressed }) => [styles.row, pressed && styles.pressed]} accessibilityRole="button">
            <RowIcon name="trash" tint={colors.danger} styles={styles} />
            <Text style={[styles.rowTitle, styles.dangerText, styles.flex]}>Delete all conversations</Text>
          </Pressable>
        </Section>

        <Text style={styles.about}>{'SANA ' + ((Constants.expoConfig && Constants.expoConfig.version) || '') + ' · Private by design'}</Text>
      </ScrollView>
    </Sheet>
  );
}

const makeStyles = (c) =>
  StyleSheet.create({
    flex: { flex: 1 },
    content: { paddingHorizontal: 16, paddingBottom: 48 },
    pressed: { opacity: 0.6 },
    dimmed: { opacity: 0.45 },

    section: { marginTop: 22 },
    sectionTitle: { ...type.overline, color: c.textFaint, marginBottom: 8, marginLeft: 6 },
    sectionFooter: { ...type.caption, color: c.textFaint, marginTop: 8, marginHorizontal: 6, lineHeight: 18 },
    card: { backgroundColor: c.surface, borderRadius: radius.md, overflow: 'hidden' },
    padded: { padding: 14 },

    row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 12, minHeight: 52 },
    rowIcon: { width: 30, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
    rowTitle: { ...type.callout, color: c.text },
    rowSub: { ...type.caption, color: c.textMuted, flexShrink: 1 },
    statusRow: { flexDirection: 'row', alignItems: 'center', marginTop: 2 },
    dot: { width: 7, height: 7, borderRadius: 4, marginRight: 6 },
    divider: { height: StyleSheet.hairlineWidth, backgroundColor: c.border, marginLeft: 56 },
    time: { ...type.headline, color: c.text, minWidth: 64, textAlign: 'center', fontVariant: ['tabular-nums'] },
    dangerText: { color: c.danger },

    input: {
      ...type.callout,
      color: c.text,
      backgroundColor: c.surfaceAlt,
      borderRadius: radius.sm,
      paddingHorizontal: 14,
      paddingVertical: 12,
      marginBottom: 12,
    },
    btnRow: { flexDirection: 'row' },
    primaryBtn: { flex: 1, backgroundColor: c.accent, borderRadius: radius.sm, paddingVertical: 12, alignItems: 'center', marginRight: 8 },
    primaryBtnText: { ...type.callout, fontWeight: '600', color: c.onAccent },
    secondaryBtn: { flex: 1, backgroundColor: c.surfaceAlt, borderRadius: radius.sm, paddingVertical: 12, alignItems: 'center' },
    secondaryBtnText: { ...type.callout, fontWeight: '600', color: c.text },

    segment: { flexDirection: 'row', backgroundColor: c.surfaceAlt, borderRadius: radius.sm, padding: 3 },
    segmentItem: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 9, borderRadius: 8 },
    segmentItemOn: { backgroundColor: c.surface, shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 2 },
    segmentText: { ...type.caption, fontWeight: '600', color: c.textMuted, marginLeft: 6 },
    segmentTextOn: { color: c.text },

    about: { ...type.caption, color: c.textFaint, textAlign: 'center', marginTop: 28 },
  });
