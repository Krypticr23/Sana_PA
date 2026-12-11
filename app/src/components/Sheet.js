import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { useStyles, type } from '../theme';
import IconButton from './IconButton';

// Shared frame for full-screen modal screens (Tasks, Brief, Settings): title,
// optional subtitle, a close button, and correct safe areas. Modals need their
// own SafeAreaProvider to measure insets correctly.
export default function Sheet({ title, subtitle, onClose, right, children }) {
  const styles = useStyles(makeStyles);
  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.container} edges={['top', 'bottom', 'left', 'right']}>
        <View style={styles.header}>
          <View style={styles.titles}>
            <Text style={styles.title} accessibilityRole="header">{title}</Text>
            {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
          </View>
          {right}
          <IconButton name="close" label={'Close ' + title} onPress={onClose} />
        </View>
        {children}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const makeStyles = (c) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: c.bg },
    header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 14, paddingBottom: 12 },
    titles: { flex: 1 },
    title: { ...type.title, color: c.text },
    subtitle: { ...type.caption, color: c.textMuted, marginTop: 2 },
  });
