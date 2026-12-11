import React from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme';
import { tap } from '../haptics';

// Round icon-only button. Always pass `label` — it's what screen readers say.
// variant: 'ghost' (no fill), 'soft' (subtle fill), 'accent' (brand fill).
export default function IconButton({ name, label, onPress, variant = 'soft', size = 36, iconSize = 18, color, disabled, style, haptic = true }) {
  const { colors } = useTheme();
  const bg = {
    ghost: 'transparent',
    soft: colors.surfaceAlt,
    accent: disabled ? colors.surfaceAlt : colors.accent,
  }[variant];
  const fg = color || (variant === 'accent' ? (disabled ? colors.textFaint : colors.onAccent) : colors.text);

  return (
    <Pressable
      onPress={() => {
        if (haptic) tap();
        onPress && onPress();
      }}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      hitSlop={10}
      style={({ pressed }) => [
        styles.base,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: bg, opacity: pressed ? 0.65 : 1 },
        style,
      ]}
    >
      <Ionicons name={name} size={iconSize} color={fg} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { alignItems: 'center', justifyContent: 'center' },
});
