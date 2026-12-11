import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useStyles, useTheme, type, radius } from '../theme';
import { bump } from '../haptics';
import Markdown from './Markdown';
import Orb from './Orb';
import TypingIndicator from './TypingIndicator';

// While a reply streams, a **bold** or `code` span may have arrived only up
// to its opening marker; hide that dangling marker until the closer lands.
const hideOpenMarkers = (text) => {
  let out = text;
  if ((out.match(/\*\*/g) || []).length % 2) out = out.replace(/\*\*(?!.*\*\*)/s, '');
  if ((out.match(/`/g) || []).length % 2) out = out.replace(/`(?!.*`)/s, '');
  return out;
};

// One chat message. role: 'user' | 'assistant' | 'error' | 'typing'.
// Long-press copies the text; error messages get a Retry button. A streaming
// assistant message shows typing dots plus `status` until text arrives, and
// any `thinking` (Think mode) sits behind a tappable "Thought for Ns" label.
export default function MessageBubble({ role, content, streaming, status, thinking, thoughtSeconds, onCopied, onRetry, onSpeak }) {
  const styles = useStyles(makeStyles);
  const { colors } = useTheme();
  const [showThinking, setShowThinking] = useState(false);

  const copy = async () => {
    if (!content) return;
    bump();
    try {
      await Clipboard.setStringAsync(content);
      onCopied && onCopied();
    } catch (e) {
      // Clipboard can be unavailable (e.g. insecure web context); nothing to do.
    }
  };

  if (role === 'user') {
    return (
      <View style={styles.userRow}>
        <Pressable onLongPress={copy} delayLongPress={350} style={styles.userBubble} accessibilityHint="Long press to copy">
          <Text style={styles.userText} selectable>{content}</Text>
        </Pressable>
      </View>
    );
  }

  if (role === 'error') {
    return (
      <View style={styles.assistantRow}>
        <View style={styles.errorCard} accessibilityRole="alert">
          <View style={styles.errorHeader}>
            <Ionicons name="warning-outline" size={16} color={colors.danger} />
            <Text style={styles.errorTitle}>Something went wrong</Text>
          </View>
          <Text style={styles.errorText}>{content}</Text>
          {onRetry && (
            <Pressable onPress={onRetry} style={({ pressed }) => [styles.retryBtn, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel="Retry message">
              <Ionicons name="refresh" size={14} color={colors.text} />
              <Text style={styles.retryText}>Retry</Text>
            </Pressable>
          )}
        </View>
      </View>
    );
  }

  const waiting = role === 'typing' || (streaming && !content);
  const stillThinking = streaming && !content && !!thinking && !status;
  const thoughtLabel = stillThinking
    ? 'Thinking…'
    : 'Thought for ' + (thoughtSeconds >= 1 ? Math.round(thoughtSeconds) + 's' : 'a moment');

  return (
    <View style={styles.assistantRow}>
      <View style={styles.avatar}>
        <Orb size={26} pulse={waiting} />
      </View>
      <View style={styles.assistantBody}>
        {thinking ? (
          <Pressable
            onPress={() => setShowThinking((v) => !v)}
            style={({ pressed }) => [styles.thoughtChip, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityState={{ expanded: showThinking }}
            accessibilityLabel={thoughtLabel + (showThinking ? '. Hide reasoning' : '. Show reasoning')}
          >
            <Ionicons name="bulb-outline" size={13} color={colors.accentText} />
            <Text style={styles.thoughtText}>{thoughtLabel}</Text>
            <Ionicons name={showThinking ? 'chevron-up' : 'chevron-down'} size={13} color={colors.textMuted} />
          </Pressable>
        ) : null}
        {thinking && showThinking ? (
          <Text style={styles.thinkingBody} selectable>{thinking.trim()}</Text>
        ) : null}
        {waiting ? (
          <View style={styles.waitingRow}>
            <TypingIndicator />
            {status ? <Text style={styles.statusText}>{status + '…'}</Text> : null}
          </View>
        ) : (
          <Pressable onLongPress={copy} delayLongPress={350} disabled={streaming} accessibilityHint="Long press to copy">
            <Markdown>{streaming ? hideOpenMarkers(content) : content}</Markdown>
          </Pressable>
        )}
        {onSpeak ? (
          <Pressable onPress={onSpeak} hitSlop={8} style={({ pressed }) => [styles.readAloud, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel="Read this reply aloud">
            <Ionicons name="volume-medium-outline" size={15} color={colors.textMuted} />
            <Text style={styles.readAloudText}>Read aloud</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const makeStyles = (c) =>
  StyleSheet.create({
    pressed: { opacity: 0.7 },
    userRow: { flexDirection: 'row', justifyContent: 'flex-end', marginBottom: 14, paddingLeft: 48 },
    userBubble: { flexShrink: 1, maxWidth: '100%', backgroundColor: c.accent, paddingHorizontal: 16, paddingVertical: 10, borderRadius: radius.lg, borderBottomRightRadius: 6 },
    userText: { ...type.body, color: c.onAccent },

    assistantRow: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 18, paddingRight: 24 },
    avatar: { marginRight: 12, marginTop: 1 },
    assistantBody: { flex: 1, paddingTop: 1 },
    waitingRow: { flexDirection: 'row', alignItems: 'center' },
    readAloud: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', marginTop: 8, paddingVertical: 2 },
    readAloudText: { ...type.caption, color: c.textMuted, marginLeft: 5 },
    statusText: { ...type.caption, color: c.textMuted, marginLeft: 6 },
    thoughtChip: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      backgroundColor: c.accentSoft,
      borderRadius: radius.pill,
      paddingHorizontal: 10,
      paddingVertical: 4,
      marginBottom: 8,
    },
    thoughtText: { ...type.caption, fontWeight: '600', color: c.accentText, marginHorizontal: 5 },
    thinkingBody: {
      ...type.caption,
      lineHeight: 19,
      color: c.textMuted,
      borderLeftWidth: 2,
      borderLeftColor: c.border,
      paddingLeft: 10,
      marginBottom: 10,
    },

    errorCard: { flex: 1, backgroundColor: c.dangerSoft, borderRadius: radius.md, padding: 14, marginLeft: 38 },
    errorHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 4 },
    errorTitle: { ...type.caption, fontWeight: '600', color: c.danger, marginLeft: 6 },
    errorText: { ...type.callout, color: c.text },
    retryBtn: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', marginTop: 10, paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.pill, backgroundColor: c.surfaceAlt },
    retryText: { ...type.caption, fontWeight: '600', color: c.text, marginLeft: 5 },
  });
