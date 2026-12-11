import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  SafeAreaView,
  Alert,
  RefreshControl,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { getTasks, createTask, completeTask, deleteTask } from '../services/api';

// Local YYYY-MM-DD (toISOString would shift to UTC and break "today").
const isoDate = (d) => {
  const pad = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
};

const DUE_OPTIONS = [
  { id: 'none', label: 'No date', value: () => null },
  { id: 'today', label: 'Today', value: () => isoDate(new Date()) },
  { id: 'tomorrow', label: 'Tomorrow', value: () => isoDate(new Date(Date.now() + 86400000)) },
];

const formatDue = (due) => {
  if (!due) return null;
  const today = isoDate(new Date());
  const tomorrow = isoDate(new Date(Date.now() + 86400000));
  const day = due.slice(0, 10);
  const time = due.length > 10 && due.slice(11, 16) !== '00:00' ? ' ' + due.slice(11, 16) : '';
  if (day < today) return { text: 'Overdue · ' + day + time, overdue: true };
  if (day === today) return { text: 'Today' + time, overdue: false };
  if (day === tomorrow) return { text: 'Tomorrow' + time, overdue: false };
  return { text: day + time, overdue: false };
};

const errorMessage = (e) => {
  const status = e && e.response && e.response.status;
  if (status === 503) return 'Tasks only work on the Mac server. Switch servers in Settings.';
  if (status === 403) return 'The Mac needs Reminders permission. Run run_mac.sh and approve the prompt.';
  if (status === 401) return 'API key rejected. Check it in src/config.js.';
  return 'Could not reach SANA. Check the server in Settings.';
};

export default function TasksScreen({ onClose }) {
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [title, setTitle] = useState('');
  const [dueId, setDueId] = useState('none');
  const [adding, setAdding] = useState(false);
  const [doneIds, setDoneIds] = useState({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setTasks(await getTasks());
      setDoneIds({});
      setError(null);
    } catch (e) {
      console.log('[SANA] getTasks error:', e.message);
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleAdd = async () => {
    if (!title.trim() || adding) return;
    setAdding(true);
    try {
      const due = DUE_OPTIONS.find((o) => o.id === dueId).value();
      const task = await createTask(title.trim(), due);
      setTasks((prev) => [...prev, task]);
      setTitle('');
    } catch (e) {
      Alert.alert('Could not add task', errorMessage(e));
    } finally {
      setAdding(false);
    }
  };

  const handleToggle = async (task) => {
    const nowDone = !doneIds[task.id];
    // Optimistic: tick it straight away, roll back if the server says no.
    setDoneIds((prev) => ({ ...prev, [task.id]: nowDone }));
    try {
      await completeTask(task.id, nowDone);
    } catch (e) {
      setDoneIds((prev) => ({ ...prev, [task.id]: !nowDone }));
      Alert.alert('Could not update task', errorMessage(e));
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
            Alert.alert('Could not delete task', errorMessage(e));
          }
        },
      },
    ]);
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Tasks</Text>
        <TouchableOpacity onPress={onClose} style={styles.closeBtn} activeOpacity={0.6} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Text style={styles.closeText}>X</Text>
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.content}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor="#888" />}
          keyboardShouldPersistTaps="handled"
        >
          {error ? (
            <Text style={styles.error}>{error}</Text>
          ) : !loading && tasks.length === 0 ? (
            <Text style={styles.empty}>Nothing to do. Add a task below, or ask SANA in chat.</Text>
          ) : (
            tasks.map((task) => {
              const done = !!doneIds[task.id];
              const due = formatDue(task.due);
              return (
                <View key={task.id} style={styles.taskRow}>
                  <TouchableOpacity onPress={() => handleToggle(task)} style={[styles.check, done && styles.checkDone]} activeOpacity={0.6} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                    {done && <Text style={styles.checkMark}>✓</Text>}
                  </TouchableOpacity>
                  <View style={styles.flex}>
                    <Text style={[styles.taskTitle, done && styles.taskTitleDone]}>{task.title}</Text>
                    <Text style={styles.taskMeta}>
                      {due && <Text style={due.overdue ? styles.overdue : null}>{due.text + ' · '}</Text>}
                      {task.list}
                    </Text>
                  </View>
                  <TouchableOpacity onPress={() => handleDelete(task)} style={styles.deleteBtn} activeOpacity={0.5} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                    <Text style={styles.deleteText}>x</Text>
                  </TouchableOpacity>
                </View>
              );
            })
          )}
        </ScrollView>

        {!error && (
          <View style={styles.addWrapper}>
            <View style={styles.dueRow}>
              {DUE_OPTIONS.map((o) => (
                <TouchableOpacity key={o.id} onPress={() => setDueId(o.id)} style={[styles.dueChip, dueId === o.id && styles.dueChipActive]} activeOpacity={0.7}>
                  <Text style={[styles.dueChipText, dueId === o.id && styles.dueChipTextActive]}>{o.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={styles.inputContainer}>
              <TextInput
                style={styles.input}
                value={title}
                onChangeText={setTitle}
                placeholder="Add a task"
                placeholderTextColor="#5a5a5a"
                onSubmitEditing={handleAdd}
                returnKeyType="done"
              />
              <TouchableOpacity onPress={handleAdd} style={[styles.addBtn, (!title.trim() || adding) && styles.addBtnDisabled]} disabled={!title.trim() || adding} activeOpacity={0.6}>
                <Text style={styles.addBtnText}>+</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </KeyboardAvoidingView>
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

  content: { padding: 16, paddingBottom: 24 },
  error: { color: '#ef4444', fontSize: 14, textAlign: 'center', paddingVertical: 40, lineHeight: 20 },
  empty: { color: '#555', fontSize: 14, textAlign: 'center', paddingVertical: 40, fontStyle: 'italic' },

  taskRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0f0f0f',
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#222',
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginBottom: 8,
  },
  check: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: '#555', justifyContent: 'center', alignItems: 'center', marginRight: 12 },
  checkDone: { backgroundColor: '#22c55e', borderColor: '#22c55e' },
  checkMark: { color: '#000', fontSize: 13, fontWeight: '700' },
  taskTitle: { color: '#f5f5f5', fontSize: 15 },
  taskTitleDone: { color: '#555', textDecorationLine: 'line-through' },
  taskMeta: { color: '#666', fontSize: 12, marginTop: 3 },
  overdue: { color: '#ef4444' },
  deleteBtn: { width: 30, height: 30, justifyContent: 'center', alignItems: 'center' },
  deleteText: { color: '#555', fontSize: 20, fontWeight: '300' },

  addWrapper: { paddingHorizontal: 12, paddingTop: 8, paddingBottom: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#1f1f1f' },
  dueRow: { flexDirection: 'row', marginBottom: 8 },
  dueChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 12, backgroundColor: '#111', borderWidth: StyleSheet.hairlineWidth, borderColor: '#222', marginRight: 6 },
  dueChipActive: { backgroundColor: '#fff', borderColor: '#fff' },
  dueChipText: { color: '#aaa', fontSize: 13 },
  dueChipTextActive: { color: '#000', fontWeight: '600' },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#111',
    borderRadius: 24,
    paddingLeft: 18,
    paddingRight: 6,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#222',
  },
  input: { flex: 1, color: '#fff', fontSize: 15, paddingVertical: 8 },
  addBtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#fff', justifyContent: 'center', alignItems: 'center', marginLeft: 8 },
  addBtnDisabled: { backgroundColor: '#2a2a2a' },
  addBtnText: { color: '#000', fontSize: 20, fontWeight: '600', marginTop: -2 },
});
