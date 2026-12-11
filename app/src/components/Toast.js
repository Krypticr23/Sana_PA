import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useStyles, useTheme, type, radius, NATIVE_DRIVER } from '../theme';

// Small confirmation pill ("Copied") that fades in and out near the bottom.
// Change `stamp` to show it again with the same message.
export default function Toast({ message, stamp, icon = 'checkmark-circle' }) {
  const styles = useStyles(makeStyles);
  const { colors } = useTheme();
  const v = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!stamp) return;
    v.setValue(0);
    Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: 160, useNativeDriver: NATIVE_DRIVER }),
      Animated.delay(1200),
      Animated.timing(v, { toValue: 0, duration: 220, useNativeDriver: NATIVE_DRIVER }),
    ]).start();
  }, [stamp, v]);

  return (
    <Animated.View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      style={[styles.toast, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }]}
    >
      <Ionicons name={icon} size={16} color={colors.success} />
      <Text style={styles.text}>{message}</Text>
    </Animated.View>
  );
}

const makeStyles = (c) =>
  StyleSheet.create({
    toast: {
      position: 'absolute',
      alignSelf: 'center',
      bottom: 96,
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: c.surfaceAlt,
      borderRadius: radius.pill,
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: c.border,
    },
    text: { ...type.caption, fontWeight: '600', color: c.text, marginLeft: 6 },
  });
