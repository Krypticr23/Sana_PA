import React, { useState, useEffect, useCallback } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getBrief } from '../services/api';
import { useStyles, useTheme, type, radius } from '../theme';
import Sheet from '../components/Sheet';
import Skeleton from '../components/Skeleton';
import Orb from '../components/Orb';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const timeOf = (iso) => (iso && iso.length > 10 ? iso.slice(11, 16) : '');
const longDate = (iso) => {
  const [, m, d] = iso.split('-');
  return Number(d) + ' ' + MONTHS[Number(m) - 1];
};
const greeting = () => {
  const h = new Date().getHours();
  if (h < 5) return 'Up late';
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
};

function Stat({ icon, value, label, tint, styles, colors }) {
  return (
    <View style={styles.stat} accessible accessibilityLabel={value + ' ' + label}>
      <View style={[styles.statIcon, { backgroundColor: tint.soft }]}>
        <Ionicons name={icon} size={16} color={tint.fg} />
      </View>
      <Text style={[styles.statValue, value > 0 && tint.strong && { color: tint.fg }]}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

export default function BriefScreen({ onClose }) {
  const styles = useStyles(makeStyles);
  const { colors } = useTheme();
  const [brief, setBrief] = useState(null);
  const [summary, setSummary] = useState(null);
  const [summaryState, setSummaryState] = useState('loading'); // loading | done | failed
  const [summaryError, setSummaryError] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);

  const loadSummary = useCallback(async () => {
    setSummaryState('loading');
    setSummaryError(null);
    try {
      const full = await getBrief(true);
      setSummary(full.summary);
      setSummaryState(full.summary ? 'done' : 'failed');
      if (!full.summary && full.summary_error) setSummaryError(full.summary_error);
    } catch (e) {
      console.log('[SANA] brief summary error:', e.message);
      setSummaryState('failed');
    }
  }, []);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      // Show the facts straight away, then let the model write the summary.
      setBrief(await getBrief(false));
      setError(null);
    } catch (e) {
      console.log('[SANA] getBrief error:', e.message);
      setError("Couldn't reach SANA. Check the server in Settings.");
      setRefreshing(false);
      return;
    }
    setRefreshing(false);
    loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    load();
  }, [load]);

  const events = (brief && brief.events) || [];
  const overdue = (brief && brief.tasks_overdue) || [];
  const dueToday = (brief && brief.tasks_due_today) || [];
  const available = (brief && brief.available) || {};
  const allDay = events.filter((e) => e.all_day);
  const timed = events.filter((e) => !e.all_day);

  const tints = {
    accent: { fg: colors.accentText, soft: colors.accentSoft },
    success: { fg: colors.success, soft: colors.successSoft },
    danger: { fg: colors.danger, soft: colors.dangerSoft, strong: true },
  };

  return (
    <Sheet title="Today" onClose={onClose}>
      <ScrollView style={styles.flex} contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={load} tintColor={colors.textMuted} />}>
        {error ? (
          <View style={styles.stateBox}>
            <View style={[styles.stateIcon, { backgroundColor: colors.dangerSoft }]}>
              <Ionicons name="cloud-offline-outline" size={26} color={colors.danger} />
            </View>
            <Text style={styles.stateTitle}>Can't load your brief</Text>
            <Text style={styles.stateText}>{error}</Text>
            <Pressable onPress={load} style={({ pressed }) => [styles.pill, pressed && styles.pressed]} accessibilityRole="button">
              <Ionicons name="refresh" size={15} color={colors.onAccent} />
              <Text style={styles.pillText}>Try again</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <Text style={styles.greeting} accessibilityRole="header">{greeting() + ', Krishna'}</Text>
            {brief ? <Text style={styles.date}>{brief.weekday + ', ' + longDate(brief.date)}</Text> : <Skeleton width={160} height={16} style={styles.dateSkeleton} />}

            <View style={styles.stats}>
              <Stat icon="calendar-outline" value={events.length} label={events.length === 1 ? 'event' : 'events'} tint={tints.accent} styles={styles} colors={colors} />
              <Stat icon="checkbox-outline" value={dueToday.length} label="due today" tint={tints.success} styles={styles} colors={colors} />
              <Stat icon="alert-circle-outline" value={overdue.length} label="overdue" tint={tints.danger} styles={styles} colors={colors} />
            </View>

            <View style={styles.summaryCard}>
              <View style={styles.summaryHeader}>
                <Orb size={22} pulse={summaryState === 'loading'} />
                <Text style={styles.summaryLabel}>SANA's take</Text>
              </View>
              {summaryState === 'loading' ? (
                <View accessibilityLabel="SANA is writing your brief">
                  <Skeleton width="96%" height={14} />
                  <Skeleton width="88%" height={14} style={styles.lineGap} />
                  <Skeleton width="64%" height={14} style={styles.lineGap} />
                </View>
              ) : summaryState === 'failed' ? (
                <View>
                  <Text style={styles.summaryMuted}>
                    {summaryError && summaryError.includes("isn't available")
                      ? "SANA's model is still loading or downloading. Your day is below."
                      : "SANA couldn't write a summary right now. Your day is below."}
                  </Text>
                  <Pressable onPress={loadSummary} style={({ pressed }) => [styles.ghostPill, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel="Try the summary again">
                    <Ionicons name="refresh" size={14} color={colors.text} />
                    <Text style={styles.ghostPillText}>Try again</Text>
                  </Pressable>
                </View>
              ) : (
                <Text style={styles.summaryText} selectable>{summary}</Text>
              )}
            </View>

            <Text style={styles.sectionTitle}>Schedule</Text>
            <View style={styles.card}>
              {!brief ? (
                <View style={styles.padded}>
                  <Skeleton width="70%" height={14} />
                  <Skeleton width="45%" height={14} style={styles.lineGap} />
                </View>
              ) : available.calendar === false ? (
                <Text style={styles.muted}>The calendar is only available on the Mac server.</Text>
              ) : events.length === 0 ? (
                <View style={styles.emptyRow}>
                  <Ionicons name="cafe-outline" size={18} color={colors.textMuted} />
                  <Text style={styles.emptyText}>Nothing scheduled. Enjoy the open day.</Text>
                </View>
              ) : (
                <View style={styles.padded}>
                  {allDay.map((ev, i) => (
                    <View key={ev.id || 'ad' + i} style={styles.allDay}>
                      <Text style={styles.allDayText} numberOfLines={1}>{'All day · ' + ev.title}</Text>
                    </View>
                  ))}
                  {timed.map((ev, i) => (
                    <View key={ev.id || i} style={styles.timelineRow}>
                      <View style={styles.timeCol}>
                        <Text style={styles.timeStart}>{timeOf(ev.start)}</Text>
                        <Text style={styles.timeEnd}>{timeOf(ev.end)}</Text>
                      </View>
                      <View style={styles.rail}>
                        <View style={styles.railDot} />
                        {i < timed.length - 1 && <View style={styles.railLine} />}
                      </View>
                      <View style={styles.eventBody}>
                        <Text style={styles.eventTitle}>{ev.title}</Text>
                        {ev.location ? (
                          <View style={styles.locRow}>
                            <Ionicons name="location-outline" size={12} color={colors.textMuted} />
                            <Text style={styles.eventMeta} numberOfLines={1}>{ev.location}</Text>
                          </View>
                        ) : null}
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </View>

            {overdue.length > 0 && (
              <>
                <Text style={[styles.sectionTitle, { color: colors.danger }]}>Overdue</Text>
                <View style={styles.card}>
                  {overdue.map((t, i) => (
                    <View key={t.id}>
                      {i > 0 && <View style={styles.divider} />}
                      <View style={styles.taskRow}>
                        <Ionicons name="alert-circle" size={18} color={colors.danger} />
                        <Text style={styles.taskTitle}>{t.title}</Text>
                        <Text style={[styles.taskMeta, { color: colors.danger }]}>{longDate(t.due.slice(0, 10))}</Text>
                      </View>
                    </View>
                  ))}
                </View>
              </>
            )}

            <Text style={styles.sectionTitle}>Due today</Text>
            <View style={styles.card}>
              {!brief ? (
                <View style={styles.padded}>
                  <Skeleton width="60%" height={14} />
                </View>
              ) : available.reminders === false ? (
                <Text style={styles.muted}>Reminders are only available on the Mac server.</Text>
              ) : dueToday.length === 0 ? (
                <View style={styles.emptyRow}>
                  <Ionicons name="checkmark-circle-outline" size={18} color={colors.textMuted} />
                  <Text style={styles.emptyText}>No tasks due today.</Text>
                </View>
              ) : (
                dueToday.map((t, i) => (
                  <View key={t.id}>
                    {i > 0 && <View style={styles.divider} />}
                    <View style={styles.taskRow}>
                      <Ionicons name="ellipse-outline" size={18} color={colors.textMuted} />
                      <Text style={styles.taskTitle}>{t.title}</Text>
                      {timeOf(t.due) && timeOf(t.due) !== '00:00' ? <Text style={styles.taskMeta}>{timeOf(t.due)}</Text> : null}
                    </View>
                  </View>
                ))
              )}
            </View>
          </>
        )}
      </ScrollView>
    </Sheet>
  );
}

const makeStyles = (c) =>
  StyleSheet.create({
    flex: { flex: 1 },
    pressed: { opacity: 0.7 },
    content: { paddingHorizontal: 16, paddingBottom: 48, flexGrow: 1 },

    greeting: { ...type.display, color: c.text, marginTop: 4, marginHorizontal: 4 },
    date: { ...type.callout, color: c.textMuted, marginTop: 4, marginHorizontal: 4 },
    dateSkeleton: { marginTop: 8, marginHorizontal: 4 },

    stats: { flexDirection: 'row', marginTop: 20, marginHorizontal: -4 },
    stat: { flex: 1, backgroundColor: c.surface, borderRadius: radius.md, padding: 12, marginHorizontal: 4 },
    statIcon: { width: 30, height: 30, borderRadius: 9, alignItems: 'center', justifyContent: 'center', marginBottom: 10 },
    statValue: { fontSize: 24, fontWeight: '700', color: c.text, fontVariant: ['tabular-nums'] },
    statLabel: { ...type.caption, color: c.textMuted, marginTop: 1 },

    summaryCard: { backgroundColor: c.surface, borderRadius: radius.lg, padding: 16, marginTop: 12, borderWidth: 1, borderColor: c.accentSoft },
    summaryHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
    summaryLabel: { ...type.overline, color: c.accentText, marginLeft: 8 },
    summaryText: { ...type.body, color: c.text },
    summaryMuted: { ...type.callout, color: c.textMuted },
    lineGap: { marginTop: 9 },
    ghostPill: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', marginTop: 12, backgroundColor: c.surfaceAlt, paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.pill },
    ghostPillText: { ...type.caption, fontWeight: '600', color: c.text, marginLeft: 5 },

    sectionTitle: { ...type.overline, color: c.textFaint, marginTop: 26, marginBottom: 8, marginHorizontal: 6 },
    card: { backgroundColor: c.surface, borderRadius: radius.md, overflow: 'hidden' },
    padded: { padding: 14 },
    divider: { height: StyleSheet.hairlineWidth, backgroundColor: c.border, marginLeft: 44 },
    muted: { ...type.callout, color: c.textMuted, padding: 14 },
    emptyRow: { flexDirection: 'row', alignItems: 'center', padding: 14 },
    emptyText: { ...type.callout, color: c.textMuted, marginLeft: 10 },

    allDay: { backgroundColor: c.accentSoft, borderRadius: radius.sm, paddingHorizontal: 12, paddingVertical: 8, marginBottom: 10 },
    allDayText: { ...type.caption, fontWeight: '600', color: c.accentText },
    timelineRow: { flexDirection: 'row', minHeight: 54 },
    timeCol: { width: 52 },
    timeStart: { ...type.caption, fontWeight: '700', color: c.text, fontVariant: ['tabular-nums'] },
    timeEnd: { ...type.caption, color: c.textFaint, marginTop: 2, fontVariant: ['tabular-nums'] },
    rail: { width: 20, alignItems: 'center' },
    railDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: c.accent, marginTop: 4 },
    railLine: { flex: 1, width: 2, backgroundColor: c.border, marginTop: 4, marginBottom: -2 },
    eventBody: { flex: 1, paddingLeft: 8, paddingBottom: 14 },
    eventTitle: { ...type.callout, fontWeight: '600', color: c.text },
    locRow: { flexDirection: 'row', alignItems: 'center', marginTop: 3 },
    eventMeta: { ...type.caption, color: c.textMuted, marginLeft: 4, flexShrink: 1 },

    taskRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 13 },
    taskTitle: { ...type.callout, color: c.text, flex: 1, marginLeft: 12 },
    taskMeta: { ...type.caption, color: c.textMuted, marginLeft: 8 },

    stateBox: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 80, paddingHorizontal: 28 },
    stateIcon: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
    stateTitle: { ...type.headline, color: c.text, marginBottom: 6 },
    stateText: { ...type.callout, color: c.textMuted, textAlign: 'center' },
    pill: { flexDirection: 'row', alignItems: 'center', marginTop: 18, backgroundColor: c.accent, paddingHorizontal: 16, paddingVertical: 10, borderRadius: radius.pill },
    pillText: { ...type.callout, fontWeight: '600', color: c.onAccent, marginLeft: 6 },
  });
