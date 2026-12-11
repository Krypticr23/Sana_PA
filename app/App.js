import React, { useState, useRef, useEffect, useCallback } from 'react';
import { AppState, Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAudioRecorder, RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, createAudioPlayer } from 'expo-audio';
import {
  sendMessage,
  streamMessage,
  newConversation,
  getConversations,
  loadConversation,
  deleteConversation,
  deleteAllConversations,
  getCurrentServerId,
  getServerInfo,
  transcribeAudio,
  speechSource,
  SERVERS,
} from './src/services/api';
import { listenForBriefTaps } from './src/services/notifications';
import { ThemeProvider, useStyles, useTheme, type, radius } from './src/theme';
import { bump, tap } from './src/haptics';
import TasksScreen from './src/screens/TasksScreen';
import BriefScreen from './src/screens/BriefScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import Drawer from './src/components/Drawer';
import MessageBubble from './src/components/MessageBubble';
import IconButton from './src/components/IconButton';
import Orb from './src/components/Orb';
import Toast from './src/components/Toast';

// react-native-web renders multiline inputs as a 2-row textarea; start at 1.
const WEB_SINGLE_ROW = Platform.OS === 'web' ? { rows: 1 } : {};

const SUGGESTIONS = [
  { icon: 'sunny-outline', title: 'Plan my day', text: 'Plan my day around my calendar and tasks' },
  { icon: 'checkbox-outline', title: 'My to-do list', text: "What's on my to-do list?" },
  { icon: 'alarm-outline', title: 'Set a reminder', text: 'Remind me to call mom tonight at 8' },
  { icon: 'calendar-outline', title: 'My week', text: 'Summarize my week' },
];

const greeting = () => {
  const h = new Date().getHours();
  if (h < 5) return 'Up late';
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
};

// Turn a failed send into a human sentence (the server's reason when it gave one).
const describeError = (error) => {
  const status = error.response && error.response.status;
  const detail = error.response && error.response.data && error.response.data.detail;
  if (status === 401) return 'The API key was rejected. Check SANA_API_KEY in src/config.js.';
  if (detail) return detail;
  return "Couldn't reach SANA. Check that the server is running, or pick another one in Settings.";
};

function Chat() {
  const styles = useStyles(makeStyles);
  const { colors, scheme } = useTheme();

  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [conversations, setConversations] = useState([]);
  const [activeConversationId, setActiveConversationId] = useState(null);
  const [currentServerId, setCurrentServerId] = useState('mac');
  const [server, setServerInfo] = useState({ status: 'checking', model: null });
  const [toast, setToast] = useState({ message: '', stamp: 0 });
  const [thinkMode, setThinkMode] = useState(false);
  const [voiceState, setVoiceState] = useState('idle'); // idle | recording | transcribing
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [speaking, setSpeaking] = useState(false);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const playerRef = useRef(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tasksOpen, setTasksOpen] = useState(false);
  const [briefOpen, setBriefOpen] = useState(false);

  const scrollRef = useRef(null);

  const refreshServer = useCallback(async () => {
    setServerInfo((prev) => ({ ...prev, status: 'checking' }));
    setServerInfo(await getServerInfo());
  }, []);

  useEffect(() => {
    getCurrentServerId()
      .then(setCurrentServerId)
      .catch(() => {});
    refreshServer();
    // Re-check when the app comes back to the foreground.
    const sub = AppState.addEventListener('change', (s) => s === 'active' && refreshServer());
    // Tapping the daily notification opens the brief (closing anything on top).
    const unlisten = listenForBriefTaps(() => {
      setDrawerOpen(false);
      setSettingsOpen(false);
      setTasksOpen(false);
      setTimeout(() => setBriefOpen(true), 350);
    });
    return () => {
      sub.remove();
      unlisten();
    };
  }, [refreshServer]);

  useEffect(() => {
    const t = setTimeout(() => scrollRef.current && scrollRef.current.scrollToEnd({ animated: true }), 80);
    return () => clearTimeout(t);
  }, [messages, loading]);

  const showToast = (message) => setToast({ message, stamp: Date.now() });

  // ---- Voice ----
  useEffect(() => {
    if (voiceState !== 'recording') return undefined;
    const started = Date.now();
    setRecordSeconds(0);
    const t = setInterval(() => setRecordSeconds(Math.floor((Date.now() - started) / 1000)), 250);
    return () => clearInterval(t);
  }, [voiceState]);

  const stopSpeaking = () => {
    const player = playerRef.current;
    playerRef.current = null;
    if (player) {
      try {
        player.pause();
        player.remove();
      } catch (e) {
        // Already released; nothing to stop.
      }
    }
    setSpeaking(false);
  };

  // Plays SANA's spoken version of `text` (Piper on the Mac).
  const speak = async (text) => {
    stopSpeaking();
    try {
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      const player = createAudioPlayer(await speechSource(text));
      playerRef.current = player;
      setSpeaking(true);
      player.addListener('playbackStatusUpdate', (st) => {
        if (st.didJustFinish && playerRef.current === player) stopSpeaking();
      });
      player.play();
    } catch (e) {
      console.log('[SANA] speak error:', e.message);
      setSpeaking(false);
      showToast("Couldn't play SANA's voice");
    }
  };

  const startRecording = async () => {
    stopSpeaking();
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Microphone is off', 'Allow microphone access for this app in your phone settings to talk to SANA.');
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      bump();
      setVoiceState('recording');
    } catch (e) {
      console.log('[SANA] record error:', e.message);
      setVoiceState('idle');
      showToast("Couldn't start the microphone");
    }
  };

  // Stops recording; with send=true transcribes it and sends it as a message
  // that SANA answers out loud.
  const finishRecording = async (sendIt) => {
    let uri = null;
    try {
      await recorder.stop();
      uri = recorder.uri;
    } catch (e) {
      console.log('[SANA] stop error:', e.message);
    }
    setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    if (!sendIt || !uri) {
      setVoiceState('idle');
      return;
    }
    tap();
    setVoiceState('transcribing');
    try {
      const text = await transcribeAudio(uri);
      setVoiceState('idle');
      if (!text) {
        showToast("Didn't catch that. Try again");
        return;
      }
      send(text, { speakReply: true });
    } catch (e) {
      console.log('[SANA] transcribe error:', e.message);
      setVoiceState('idle');
      Alert.alert("Couldn't understand that", describeError(e));
    }
  };

  // ---- Chat ----
  // The reply streams into the last message, which starts as an empty
  // placeholder (shown as typing dots plus any tool status).
  const updateReply = (fn) =>
    setMessages((prev) => {
      const last = prev[prev.length - 1];
      if (!last || last.role !== 'assistant' || !last.streaming) return prev;
      return [...prev.slice(0, -1), { ...last, ...fn(last) }];
    });

  const send = async (text, { speakReply = false } = {}) => {
    const userMessage = (text || '').trim();
    if (!userMessage || loading) return;
    bump();
    setInput('');
    setMessages((prev) => [
      ...prev.filter((m) => m.role !== 'error'),
      { role: 'user', content: userMessage },
      { role: 'assistant', content: '', streaming: true, status: null, thinking: '' },
    ]);
    setLoading(true);
    let gotEvents = false;
    try {
      const final = await streamMessage(userMessage, {
        think: thinkMode ? true : null,
        onEvent: (e) => {
          gotEvents = true;
          if (e.type === 'delta') updateReply((m) => ({ content: m.content + e.text, status: null }));
          else if (e.type === 'thinking') updateReply((m) => ({ thinking: m.thinking + e.text }));
          else if (e.type === 'status') updateReply(() => ({ status: e.text }));
          else if (e.type === 'reset') updateReply(() => ({ content: '' }));
        },
      }).catch(async (error) => {
        // Streaming unavailable (e.g. a proxy buffered it away): fall back to
        // the one-shot endpoint, unless the server already answered with an error.
        if (gotEvents || error.response) throw error;
        console.log('[SANA] stream failed, falling back:', error.message);
        const data = await sendMessage(userMessage);
        updateReply(() => ({ content: data.response }));
        return { response: data.response, conversation_id: data.conversation_id };
      });
      updateReply(() => ({ content: final.response, streaming: false, status: null, thoughtSeconds: final.thought_seconds }));
      if (speakReply && final.response) speak(final.response);
      if (!activeConversationId && final.conversation_id) setActiveConversationId(final.conversation_id);
      if (server.status !== 'online') refreshServer();
    } catch (error) {
      console.log('[SANA] send error:', error.message);
      setMessages((prev) => [
        ...prev.filter((m) => !(m.role === 'assistant' && m.streaming)),
        { role: 'error', content: describeError(error), retry: userMessage },
      ]);
    } finally {
      setLoading(false);
    }
  };

  // Retry re-sends the failed message without showing it twice.
  const retry = (text) => {
    setMessages((prev) => {
      const trimmed = prev.filter((m) => m.role !== 'error');
      const last = trimmed[trimmed.length - 1];
      return last && last.role === 'user' && last.content === text ? trimmed.slice(0, -1) : trimmed;
    });
    setTimeout(() => send(text), 0);
  };

  // ---- Drawer & screens ----
  const refreshConversations = async () => {
    try {
      const convos = await getConversations();
      setConversations(Array.isArray(convos) ? convos : []);
    } catch (e) {
      setConversations([]);
    }
  };

  const openDrawer = () => {
    setDrawerOpen(true);
    refreshConversations();
  };

  // Close the drawer first; iOS can't reliably show two modals at once.
  const openFromDrawer = (open) => {
    setDrawerOpen(false);
    setTimeout(open, 350);
  };

  const handleNewChat = async () => {
    try {
      await newConversation();
    } catch (e) {
      console.log('[SANA] newConversation error:', e.message);
    }
    setMessages([]);
    setActiveConversationId(null);
    setDrawerOpen(false);
  };

  const handleLoadConversation = async (convId) => {
    try {
      const history = await loadConversation(convId);
      setMessages((history || []).map((m) => ({ role: m.role, content: m.content })));
      setActiveConversationId(convId);
      setDrawerOpen(false);
    } catch (e) {
      Alert.alert('Error', "Couldn't load that conversation");
    }
  };

  const handleDeleteConversation = (convId, preview) => {
    Alert.alert('Delete conversation?', '"' + (preview || 'Conversation') + '" will be permanently deleted.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteConversation(convId);
            if (activeConversationId === convId) {
              setMessages([]);
              setActiveConversationId(null);
            }
            await refreshConversations();
          } catch (e) {
            Alert.alert('Error', 'Failed to delete conversation');
          }
        },
      },
    ]);
  };

  const handleDeleteAll = () => {
    Alert.alert('Delete all conversations?', 'This permanently deletes all chat history on this server.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete all',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteAllConversations();
            setMessages([]);
            setActiveConversationId(null);
            setConversations([]);
            showToast('All conversations deleted');
          } catch (e) {
            Alert.alert('Error', 'Failed to delete conversations');
          }
        },
      },
    ]);
  };

  const handleServerChanged = (id) => {
    setCurrentServerId(id);
    setMessages([]);
    setActiveConversationId(null);
    refreshServer();
    showToast('Switched to ' + (id === 'custom' ? 'custom server' : SERVERS[id].name));
  };

  const serverName = currentServerId === 'custom' ? 'Custom' : (SERVERS[currentServerId] || SERVERS.mac).name;
  const statusColor = server.status === 'online' ? colors.success : server.status === 'offline' ? colors.danger : colors.warning;
  const statusText =
    server.status === 'online' ? serverName + (server.model ? ' · ' + server.model : '') : server.status === 'offline' ? serverName + ' · offline' : 'Connecting…';
  const canSend = !!input.trim() && !loading;

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right', 'bottom']}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />

      {/* Header */}
      <View style={styles.header}>
        <IconButton name="menu" label="Open menu" variant="ghost" iconSize={22} onPress={openDrawer} />
        <Pressable style={styles.headerCenter} onPress={refreshServer} accessibilityRole="button" accessibilityLabel={'Server status: ' + statusText + '. Tap to recheck.'}>
          <Text style={styles.headerTitle}>SANA</Text>
          <View style={styles.statusRow}>
            <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
            <Text style={styles.statusText} numberOfLines={1}>{statusText}</Text>
          </View>
        </Pressable>
        <IconButton name="create-outline" label="New chat" variant="ghost" iconSize={21} onPress={handleNewChat} />
      </View>

      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {messages.length === 0 && !loading ? (
          <ScrollView contentContainerStyle={styles.empty} keyboardShouldPersistTaps="handled">
            <Orb size={64} glow />
            <Text style={styles.emptyTitle}>{greeting() + ', Krishna'}</Text>
            <Text style={styles.emptySubtitle}>How can I help today?</Text>
            <View style={styles.grid}>
              {SUGGESTIONS.map((s) => (
                <Pressable
                  key={s.title}
                  onPress={() => send(s.text)}
                  style={({ pressed }) => [styles.suggestion, pressed && styles.suggestionPressed]}
                  accessibilityRole="button"
                  accessibilityLabel={'Ask: ' + s.text}
                >
                  <View style={styles.suggestionIcon}>
                    <Ionicons name={s.icon} size={18} color={colors.accentText} />
                  </View>
                  <Text style={styles.suggestionTitle}>{s.title}</Text>
                  <Text style={styles.suggestionText} numberOfLines={2}>{s.text}</Text>
                </Pressable>
              ))}
            </View>
          </ScrollView>
        ) : (
          <ScrollView ref={scrollRef} style={styles.flex} contentContainerStyle={styles.messages} keyboardDismissMode="interactive" keyboardShouldPersistTaps="handled">
            {messages.map((m, i) => (
              <MessageBubble
                key={i}
                role={m.role}
                content={m.content}
                streaming={m.streaming}
                status={m.status}
                thinking={m.thinking}
                thoughtSeconds={m.thoughtSeconds}
                onCopied={() => showToast('Copied')}
                onRetry={m.retry ? () => retry(m.retry) : null}
                onSpeak={m.role === 'assistant' && !m.streaming && m.content ? () => speak(m.content) : null}
              />
            ))}
          </ScrollView>
        )}

        {/* Composer */}
        <View style={styles.composer}>
          {speaking && (
            <View style={styles.speakingBar} accessibilityLiveRegion="polite">
              <Ionicons name="volume-high" size={16} color={colors.accentText} />
              <Text style={styles.speakingText}>SANA is speaking…</Text>
              <Pressable onPress={stopSpeaking} style={({ pressed }) => [styles.speakingStop, pressed && { opacity: 0.6 }]} accessibilityRole="button" accessibilityLabel="Stop speaking">
                <Ionicons name="stop" size={12} color={colors.text} />
                <Text style={styles.speakingStopText}>Stop</Text>
              </Pressable>
            </View>
          )}
          {voiceState !== 'idle' ? (
            <View style={[styles.inputRow, styles.voiceRow]}>
              <IconButton
                name="close"
                label="Cancel recording"
                variant="soft"
                size={36}
                disabled={voiceState === 'transcribing'}
                onPress={() => finishRecording(false)}
              />
              <View style={styles.voiceCenter} accessibilityLiveRegion="polite">
                {voiceState === 'recording' ? (
                  <>
                    <View style={styles.recDot} />
                    <Text style={styles.voiceText}>{'Listening…  ' + Math.floor(recordSeconds / 60) + ':' + String(recordSeconds % 60).padStart(2, '0')}</Text>
                  </>
                ) : (
                  <Text style={styles.voiceText}>Transcribing…</Text>
                )}
              </View>
              <IconButton
                name="checkmark"
                label="Stop and send"
                variant="accent"
                iconSize={20}
                disabled={voiceState !== 'recording'}
                onPress={() => finishRecording(true)}
                haptic={false}
              />
            </View>
          ) : (
          <View style={styles.inputRow}>
            <IconButton
              name={thinkMode ? 'bulb' : 'bulb-outline'}
              label={thinkMode ? 'Think mode on. Tap to turn off' : 'Think harder: slower, more careful answers'}
              variant="ghost"
              size={34}
              iconSize={19}
              color={thinkMode ? colors.accentText : colors.textMuted}
              style={[styles.thinkBtn, thinkMode && styles.thinkBtnOn]}
              haptic={false}
              onPress={() => {
                tap();
                setThinkMode((on) => !on);
                showToast(thinkMode ? 'Think mode off' : 'Think mode on: slower, more careful answers');
              }}
            />
            <TextInput
              style={styles.input}
              value={input}
              onChangeText={setInput}
              placeholder={thinkMode ? 'Ask something hard' : 'Message SANA'}
              placeholderTextColor={colors.textFaint}
              multiline
              maxLength={2000}
              accessibilityLabel="Message SANA"
              {...WEB_SINGLE_ROW}
            />
            {input.trim() || loading ? (
              <IconButton name="arrow-up" label="Send message" variant="accent" iconSize={19} disabled={!canSend} onPress={() => send(input)} haptic={false} />
            ) : (
              <IconButton name="mic" label="Talk to SANA" variant="accent" iconSize={19} onPress={startRecording} haptic={false} />
            )}
          </View>
          )}
        </View>
      </KeyboardAvoidingView>

      <Toast message={toast.message} stamp={toast.stamp} />

      <Drawer
        visible={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        conversations={conversations}
        activeId={activeConversationId}
        onNewChat={handleNewChat}
        onSelect={handleLoadConversation}
        onDelete={handleDeleteConversation}
        onOpenBrief={() => openFromDrawer(() => setBriefOpen(true))}
        onOpenTasks={() => openFromDrawer(() => setTasksOpen(true))}
        onOpenSettings={() => openFromDrawer(() => setSettingsOpen(true))}
        serverName={serverName}
        serverStatus={server.status}
      />

      <Modal visible={settingsOpen} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setSettingsOpen(false)}>
        <SettingsScreen
          onClose={() => setSettingsOpen(false)}
          currentServerId={currentServerId}
          onServerChanged={handleServerChanged}
          onDeleteAll={handleDeleteAll}
        />
      </Modal>
      <Modal visible={tasksOpen} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setTasksOpen(false)}>
        <TasksScreen onClose={() => setTasksOpen(false)} />
      </Modal>
      <Modal visible={briefOpen} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setBriefOpen(false)}>
        <BriefScreen onClose={() => setBriefOpen(false)} />
      </Modal>
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <Chat />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

const makeStyles = (c) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: c.bg },
    flex: { flex: 1 },

    header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 8 },
    headerCenter: { flex: 1, alignItems: 'center' },
    headerTitle: { ...type.headline, color: c.text, letterSpacing: 4 },
    statusRow: { flexDirection: 'row', alignItems: 'center', marginTop: 2, maxWidth: '90%' },
    statusDot: { width: 6, height: 6, borderRadius: 3, marginRight: 6 },
    statusText: { ...type.caption, fontSize: 12, color: c.textMuted },

    empty: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 32 },
    emptyTitle: { ...type.title, fontSize: 26, color: c.text, marginTop: 34, textAlign: 'center' },
    emptySubtitle: { ...type.body, color: c.textMuted, marginTop: 6, marginBottom: 30 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', width: '100%', maxWidth: 520 },
    suggestion: { width: '48.5%', backgroundColor: c.surface, borderRadius: radius.lg, padding: 14, marginBottom: 10, minHeight: 112 },
    suggestionPressed: { backgroundColor: c.surfaceAlt, transform: [{ scale: 0.98 }] },
    suggestionIcon: { width: 32, height: 32, borderRadius: 10, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
    suggestionTitle: { ...type.callout, fontWeight: '600', color: c.text },
    suggestionText: { ...type.caption, color: c.textMuted, marginTop: 3 },

    messages: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8 },

    composer: { paddingHorizontal: 12, paddingTop: 6, paddingBottom: 8 },
    inputRow: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      backgroundColor: c.surface,
      borderRadius: radius.xl,
      paddingLeft: 6,
      paddingRight: 6,
      paddingVertical: 6,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: c.border,
    },
    thinkBtn: { marginRight: 4 },
    voiceRow: { alignItems: 'center', paddingLeft: 6 },
    voiceCenter: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minHeight: 36 },
    recDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: c.danger, marginRight: 8 },
    voiceText: { ...type.callout, color: c.text, fontVariant: ['tabular-nums'] },
    speakingBar: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'center',
      backgroundColor: c.accentSoft,
      borderRadius: radius.pill,
      paddingLeft: 12,
      paddingRight: 4,
      paddingVertical: 4,
      marginBottom: 8,
    },
    speakingText: { ...type.caption, fontWeight: '600', color: c.accentText, marginLeft: 6, marginRight: 10 },
    speakingStop: { flexDirection: 'row', alignItems: 'center', backgroundColor: c.surface, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 5 },
    speakingStopText: { ...type.caption, fontWeight: '600', color: c.text, marginLeft: 4 },
    thinkBtnOn: { backgroundColor: c.accentSoft },
    input: { ...type.body, flex: 1, color: c.text, paddingTop: 8, paddingBottom: 8, maxHeight: 140 },
  });
