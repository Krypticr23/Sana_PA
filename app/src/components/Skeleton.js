import React, { useEffect, useRef } from 'react';
import { Animated, Easing } from 'react-native';
import { useTheme, NATIVE_DRIVER, radius } from '../theme';

// A softly pulsing placeholder block shown while content loads.
export default function Skeleton({ width = '100%', height = 14, style, round = radius.sm }) {
  const { colors } = useTheme();
  const v = useRef(new Animated.Value(0.5)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: 650, easing: Easing.inOut(Easing.quad), useNativeDriver: NATIVE_DRIVER }),
        Animated.timing(v, { toValue: 0.5, duration: 650, easing: Easing.inOut(Easing.quad), useNativeDriver: NATIVE_DRIVER }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [v]);

  return <Animated.View style={[{ width, height, borderRadius: round, backgroundColor: colors.skeleton, opacity: v }, style]} />;
}
