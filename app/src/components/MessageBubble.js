import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useStyles, useTheme, type, radius } from '../theme';
import { bump } from '../haptics';
import Markdown from './Markdown';
import Orb from './Orb';
import TypingIndicator from './TypingIndicator';

// One chat message. role: 'user' | 'assistant' | 'error' | 'typing'.
// Long-press copies the text; error messages get a Retry button.
export default function MessageBubble({ role, content, onCopied, onRetry }) {
  const styles = useStyles(makeStyles);
  const { colors } = useTheme();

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

  return (
    <View style={styles.assistantRow}>
      <View style={styles.avatar}>
        <Orb size={26} pulse={role === 'typing'} />
      </View>
      <Pressable onLongPress={copy} delayLongPress={350} style={styles.assistantBody} disabled={role === 'typing'} accessibilityHint="Long press to copy">
        {role === 'typing' ? <TypingIndicator /> : <Markdown>{content}</Markdown>}
      </Pressable>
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

    errorCard: { flex: 1, backgroundColor: c.dangerSoft, borderRadius: radius.md, padding: 14, marginLeft: 38 },
    errorHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 4 },
    errorTitle: { ...type.caption, fontWeight: '600', color: c.danger, marginLeft: 6 },
    errorText: { ...type.callout, color: c.text },
    retryBtn: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', marginTop: 10, paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.pill, backgroundColor: c.surfaceAlt },
    retryText: { ...type.caption, fontWeight: '600', color: c.text, marginLeft: 5 },
  });
