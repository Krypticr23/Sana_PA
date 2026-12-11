import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { ORB_GRADIENT, NATIVE_DRIVER } from '../theme';

// Halo rings for the hero orb, largest first: fading, wider rings fake a soft
// radial glow without needing blur.
const HALO = [
  { scale: 2.1, opacity: 0.05 },
  { scale: 1.75, opacity: 0.08 },
  { scale: 1.45, opacity: 0.12 },
];

// SANA's mark: a soft gradient orb. `pulse` makes it breathe (while thinking),
// `glow` adds a halo for hero placements like the empty state.
export default function Orb({ size = 28, pulse = false, glow = false }) {
  const scale = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(scale, { toValue: pulse ? 1.1 : 1.03, duration: pulse ? 700 : 2400, easing: Easing.inOut(Easing.quad), useNativeDriver: NATIVE_DRIVER }),
        Animated.timing(scale, { toValue: 1, duration: pulse ? 700 : 2400, easing: Easing.inOut(Easing.quad), useNativeDriver: NATIVE_DRIVER }),
      ])
    );
    // Small orbs only move while thinking; the hero orb always breathes gently.
    if (pulse || glow) loop.start();
    else scale.setValue(1);
    return () => loop.stop();
  }, [pulse, glow, scale]);

  return (
    <View style={{ width: size, height: size }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {glow &&
        HALO.map((h, i) => {
          const d = size * h.scale;
          return (
            <Animated.View
              key={i}
              style={[
                styles.halo,
                { width: d, height: d, borderRadius: d / 2, left: (size - d) / 2, top: (size - d) / 2, opacity: h.opacity, transform: [{ scale }] },
              ]}
            />
          );
        })}
      <Animated.View style={{ width: size, height: size, transform: [{ scale }] }}>
        <LinearGradient colors={ORB_GRADIENT} start={{ x: 0.15, y: 0.05 }} end={{ x: 0.85, y: 1 }} style={[styles.fill, { borderRadius: size / 2 }]} />
        {/* Specular highlight: a soft white-to-clear ellipse near the top-left. */}
        <LinearGradient
          colors={['rgba(255,255,255,0.55)', 'rgba(255,255,255,0)']}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={[styles.highlight, { width: size * 0.56, height: size * 0.4, borderRadius: size, left: size * 0.16, top: size * 0.08 }]}
        />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { ...StyleSheet.absoluteFillObject },
  halo: { position: 'absolute', backgroundColor: '#8B7CF6' },
  highlight: { position: 'absolute' },
});
