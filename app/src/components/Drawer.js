import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useStyles, useTheme, type, radius, NATIVE_DRIVER } from '../theme';
import { tap } from '../haptics';
import IconButton from './IconButton';
import Orb from './Orb';

// The backend stores UTC timestamps without a zone ("2026-12-11T20:24:50");
// add the Z so they aren't misread as local time.
const parseUtc = (s) => new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : s + 'Z');

// Bucket conversations like a messaging app: Today, Yesterday, This week, Older.
function groupByDay(conversations) {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const day = 86400000;
  const groups = [
    { label: 'Today', items: [] },
    { label: 'Yesterday', items: [] },
    { label: 'Previous 7 days', items: [] },
    { label: 'Older', items: [] },
  ];
  conversations.forEach((c) => {
    const t = parseUtc(c.created_at).getTime();
    if (t >= startOfToday.getTime()) groups[0].items.push(c);
    else if (t >= startOfToday.getTime() - day) groups[1].items.push(c);
    else if (t >= startOfToday.getTime() - 7 * day) groups[2].items.push(c);
    else groups[3].items.push(c);
  });
  return groups.filter((g) => g.items.length > 0);
}

function NavRow({ icon, label, onPress, styles, colors }) {
  return (
    <Pressable
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [styles.navRow, pressed && styles.rowPressed]}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <View style={styles.navIcon}>
        <Ionicons name={icon} size={18} color={colors.accentText} />
      </View>
      <Text style={styles.navText}>{label}</Text>
      <Ionicons name="chevron-forward" size={16} color={colors.textFaint} />
    </Pressable>
  );
}

export default function Drawer({
  visible,
  onClose,
  conversations,
  activeId,
  onNewChat,
  onSelect,
  onDelete,
  onOpenBrief,
  onOpenTasks,
  onOpenSettings,
  serverName,
  serverStatus,
}) {
  const styles = useStyles(makeStyles);
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const panelWidth = Math.min(width * 0.84, 360);
  const anim = useRef(new Animated.Value(0)).current;
  const [mounted, setMounted] = useState(visible);

  // Keep the Modal mounted until the slide-out animation finishes.
  useEffect(() => {
    if (visible) {
      setMounted(true);
      Animated.timing(anim, { toValue: 1, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: NATIVE_DRIVER }).start();
    } else if (mounted) {
      Animated.timing(anim, { toValue: 0, duration: 200, easing: Easing.in(Easing.cubic), useNativeDriver: NATIVE_DRIVER }).start(() => setMounted(false));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const statusColor = serverStatus === 'online' ? colors.success : serverStatus === 'offline' ? colors.danger : colors.warning;
  const groups = groupByDay(conversations);

  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <SafeAreaProvider>
        <View style={styles.root}>
          <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.backdrop, opacity: anim }]}>
            <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close menu" />
          </Animated.View>

          <Animated.View
            style={[
              styles.panel,
              { width: panelWidth, transform: [{ translateX: anim.interpolate({ inputRange: [0, 1], outputRange: [-panelWidth, 0] }) }] },
            ]}
          >
            <SafeAreaView style={styles.flex} edges={['top', 'bottom', 'left']}>
              <View style={styles.header}>
                <Orb size={26} />
                <Text style={styles.logo}>SANA</Text>
                <View style={styles.flex} />
                <IconButton name="close" label="Close menu" onPress={onClose} />
              </View>

              <Pressable
                onPress={() => {
                  tap();
                  onNewChat();
                }}
                style={({ pressed }) => [styles.newChat, pressed && styles.newChatPressed]}
                accessibilityRole="button"
                accessibilityLabel="New chat"
              >
                <Ionicons name="create-outline" size={18} color={colors.onAccent} />
                <Text style={styles.newChatText}>New chat</Text>
              </Pressable>

              <View style={styles.navGroup}>
                <NavRow icon="sunny-outline" label="Today's brief" onPress={onOpenBrief} styles={styles} colors={colors} />
                <View style={styles.navDivider} />
                <NavRow icon="checkmark-done-outline" label="Tasks" onPress={onOpenTasks} styles={styles} colors={colors} />
              </View>

              <ScrollView style={styles.flex} contentContainerStyle={styles.listContent} showsVerticalScrollIndicator={false}>
                {groups.length === 0 ? (
                  <View style={styles.emptyBox}>
                    <Ionicons name="chatbubbles-outline" size={26} color={colors.textFaint} />
                    <Text style={styles.empty}>Your conversations will show up here</Text>
                  </View>
                ) : (
                  groups.map((g) => (
                    <View key={g.label}>
                      <Text style={styles.groupLabel}>{g.label}</Text>
                      {g.items.map((c) => {
                        const active = activeId === c.id;
                        return (
                          <View key={c.id} style={[styles.convo, active && styles.convoActive]}>
                            <Pressable
                              style={({ pressed }) => [styles.convoMain, pressed && styles.rowPressed]}
                              onPress={() => {
                                tap();
                                onSelect(c.id);
                              }}
                              accessibilityRole="button"
                              accessibilityLabel={'Open conversation: ' + c.preview}
                            >
                              <Text style={[styles.convoText, active && styles.convoTextActive]} numberOfLines={1}>
                                {c.preview}
                              </Text>
                            </Pressable>
                            <IconButton
                              name="trash-outline"
                              label={'Delete conversation: ' + c.preview}
                              variant="ghost"
                              size={32}
                              iconSize={16}
                              color={colors.textFaint}
                              onPress={() => onDelete(c.id, c.preview)}
                            />
                          </View>
                        );
                      })}
                    </View>
                  ))
                )}
              </ScrollView>

              <Pressable
                onPress={() => {
                  tap();
                  onOpenSettings();
                }}
                style={({ pressed }) => [styles.footer, pressed && styles.rowPressed]}
                accessibilityRole="button"
                accessibilityLabel="Settings"
              >
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>K</Text>
                </View>
                <View style={styles.flex}>
                  <Text style={styles.userName}>Krishna</Text>
                  <View style={styles.statusRow}>
                    <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
                    <Text style={styles.statusText}>{serverName + ' · Private'}</Text>
                  </View>
                </View>
                <Ionicons name="settings-outline" size={20} color={colors.textMuted} />
              </Pressable>
            </SafeAreaView>
          </Animated.View>
        </View>
      </SafeAreaProvider>
    </Modal>
  );
}

const makeStyles = (c) =>
  StyleSheet.create({
    flex: { flex: 1 },
    root: { flex: 1 },
    panel: {
      position: 'absolute',
      top: 0,
      bottom: 0,
      left: 0,
      backgroundColor: c.bg,
      borderTopRightRadius: radius.xl,
      borderBottomRightRadius: radius.xl,
      overflow: 'hidden',
    },
    header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 12, paddingBottom: 14 },
    logo: { ...type.headline, color: c.text, letterSpacing: 4, marginLeft: 10 },

    newChat: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      marginHorizontal: 16,
      paddingVertical: 13,
      borderRadius: radius.md,
      backgroundColor: c.accent,
    },
    newChatPressed: { backgroundColor: c.accentPressed },
    newChatText: { ...type.headline, fontSize: 16, color: c.onAccent, marginLeft: 8 },

    navGroup: { marginHorizontal: 16, marginTop: 14, borderRadius: radius.md, backgroundColor: c.surface, overflow: 'hidden' },
    navRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 12 },
    navIcon: { width: 30, height: 30, borderRadius: 9, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
    navText: { ...type.callout, flex: 1, color: c.text, fontWeight: '500' },
    navDivider: { height: StyleSheet.hairlineWidth, backgroundColor: c.border, marginLeft: 56 },
    rowPressed: { opacity: 0.6 },

    listContent: { paddingHorizontal: 12, paddingBottom: 12 },
    groupLabel: { ...type.overline, color: c.textFaint, paddingHorizontal: 8, paddingTop: 22, paddingBottom: 6 },
    convo: { flexDirection: 'row', alignItems: 'center', borderRadius: radius.sm, paddingLeft: 8, marginBottom: 2 },
    convoActive: { backgroundColor: c.surfaceAlt },
    convoMain: { flex: 1, paddingVertical: 10 },
    convoText: { ...type.callout, color: c.textMuted },
    convoTextActive: { color: c.text, fontWeight: '500' },
    emptyBox: { alignItems: 'center', paddingTop: 48 },
    empty: { ...type.caption, color: c.textFaint, marginTop: 8 },

    footer: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 20,
      paddingVertical: 14,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: c.border,
    },
    avatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
    avatarText: { ...type.headline, color: c.accentText },
    userName: { ...type.callout, fontWeight: '600', color: c.text },
    statusRow: { flexDirection: 'row', alignItems: 'center', marginTop: 2 },
    statusDot: { width: 7, height: 7, borderRadius: 4, marginRight: 6 },
    statusText: { ...type.caption, color: c.textMuted },
  });
