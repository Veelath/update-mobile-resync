// The score card at the top of the report (design "5 · Report", the website's LevelCard): the shield with the score,
// the level name and the next goal, the track of Strong 90 / Excellent 95 / Perfect 100, Resy, and confetti at 100.
import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import Svg, { Path, Polygon } from 'react-native-svg';
import { fonts } from '../../theme/colors';
import { brand } from '../../theme/brand';
import { LEVELS, TRACK_START, levelName, nextGoal, trackPercent } from '../resy/level';
import { ResyMascot } from '../resy/ResyMascot';

const ICONS = [
  'M5 21V4M5 4h11l-2 4 2 4H5',
  'M12 3.5l2.7 5.5 6 .9-4.4 4.2 1 6-5.3-2.8-5.3 2.8 1-6L3.3 9.9l6-.9z',
  'M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 20h8',
];
// left (%), colour, sideways drift: the website's confetti pieces
const CONFETTI = [[9, '#E3C27A', -29], [22, '#A9C1F5', 18], [35, '#9CC9B5', -12], [48, '#D9B3C4', 26], [61, '#A9C1F5', -22], [74, '#E3C27A', 14], [86, '#9CC9B5', -16]] as const;

const Confetti: React.FC = () => {
  const falls = useRef(CONFETTI.map(() => new Animated.Value(0))).current;
  useEffect(() => {
    const loops = falls.map((value, index) => Animated.loop(Animated.timing(value, {
      toValue: 1, duration: 1800, delay: index * 180, easing: Easing.out(Easing.quad), useNativeDriver: true,
    })));
    loops.forEach((loop) => loop.start());
    return () => loops.forEach((loop) => loop.stop());
  }, [falls]);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {CONFETTI.map(([left, color, drift], index) => (
        <Animated.View
          key={left}
          style={[styles.piece, {
            left: `${left}%`,
            backgroundColor: color,
            opacity: falls[index].interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 1, 0] }),
            transform: [
              { translateY: falls[index].interpolate({ inputRange: [0, 1], outputRange: [-12, 150] }) },
              { translateX: falls[index].interpolate({ inputRange: [0, 1], outputRange: [0, drift] }) },
              { rotate: falls[index].interpolate({ inputRange: [0, 1], outputRange: ['0deg', '160deg'] }) },
            ],
          }]}
        />
      ))}
    </View>
  );
};

export const ScoreCard: React.FC<{ score: number | null; noScore: boolean; provisional: boolean; onPress?: () => void }> = ({ score, noScore, provisional, onPress }) => {
  const scored = !noScore && score !== null;
  const card = (
    <LinearGradient colors={[brand.deep, brand.primary, brand.bright]} locations={[0, 0.7, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
      {scored && score >= 100 && <Confetti />}
      <View style={styles.top}>
        <View style={styles.shield}>
          <Svg width={78} height={86} viewBox="0 0 100 110">
            <Polygon points="50,0 100,27.5 100,82.5 50,110 0,82.5 0,27.5" fill="#FFFFFF" />
          </Svg>
          <Text style={styles.shieldText} accessibilityElementsHidden>{scored ? String(score) : '–'}</Text>
        </View>
        <View style={styles.text}>
          {provisional && <Text style={styles.badge}>Provisional</Text>}
          <Text style={styles.label}>{noScore || score === null ? 'OVERALL SCORE' : 'YOUR LEVEL'}</Text>
          <Text style={styles.name}>{scored ? levelName(score) : 'No score'}</Text>
          <Text style={styles.goal}>{scored ? nextGoal(score) : 'Not every pairing could be checked.'}</Text>
        </View>
        <View style={styles.mascot}>
          <ResyMascot width={58} score={scored ? score : undefined} />
        </View>
      </View>
      {scored && (
        <View style={styles.track}>
          <View style={styles.bar}>
            <View style={[styles.fill, { width: `${trackPercent(score)}%` }]} />
          </View>
          {LEVELS.map((level, index) => (
            <View key={level.name} style={[styles.mark, { left: `${trackPercent(level.at)}%` }]}>
              <View style={[styles.markDot, score >= level.at && styles.markDotDone]}>
                <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke={score >= level.at ? brand.primary : '#FFFFFF'} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                  <Path d={ICONS[index]} />
                </Svg>
              </View>
              <Text style={styles.markText}>{`${level.name}\n${level.at}`}</Text>
            </View>
          ))}
          <Text style={styles.start}>{TRACK_START}</Text>
        </View>
      )}
    </LinearGradient>
  );
  return onPress ? <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`Overall score ${scored ? score : 'not available'}. How it was worked out`}>{card}</Pressable> : card;
};

const styles = StyleSheet.create({
  hero: { borderRadius: 24, paddingTop: 16, paddingHorizontal: 16, paddingBottom: 14, overflow: 'hidden' },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  shield: { width: 78, height: 86, alignItems: 'center', justifyContent: 'center' },
  shieldText: { position: 'absolute', fontFamily: fonts.sans[800], fontSize: 32, letterSpacing: -0.6, color: brand.primary },
  text: { flex: 1, minWidth: 0, gap: 2 },
  badge: { alignSelf: 'flex-start', overflow: 'hidden', borderRadius: 999, paddingVertical: 2, paddingHorizontal: 8, marginBottom: 2, backgroundColor: 'rgba(255,255,255,0.18)', fontFamily: fonts.sans[700], fontSize: 11, color: '#FFFFFF' },
  label: { fontFamily: fonts.sans[700], fontSize: 11, letterSpacing: 0.8, color: 'rgba(255,255,255,0.75)' },
  name: { fontFamily: fonts.sans[800], fontSize: 28, lineHeight: 33, letterSpacing: -0.5, color: '#FFFFFF' },
  goal: { fontFamily: fonts.sans[400], fontSize: 12.5, lineHeight: 17, color: 'rgba(255,255,255,0.9)' },
  mascot: { width: 58, alignItems: 'center' },
  track: { marginTop: 14, height: 58 },
  bar: { position: 'absolute', left: 0, right: 0, top: 11, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.25)', overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3, backgroundColor: '#FFFFFF' },
  mark: { position: 'absolute', top: 0, width: 60, marginLeft: -30, alignItems: 'center' },
  markDot: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.18)', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.7)' },
  markDotDone: { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
  markText: { marginTop: 4, textAlign: 'center', fontFamily: fonts.sans[700], fontSize: 9.5, lineHeight: 12, color: 'rgba(255,255,255,0.9)' },
  start: { position: 'absolute', left: 0, top: 38, fontFamily: fonts.sans[700], fontSize: 10, color: 'rgba(255,255,255,0.85)' },
  piece: { position: 'absolute', top: 0, width: 7, height: 11, borderRadius: 2 },
});
