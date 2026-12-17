import React, { useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, Animated, Easing, Image, StatusBar } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import * as SvgModule from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fonts } from '../../theme/colors';
import { brand } from '../../theme/brand';
import { LineIcon } from '../LineIcon';
import { PressableScale } from '../PressableScale';
import { Rise } from '../Rise';
import { ScanProgress, scanProgress } from '../../services/api';
import { ResyMascot } from '../resy/ResyMascot';
import { resyLine } from '../resy/resyLines';

const Svg = SvgModule.Svg || (SvgModule as any).default || SvgModule;
const { Defs, Pattern, Circle, Rect, RadialGradient, Stop, Mask } = SvgModule;

export const CHECKS = [
  { title: 'Reading your manuscript', sub: 'Extracting chapters and sections', status: 'Reading your manuscript…' },
  { title: 'Checking section links', sub: 'Finding weak links or conflicts', status: 'Checking section links…' },
  { title: 'Verifying citation access', sub: 'Checking that references are reachable', status: 'Verifying citations…' },
  {
    title: 'Generating AI Recommendations',
    sub: 'The AI is reviewing each pair of sections. This can take a little longer.',
    status: 'Generating AI Recommendations…',
  },
];

// Each check covers a quarter of the bar. The bar's value comes from scanProgress() in services/api (the server's progress, or time pacing).
export const QUARTER = 100 / CHECKS.length;

/** How often the clock ticks, so the bar and Resy's line move on their own. */
const TICK_MS = 1000;

const useLoop = (duration: number, { delay = 0, easing = Easing.linear } = {}) => {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(v, { toValue: 1, duration, easing, useNativeDriver: true }));
    const t = setTimeout(() => loop.start(), delay);
    return () => {
      clearTimeout(t);
      loop.stop();
    };
  }, [v, duration, delay, easing]);
  return v;
};

/** One of Resy's lines. Each line is its own element, so a new one fades in and never overlaps the last. */
const Say: React.FC<{ text: string }> = ({ text }) => {
  const fade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(fade, { toValue: 1, duration: 320, useNativeDriver: true }).start();
  }, [fade]);
  return <Animated.Text style={[styles.say, { opacity: fade }]}>{text}</Animated.Text>;
};

const TypingDot: React.FC<{ delay: number }> = ({ delay }) => {
  const v = useLoop(1200, { delay, easing: Easing.inOut(Easing.ease) });
  return <Animated.View style={[styles.typingDot, { opacity: v.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.35, 1, 0.35] }) }]} />;
};

export const AnalyzingView: React.FC<{ progress: ScanProgress; onBackground: () => void }> = ({ progress: scanState, onBackground }) => {
  const insets = useSafeAreaInsets();
  const sending = scanState.state === 'sending';
  const title = sending ? 'Sending your manuscript' : 'Analyzing your manuscript';

  const pulseA = useLoop(2800, { easing: Easing.out(Easing.ease) });
  const pulseB = useLoop(2800, { delay: 1400, easing: Easing.out(Easing.ease) });
  const orbit = useLoop(38000);
  const bob = useLoop(2600, { easing: Easing.inOut(Easing.ease) });
  const pulseStyle = (v: Animated.Value) => ({
    opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] }),
    transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.86, 1.22] }) }],
  });

  // The bar is the server's real progress when it reports one (otherwise time pacing), and never moves back.
  const mountedAt = useRef(Date.now()).current;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);
  const elapsed = Math.max(0, now - mountedAt);
  const shownRef = useRef(0);
  const percent = Math.max(shownRef.current, scanProgress(scanState.percent, elapsed));
  shownRef.current = percent;

  const line = resyLine(elapsed, percent, sending, false);
  // The server's own status (e.g. "This is taking longer than usual"), shown only when it says something new.
  const note = scanState.message && scanState.message !== title ? scanState.message : null;

  return (
    <View style={styles.page}>
      <StatusBar translucent backgroundColor="transparent" barStyle="dark-content" />
      <LinearGradient colors={['#EEEDFF', '#FAFAFF', '#FFFFFF']} locations={[0, 0.46, 1]} style={StyleSheet.absoluteFill} />

      {/* Dot grid fading out from the orb, plus a soft top glow */}
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
        <Defs>
          <Pattern id="aDots" width={30} height={30} patternUnits="userSpaceOnUse">
            <Circle cx={15} cy={15} r={1.2} fill={brand.primary} fillOpacity={0.13} />
          </Pattern>
          <RadialGradient id="aFade" cx="50%" cy="30%" rx="70%" ry="50%">
            <Stop offset="0" stopColor="#FFFFFF" stopOpacity={1} />
            <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
          </RadialGradient>
          <Mask id="aMask">
            <Rect width="100%" height="100%" fill="url(#aFade)" />
          </Mask>
          <RadialGradient id="aGlow" cx="50%" cy="0%" rx="80%" ry="40%">
            <Stop offset="0" stopColor={brand.primary} stopOpacity={0.18} />
            <Stop offset="0.65" stopColor={brand.primary} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#aGlow)" />
        <Rect width="100%" height="100%" fill="url(#aDots)" mask="url(#aMask)" />
      </Svg>

      <ScrollView
        contentContainerStyle={[styles.main, { paddingTop: insets.top + 40, paddingBottom: insets.bottom + 16 }]}
        showsVerticalScrollIndicator={false}
      >
        <Rise delay={100} style={styles.orb}>
          <Animated.View style={[styles.pulse, pulseStyle(pulseA)]} />
          <Animated.View style={[styles.pulse, styles.pulseSoft, pulseStyle(pulseB)]} />
          <Animated.View
            style={[styles.orbitLayer, { transform: [{ rotate: orbit.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '-360deg'] }) }] }]}
          >
            <Svg width={176} height={176} viewBox="0 0 100 100" fill="none">
              <Circle cx={50} cy={50} r={48} stroke={brand.primary} strokeWidth={3} strokeLinecap="round" strokeDasharray="64 238" opacity={0.85} />
            </Svg>
          </Animated.View>
          <View style={styles.core}>
            <Image source={require('../../assets/images/resync_logo_color.png')} style={styles.logo} resizeMode="contain" />
          </View>
        </Rise>

        <Rise delay={250} style={styles.center}>
          <Text style={styles.title}>{title}</Text>
        </Rise>

        <Rise delay={400} style={styles.card}>
          <View style={styles.progressHead}>
            <View style={styles.labelRow}>
              <View style={styles.labelDot} />
              <Text style={styles.label} numberOfLines={1}>
                {sending ? 'Sending your manuscript…' : 'Your scan is in progress…'}
              </Text>
            </View>
            <Text style={styles.pct}>{percent}%</Text>
          </View>
          <View
            style={styles.track}
            accessibilityRole="progressbar"
            accessibilityLabel="Manuscript analysis progress"
            accessibilityValue={{ min: 0, max: 100, now: percent }}
          >
            <LinearGradient colors={['#2D35E8', brand.primary]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.fill, { width: `${percent}%` }]} />
          </View>
          {note ? <Text style={styles.note}>{note}</Text> : null}
        </Rise>

        {/* Resy bobs beside the line it says; one line at a time. */}
        <Rise delay={400} style={styles.resyRow}>
          <Animated.View style={{ transform: [{ translateY: bob.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, -5, 0] }) }] }}>
            <ResyMascot width={84} />
          </Animated.View>
          <View style={styles.bubble}>
            <View style={styles.bubbleTail} />
            <Text style={styles.resyName}>RESY SAYS</Text>
            <Say key={line} text={line} />
            <View style={styles.typing}>
              <TypingDot delay={0} />
              <TypingDot delay={200} />
              <TypingDot delay={400} />
            </View>
          </View>
        </Rise>

        <Rise delay={400} style={styles.footer}>
          <LineIcon name="clock" size={15} color={brand.muted} />
          <Text style={styles.footerText}>Feel free to close this page. Your report will be on your dashboard when it is done.</Text>
        </Rise>

        <Rise delay={400}>
          <PressableScale onPress={onBackground} style={styles.backgroundBtn}>
            <Text style={styles.backgroundText}>Continue in background</Text>
          </PressableScale>
        </Rise>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  main: {
    flexGrow: 1,
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  orb: {
    width: 220,
    height: 220,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulse: {
    position: 'absolute',
    top: 32,
    left: 32,
    right: 32,
    bottom: 32,
    borderRadius: 999,
    backgroundColor: 'rgba(43,37,200,0.16)',
  },
  pulseSoft: {
    backgroundColor: 'rgba(43,37,200,0.12)',
  },
  orbitLayer: {
    position: 'absolute',
    top: 22,
    left: 22,
  },
  core: {
    width: 144,
    height: 144,
    borderRadius: 72,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: brand.line,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: brand.primary,
    shadowOffset: { width: 0, height: 24 },
    shadowOpacity: 0.3,
    shadowRadius: 24,
    elevation: 10,
  },
  logo: {
    width: 86,
    height: 43,
  },
  center: {
    alignItems: 'center',
  },
  title: {
    marginTop: 24,
    fontFamily: fonts.sans[800],
    fontSize: 30,
    lineHeight: 33,
    letterSpacing: -1,
    color: brand.ink,
    textAlign: 'center',
  },
  card: {
    marginTop: 24,
    alignSelf: 'stretch',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: brand.line,
    borderRadius: 20,
    paddingTop: 18,
    paddingHorizontal: 22,
    paddingBottom: 18,
    shadowColor: brand.primary,
    shadowOffset: { width: 0, height: 24 },
    shadowOpacity: 0.16,
    shadowRadius: 24,
    elevation: 4,
  },
  progressHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    minWidth: 0,
    flexShrink: 1,
  },
  labelDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: '#747CF0',
  },
  label: {
    flexShrink: 1,
    fontFamily: fonts.mono[500],
    fontSize: 13,
    color: brand.primary,
  },
  pct: {
    fontFamily: fonts.mono[700],
    fontSize: 14,
    color: brand.primary,
  },
  track: {
    marginTop: 14,
    height: 10,
    borderRadius: 999,
    backgroundColor: '#EEEDFB',
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: 999,
  },
  note: {
    marginTop: 12,
    fontFamily: fonts.sans[400],
    fontSize: 12.5,
    lineHeight: 18,
    color: brand.sub,
  },
  resyRow: {
    marginTop: 22,
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 6,
  },
  bubble: {
    flex: 1,
    marginBottom: 14,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: brand.line,
    backgroundColor: '#FFFFFF',
    shadowColor: brand.primary,
    shadowOffset: { width: 0, height: 16 },
    shadowOpacity: 0.2,
    shadowRadius: 18,
    elevation: 4,
  },
  bubbleTail: {
    position: 'absolute',
    left: -8,
    bottom: 18,
    width: 14,
    height: 14,
    backgroundColor: '#FFFFFF',
    borderLeftWidth: 1,
    borderBottomWidth: 1,
    borderColor: brand.line,
    transform: [{ rotate: '45deg' }],
  },
  resyName: {
    fontFamily: fonts.mono[500],
    fontSize: 9.5,
    letterSpacing: 0.5,
    color: brand.primary,
  },
  say: {
    marginTop: 2,
    fontFamily: fonts.sans[700],
    fontSize: 12.5,
    lineHeight: 17,
    color: '#1F1D3A',
  },
  typing: {
    marginTop: 5,
    flexDirection: 'row',
    gap: 3,
  },
  typingDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: brand.primary,
  },
  footer: {
    marginTop: 22,
    maxWidth: 330,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  footerText: {
    flexShrink: 1,
    fontFamily: fonts.sans[400],
    fontSize: 13,
    lineHeight: 19,
    color: brand.muted,
  },
  backgroundBtn: {
    marginTop: 14,
    height: 40,
    paddingHorizontal: 22,
    borderRadius: 11,
    backgroundColor: brand.primary,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: brand.primary,
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.5,
    shadowRadius: 20,
    elevation: 6,
  },
  backgroundText: {
    fontFamily: fonts.sans[800],
    fontSize: 13,
    color: '#FFFFFF',
  },
});
