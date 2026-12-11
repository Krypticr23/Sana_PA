import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { Platform, useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

// SANA design tokens. Every screen reads colors from useTheme() so light and
// dark mode stay consistent. Dark is the default when the system has no say.

const palettes = {
  dark: {
    bg: '#0B0B0F',
    surface: '#15151B',
    surfaceAlt: '#1D1D25',
    border: '#272730',
    text: '#F4F4F6',
    textMuted: '#A3A3AE',
    textFaint: '#80808C',
    // accent fills sit behind white text; accentText is purple text/icons on
    // the background. Split so both meet WCAG AA contrast.
    accent: '#6E5CEB',
    accentPressed: '#6150E0',
    accentText: '#9D8FF9',
    accentSoft: 'rgba(139, 124, 246, 0.16)',
    onAccent: '#FFFFFF',
    success: '#34D399',
    successSoft: 'rgba(52, 211, 153, 0.14)',
    warning: '#FBBF24',
    danger: '#F87171',
    dangerSoft: 'rgba(248, 113, 113, 0.12)',
    backdrop: 'rgba(0, 0, 0, 0.6)',
    skeleton: '#22222B',
  },
  light: {
    bg: '#F6F6F9',
    surface: '#FFFFFF',
    surfaceAlt: '#EEEEF3',
    border: '#E2E2E9',
    text: '#121216',
    textMuted: '#5C5C68',
    textFaint: '#6B6B77',
    accent: '#6D5BF0',
    accentPressed: '#5B49E0',
    accentText: '#5B49E0',
    accentSoft: 'rgba(109, 91, 240, 0.10)',
    onAccent: '#FFFFFF',
    success: '#059669',
    successSoft: 'rgba(5, 150, 105, 0.10)',
    warning: '#B45309',
    danger: '#DC2626',
    dangerSoft: 'rgba(220, 38, 38, 0.08)',
    backdrop: 'rgba(15, 15, 25, 0.35)',
    skeleton: '#E6E6EC',
  },
};

// The orb (SANA's mark) uses the same gradient in both themes.
export const ORB_GRADIENT = ['#C4B5FD', '#8B7CF6', '#38BDF8'];

export const radius = { sm: 10, md: 14, lg: 20, xl: 28, pill: 999 };

export const type = {
  display: { fontSize: 30, fontWeight: '700', letterSpacing: -0.6 },
  title: { fontSize: 22, fontWeight: '700', letterSpacing: -0.3 },
  headline: { fontSize: 17, fontWeight: '600' },
  body: { fontSize: 16, lineHeight: 23 },
  callout: { fontSize: 15, lineHeight: 21 },
  caption: { fontSize: 13 },
  overline: { fontSize: 12, fontWeight: '600', letterSpacing: 1.2, textTransform: 'uppercase' },
  mono: { fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }) },
};

// Animated's native driver isn't available on web (used for UI testing).
export const NATIVE_DRIVER = Platform.OS !== 'web';

const PREF_KEY = 'sana_theme'; // 'system' | 'light' | 'dark'
const ThemeContext = createContext(null);

export function ThemeProvider({ children }) {
  const system = useColorScheme();
  const [pref, setPrefState] = useState('system');

  useEffect(() => {
    AsyncStorage.getItem(PREF_KEY)
      .then((v) => v && setPrefState(v))
      .catch(() => {});
  }, []);

  const setPref = (value) => {
    setPrefState(value);
    AsyncStorage.setItem(PREF_KEY, value).catch(() => {});
  };

  const scheme = pref === 'system' ? (system === 'light' ? 'light' : 'dark') : pref;
  const value = useMemo(() => ({ scheme, colors: palettes[scheme], pref, setPref }), [scheme, pref]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);

// Build a StyleSheet from the current palette, rebuilt only when it changes.
export const useStyles = (factory) => {
  const { colors, scheme } = useTheme();
  return useMemo(() => factory(colors, scheme), [colors, scheme, factory]);
};
