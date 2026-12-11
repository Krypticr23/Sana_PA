import React, { useState, useEffect, useCallback } from 'react';
import { View, Text, TouchableOpacity, ScrollView, StyleSheet, SafeAreaView, RefreshControl } from 'react-native';
import { getBrief } from '../services/api';

const timeOf = (iso) => (iso && iso.length > 10 ? iso.slice(11, 16) : '');

const greeting = () => {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
};

export default function BriefScreen({ onClose }) {
  const [brief, setBrief] = useState(null);
  const [summary, setSummary] = useState(null);
  const [summaryState, setSummaryState] = useState('loading'); // loading | done | failed
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setSummaryState('loading');
    setSummary(null);
    try {
      // Show the facts straight away, then let the model write the summary.
      setBrief(await getBrief(false));
      setError(null);
    } catch (e) {
      console.log('[SANA] getBrief error:', e.message);
      setError('Could not reach SANA. Check the server in Settings.');
      setSummaryState('failed');
      return;
    } finally {
      setLoading(false);
    }
    try {
      const full = await getBrief(true);
      setSummary(full.summary);
      setSummaryState(full.summary ? 'done' : 'failed');
    } catch (e) {
      console.log('[SANA] brief summary error:', e.message);
      setSummaryState('failed');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const events = (brief && brief.events) || [];
  const overdue = (brief && brief.tasks_overdue) || [];
  const dueToday = (brief && brief.tasks_due_today) || [];
  const available = (brief && brief.available) || {};

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Morning brief</Text>
        <TouchableOpacity onPress={onClose} style={styles.closeBtn} activeOpacity={0.6} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Text style={styles.closeText}>X</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor="#888" />}
      >
        {error ? (
          <Text style={styles.error}>{error}</Text>
        ) : (
          <>
            <Text style={styles.greeting}>{greeting()}</Text>
            {brief && <Text style={styles.date}>{brief.weekday + ', ' + brief.date}</Text>}

            <View style={styles.summaryCard}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>S</Text>
              </View>
              <Text style={styles.summaryText}>
                {summaryState === 'loading'
                  ? 'SANA is writing your brief...'
                  : summaryState === 'failed'
                  ? 'SANA could not write a summary right now. Your day is below.'
                  : summary}
              </Text>
            </View>

            <Text style={styles.section}>Schedule</Text>
            <View style={styles.card}>
              {available.calendar === false ? (
                <Text style={styles.muted}>Calendar is only available on the Mac server.</Text>
              ) : events.length === 0 ? (
                <Text style={styles.muted}>{brief ? 'Nothing on the calendar today.' : ' '}</Text>
              ) : (
                events.map((ev, i) => (
                  <View key={ev.id || i} style={[styles.row, i > 0 && styles.rowBorder]}>
                    <Text style={styles.time}>{ev.all_day ? 'All day' : timeOf(ev.start)}</Text>
                    <View style={styles.flex}>
                      <Text style={styles.itemTitle}>{ev.title}</Text>
                      {ev.location ? <Text style={styles.itemMeta}>{ev.location}</Text> : null}
                    </View>
                  </View>
                ))
              )}
            </View>

            {overdue.length > 0 && (
              <>
                <Text style={[styles.section, styles.overdueLabel]}>Overdue</Text>
                <View style={styles.card}>
                  {overdue.map((t, i) => (
                    <View key={t.id} style={[styles.row, i > 0 && styles.rowBorder]}>
                      <Text style={[styles.time, styles.overdueText]}>{t.due.slice(5, 10)}</Text>
                      <Text style={[styles.itemTitle, styles.flex]}>{t.title}</Text>
                    </View>
                  ))}
                </View>
              </>
            )}

            <Text style={styles.section}>Due today</Text>
            <View style={styles.card}>
              {available.reminders === false ? (
                <Text style={styles.muted}>Reminders are only available on the Mac server.</Text>
              ) : dueToday.length === 0 ? (
                <Text style={styles.muted}>{brief ? 'No tasks due today.' : ' '}</Text>
              ) : (
                dueToday.map((t, i) => (
                  <View key={t.id} style={[styles.row, i > 0 && styles.rowBorder]}>
                    <Text style={styles.time}>{timeOf(t.due) || 'Today'}</Text>
                    <Text style={[styles.itemTitle, styles.flex]}>{t.title}</Text>
                  </View>
                ))
              )}
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#1f1f1f',
  },
  title: { color: '#fff', fontSize: 22, fontWeight: '700' },
  closeBtn: { width: 30, height: 30, borderRadius: 15, justifyContent: 'center', alignItems: 'center', backgroundColor: '#1a1a1a' },
  closeText: { color: '#fff', fontSize: 14 },

  content: { padding: 16, paddingBottom: 40 },
  error: { color: '#ef4444', fontSize: 14, textAlign: 'center', paddingVertical: 40 },
  greeting: { color: '#fff', fontSize: 28, fontWeight: '600', marginTop: 8 },
  date: { color: '#888', fontSize: 15, marginTop: 4, marginBottom: 18 },

  summaryCard: { flexDirection: 'row', backgroundColor: '#1a1a1a', borderRadius: 18, padding: 14, alignItems: 'flex-start' },
  avatar: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#2a2a2a', justifyContent: 'center', alignItems: 'center', marginRight: 10 },
  avatarText: { color: '#fff', fontSize: 13, fontWeight: '600' },
  summaryText: { flex: 1, color: '#f5f5f5', fontSize: 15, lineHeight: 22 },

  section: {
    color: '#666',
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 1.5,
    textTransform: 'uppercase',
    marginTop: 22,
    marginBottom: 10,
    paddingHorizontal: 4,
  },
  overdueLabel: { color: '#ef4444' },
  card: { backgroundColor: '#0f0f0f', borderRadius: 14, paddingHorizontal: 16, paddingVertical: 6, borderWidth: StyleSheet.hairlineWidth, borderColor: '#222' },
  row: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 10 },
  rowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#222' },
  time: { color: '#22c55e', fontSize: 13, fontWeight: '600', width: 64, marginTop: 1 },
  overdueText: { color: '#ef4444' },
  itemTitle: { color: '#f5f5f5', fontSize: 15 },
  itemMeta: { color: '#666', fontSize: 12, marginTop: 2 },
  muted: { color: '#555', fontSize: 14, paddingVertical: 10, fontStyle: 'italic' },
});
