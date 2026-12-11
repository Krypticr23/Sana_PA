import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Alert, Animated, KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getTasks, createTask, completeTask, deleteTask } from '../services/api';
import { useStyles, useTheme, type, radius, NATIVE_DRIVER } from '../theme';
import { tap, success } from '../haptics';
import Sheet from '../components/Sheet';
import IconButton from '../components/IconButton';
import Skeleton from '../components/Skeleton';

// Local YYYY-MM-DD (toISOString would shift to UTC and break "today").
const isoDate = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const daysFromNow = (n) => isoDate(new Date(Date.now() + n * 86400000));
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const DUE_OPTIONS = [
  { id: 'none', label: 'Someday', icon: 'infinite-outline', value: () => null },
  { id: 'today', label: 'Today', icon: 'today-outline', value: () => daysFromNow(0) },
  { id: 'tomorrow', label: 'Tomorrow', icon: 'sunny-outline', value: () => daysFromNow(1) },
  { id: 'week', label: 'Next week', icon: 'calendar-outline', value: () => daysFromNow(7) },
];

// "Tomorrow 14:30", "3 Feb", "3 Feb 2027" (year only when it isn't this year).
const formatDue = (due) => {
  if (!due) return null;
  const day = due.slice(0, 10);
  const time = due.length > 10 && due.slice(11, 16) !== '00:00' ? ' ' + due.slice(11, 16) : '';
  if (day === daysFromNow(0)) return 'Today' + time;
  if (day === daysFromNow(1)) return 'Tomorrow' + time;
  if (day === daysFromNow(-1)) return 'Yesterday' + time;
  const [y, m, d] = day.split('-');
  const year = Number(y) === new Date().getFullYear() ? '' : ' ' + y;
  return Number(d) + ' ' + MONTHS[Number(m) - 1] + year + time;
};

const sectionOf = (task) => {
  if (!task.due) return 'someday';
  const day = task.due.slice(0, 10);
  const today = daysFromNow(0);
  if (day < today) return 'overdue';
  if (day === today) return 'today';
  return 'upcoming';
};

const SECTIONS = [
  { id: 'overdue', title: 'Overdue' },
  { id: 'today', title: 'Today' },
  { id: 'upcoming', title: 'Upcoming' },
  { id: 'someday', title: 'Someday' },
];

const errorMessage = (e) => {
  const status = e && e.response && e.response.status;
  if (status === 503) return 'Tasks live in Apple Reminders, so they only work on the Mac server. Switch servers in Settings.';
  if (status === 403) return 'The Mac needs permission to use Reminders. Run run_mac.sh and approve the prompt.';
  if (status === 401) return 'The API key was rejected. Check SANA_API_KEY in src/config.js.';
  return "Couldn't reach SANA. Check the server in Settings.";
};

function CheckCircle({ done, onPress, label, colors, styles }) {
  const scale = useRef(new Animated.Value(1)).current;
  const press = () => {
    Animated.sequence([
      Animated.timing(scale, { toValue: 0.8, duration: 80, useNativeDriver: NATIVE_DRIVER }),
      Animated.spring(scale, { toValue: 1, friction: 4, useNativeDriver: NATIVE_DRIVER }),
    ]).start();
    onPress();
  };
  return (
    <Pressable onPress={press} hitSlop={10} accessibilityRole="checkbox" accessibilityState={{ checked: done }} accessibilityLabel={label}>
      <Animated.View style={[styles.check, done && { backgroundColor: colors.success, borderColor: colors.success }, { transform: [{ scale }] }]}>
        {done && <Ionicons name="checkmark" size={15} color="#fff" />}
      </Animated.View>
    </Pressable>
  );
}

export default function TasksScreen({ onClose }) {
  const styles = useStyles(makeStyles);
  const { colors } = useTheme();
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [title, setTitle] = useState('');
  const [dueId, setDueId] = useState('none');
  const [adding, setAdding] = useState(false);
  const [doneIds, setDoneIds] = useState({});

  const load = useCallback(async (isRefresh) => {
    if (isRefresh) setRefreshing(true);
    try {
      setTasks(await getTasks());
      setDoneIds({});
      setError(null);
    } catch (e) {
      console.log('[SANA] getTasks error:', e.message);
      setError(errorMessage(e));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load(false);
  }, [load]);

  const handleAdd = async () => {
    if (!title.trim() || adding) return;
    setAdding(true);
    try {
      const due = DUE_OPTIONS.find((o) => o.id === dueId).value();
      const task = await createTask(title.trim(), due);
      success();
      setTasks((prev) => [...prev, task]);
      setTitle('');
    } catch (e) {
      Alert.alert("Couldn't add task", errorMessage(e));
    } finally {
      setAdding(false);
    }
  };

  const handleToggle = async (task) => {
    const nowDone = !doneIds[task.id];
    if (nowDone) success();
    else tap();
    // Optimistic: tick straight away, roll back if the server says no.
    setDoneIds((prev) => ({ ...prev, [task.id]: nowDone }));
    try {
      await completeTask(task.id, nowDone);
    } catch (e) {
      setDoneIds((prev) => ({ ...prev, [task.id]: !nowDone }));
      Alert.alert("Couldn't update task", errorMessage(e));
    }
  };

  const handleDelete = (task) => {
    Alert.alert('Delete task?', '"' + task.title + '" will be removed from Reminders.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteTask(task.id);
            setTasks((prev) => prev.filter((t) => t.id !== task.id));
          } catch (e) {
            Alert.alert("Couldn't delete task", errorMessage(e));
          }
        },
      },
    ]);
  };

  const open = tasks.filter((t) => !doneIds[t.id]);
  const overdueCount = open.filter((t) => sectionOf(t) === 'overdue').length;
  const subtitle = loading || error ? null : open.length === 0 ? 'All done' : open.length + ' open' + (overdueCount ? ' · ' + overdueCount + ' overdue' : '');

  const renderTask = (task) => {
    const done = !!doneIds[task.id];
    const due = formatDue(task.due);
    const overdue = sectionOf(task) === 'overdue' && !done;
    return (
      <View key={task.id} style={styles.task}>
        <CheckCircle done={done} onPress={() => handleToggle(task)} label={(done ? 'Mark not done: ' : 'Mark done: ') + task.title} colors={colors} styles={styles} />
        <View style={styles.taskBody}>
          <Text style={[styles.taskTitle, done && styles.taskTitleDone]}>{task.title}</Text>
          <View style={styles.metaRow}>
            {due && (
              <View style={styles.metaItem}>
                <Ionicons name="calendar-clear-outline" size={12} color={overdue ? colors.danger : colors.textMuted} />
                <Text style={[styles.meta, overdue && { color: colors.danger }]}>{due}</Text>
              </View>
            )}
            {task.priority === 'high' && (
              <View style={styles.metaItem}>
                <Ionicons name="flag" size={12} color={colors.danger} />
                <Text style={[styles.meta, { color: colors.danger }]}>High</Text>
              </View>
            )}
            {task.list ? <Text style={styles.listChip}>{task.list}</Text> : null}
          </View>
        </View>
        <IconButton name="trash-outline" label={'Delete ' + task.title} variant="ghost" size={32} iconSize={17} color={colors.textFaint} onPress={() => handleDelete(task)} />
      </View>
    );
  };

  return (
    <Sheet title="Tasks" subtitle={subtitle} onClose={onClose}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.content}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={colors.textMuted} />}
          keyboardShouldPersistTaps="handled"
        >
          {loading ? (
            [0, 1, 2, 3].map((i) => (
              <View key={i} style={styles.task}>
                <Skeleton width={24} height={24} round={12} />
                <View style={styles.taskBody}>
                  <Skeleton width={i % 2 ? '55%' : '72%'} height={15} />
                  <Skeleton width="30%" height={11} style={styles.skeletonGap} />
                </View>
              </View>
            ))
          ) : error ? (
            <View style={styles.stateBox}>
              <View style={[styles.stateIcon, { backgroundColor: colors.dangerSoft }]}>
                <Ionicons name="cloud-offline-outline" size={26} color={colors.danger} />
              </View>
              <Text style={styles.stateTitle}>Can't load tasks</Text>
              <Text style={styles.stateText}>{error}</Text>
              <Pressable onPress={() => load(true)} style={({ pressed }) => [styles.retry, pressed && styles.pressed]} accessibilityRole="button">
                <Ionicons name="refresh" size={15} color={colors.onAccent} />
                <Text style={styles.retryText}>Try again</Text>
              </Pressable>
            </View>
          ) : tasks.length === 0 ? (
            <View style={styles.stateBox}>
              <View style={[styles.stateIcon, { backgroundColor: colors.successSoft }]}>
                <Ionicons name="checkmark-done" size={28} color={colors.success} />
              </View>
              <Text style={styles.stateTitle}>All clear</Text>
              <Text style={styles.stateText}>Add a task below, or just tell SANA "remind me to…".</Text>
            </View>
          ) : (
            SECTIONS.map((s) => {
              const items = tasks.filter((t) => sectionOf(t) === s.id);
              if (items.length === 0) return null;
              return (
                <View key={s.id} style={styles.section}>
                  <View style={styles.sectionHeader}>
                    <Text style={[styles.sectionTitle, s.id === 'overdue' && { color: colors.danger }]}>{s.title}</Text>
                    <Text style={styles.sectionCount}>{items.length}</Text>
                  </View>
                  <View style={styles.card}>
                    {items.map((t, i) => (
                      <View key={t.id}>
                        {i > 0 && <View style={styles.divider} />}
                        {renderTask(t)}
                      </View>
                    ))}
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>

        {!error && (
          <View style={styles.composer}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} keyboardShouldPersistTaps="handled">
              {DUE_OPTIONS.map((o) => {
                const on = dueId === o.id;
                return (
                  <Pressable
                    key={o.id}
                    onPress={() => {
                      tap();
                      setDueId(o.id);
                    }}
                    style={[styles.chip, on && styles.chipOn]}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={'Due ' + o.label}
                  >
                    <Ionicons name={o.icon} size={14} color={on ? colors.onAccent : colors.textMuted} />
                    <Text style={[styles.chipText, on && styles.chipTextOn]}>{o.label}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
            <View style={styles.inputRow}>
              <TextInput
                style={styles.input}
                value={title}
                onChangeText={setTitle}
                placeholder="Add a task"
                placeholderTextColor={colors.textFaint}
                onSubmitEditing={handleAdd}
                returnKeyType="done"
                accessibilityLabel="New task title"
              />
              <IconButton name="arrow-up" label="Add task" variant="accent" disabled={!title.trim() || adding} onPress={handleAdd} />
            </View>
          </View>
        )}
      </KeyboardAvoidingView>
    </Sheet>
  );
}

const makeStyles = (c) =>
  StyleSheet.create({
    flex: { flex: 1 },
    pressed: { opacity: 0.7 },
    content: { paddingHorizontal: 16, paddingBottom: 24, flexGrow: 1 },

    section: { marginTop: 14 },
    sectionHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 8, marginHorizontal: 6 },
    sectionTitle: { ...type.overline, color: c.textFaint },
    sectionCount: { ...type.caption, color: c.textFaint, marginLeft: 8 },
    card: { backgroundColor: c.surface, borderRadius: radius.md, overflow: 'hidden' },
    divider: { height: StyleSheet.hairlineWidth, backgroundColor: c.border, marginLeft: 52 },

    task: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingLeft: 14, paddingRight: 6, minHeight: 56 },
    check: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.6, borderColor: c.textFaint, alignItems: 'center', justifyContent: 'center' },
    taskBody: { flex: 1, marginLeft: 14 },
    taskTitle: { ...type.callout, color: c.text },
    taskTitleDone: { color: c.textFaint, textDecorationLine: 'line-through' },
    metaRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginTop: 4 },
    metaItem: { flexDirection: 'row', alignItems: 'center', marginRight: 10 },
    meta: { ...type.caption, color: c.textMuted, marginLeft: 4 },
    listChip: { ...type.caption, fontSize: 12, color: c.textMuted, backgroundColor: c.surfaceAlt, paddingHorizontal: 7, paddingVertical: 1, borderRadius: 6, overflow: 'hidden' },
    skeletonGap: { marginTop: 8 },

    stateBox: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 60, paddingHorizontal: 28 },
    stateIcon: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
    stateTitle: { ...type.headline, color: c.text, marginBottom: 6 },
    stateText: { ...type.callout, color: c.textMuted, textAlign: 'center' },
    retry: { flexDirection: 'row', alignItems: 'center', marginTop: 18, backgroundColor: c.accent, paddingHorizontal: 16, paddingVertical: 10, borderRadius: radius.pill },
    retryText: { ...type.callout, fontWeight: '600', color: c.onAccent, marginLeft: 6 },

    composer: { paddingTop: 10, paddingBottom: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border, backgroundColor: c.bg },
    chips: { paddingHorizontal: 12, paddingBottom: 10 },
    chip: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.pill, backgroundColor: c.surface, marginRight: 8 },
    chipOn: { backgroundColor: c.accent },
    chipText: { ...type.caption, fontWeight: '600', color: c.textMuted, marginLeft: 5 },
    chipTextOn: { color: c.onAccent },
    inputRow: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 12, backgroundColor: c.surface, borderRadius: radius.xl, paddingLeft: 16, paddingRight: 6, paddingVertical: 6 },
    input: { ...type.callout, flex: 1, color: c.text, paddingVertical: 8 },
  });
