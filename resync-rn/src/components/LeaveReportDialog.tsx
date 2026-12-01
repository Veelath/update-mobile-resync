import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { fonts } from '../theme/colors';
import { brand } from '../theme/brand';
import { BottomSheet } from './BottomSheet';
import { LineIcon } from './LineIcon';

type Props = {
  visible: boolean;
  title: string;
  score: number;
  busy: boolean;
  onDownload: () => void;
  onStay: () => void;
  onLeave: () => void;
};

const DANGER = '#D92D4B';

// Same wording as the website's "Download before you go" dialog, laid out as the mobile bottom sheet.
export const LeaveReportDialog: React.FC<Props> = ({ visible, title, score, busy, onDownload, onStay, onLeave }) => {
  const shown = Math.round(score);
  return (
    <BottomSheet visible={visible} onClose={busy ? () => {} : onStay}>
      <View style={styles.body} accessibilityViewIsModal accessibilityRole="alert">
        <View style={styles.art} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <View style={[styles.page, styles.pageBack]} />
          <View style={[styles.page, styles.pageFront]}>
            <Text style={styles.artScore}>{shown}</Text>
            <View style={[styles.artLine, { width: 44 }]} />
            <View style={[styles.artLine, { width: 32 }]} />
          </View>
          <View style={styles.badge}>
            <LineIcon name="trash" size={15} color="#FFFFFF" strokeWidth={2.2} />
          </View>
        </View>

        <Text style={styles.title}>Download before you go</Text>
        <Text style={styles.message}>Reports aren’t stored. If you leave now, this one is gone for good.</Text>

        <View style={styles.card}>
          <LinearGradient colors={['#1C1177', brand.primary]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.score} accessibilityLabel={`Score ${shown}`}>
            <Text style={styles.scoreText}>{shown}</Text>
          </LinearGradient>
          <View style={styles.cardText}>
            <Text style={styles.cardTitle} numberOfLines={1}>{title}</Text>
            <View style={styles.cardRow}>
              <Text style={styles.cardSub}>Coherence report</Text>
              <View style={styles.pill}>
                <LineIcon name="trash" size={11} color="#C21F43" strokeWidth={2.4} />
                <Text style={styles.pillText}>Deleted if you leave</Text>
              </View>
            </View>
          </View>
        </View>

        <Pressable onPress={onDownload} disabled={busy} style={[styles.primary, busy && styles.disabled]} accessibilityRole="button" accessibilityLabel="Download PDF">
          <LineIcon name="download" size={19} color="#FFFFFF" strokeWidth={2.2} />
          <Text style={styles.primaryText}>Download PDF</Text>
        </Pressable>

        <View style={styles.bottomRow}>
          <Pressable onPress={onStay} disabled={busy} style={[styles.stay, busy && styles.disabled]} accessibilityRole="button" accessibilityLabel="Stay here">
            <Text style={styles.stayText}>Stay here</Text>
          </Pressable>
          <Pressable onPress={onLeave} disabled={busy} style={[styles.leave, busy && styles.disabled]} accessibilityRole="button" accessibilityLabel="Leave without saving">
            <Text style={styles.leaveText}>{busy ? 'Leaving…' : 'Leave without saving'}</Text>
          </Pressable>
        </View>
      </View>
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  body: { alignItems: 'center', paddingTop: 12, paddingHorizontal: 2 },
  art: { width: 96, height: 112 },
  page: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 18, borderWidth: 1, borderColor: '#D5D4F5' },
  pageBack: { backgroundColor: '#ECECFD', transform: [{ rotate: '-6deg' }] },
  pageFront: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: '#FFFFFF',
    shadowColor: brand.primary,
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.3,
    shadowRadius: 14,
    elevation: 6,
  },
  artScore: { fontFamily: fonts.sans[800], fontSize: 34, lineHeight: 38, letterSpacing: -1, color: brand.primary },
  artLine: { height: 5, borderRadius: 3, backgroundColor: '#E4E4FB' },
  badge: {
    position: 'absolute',
    right: -12,
    bottom: -12,
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 4,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: DANGER,
    elevation: 8,
  },
  title: { marginTop: 22, fontFamily: fonts.sans[800], fontSize: 25, lineHeight: 29, letterSpacing: -0.6, color: brand.ink, textAlign: 'center' },
  message: { marginTop: 8, maxWidth: 290, fontFamily: fonts.sans[400], fontSize: 14.5, lineHeight: 22, color: brand.sub, textAlign: 'center' },
  card: { width: '100%', marginTop: 20, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 16, borderWidth: 1, borderColor: '#DCDCFA', backgroundColor: '#F0F0FE' },
  score: { width: 46, height: 46, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  scoreText: { fontFamily: fonts.sans[800], fontSize: 18, color: '#FFFFFF' },
  cardText: { flex: 1, minWidth: 0, gap: 6 },
  cardTitle: { fontFamily: fonts.sans[800], fontSize: 14, color: brand.ink },
  cardRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  cardSub: { flexShrink: 1, fontFamily: fonts.sans[400], fontSize: 12, color: brand.muted },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999, backgroundColor: '#FEE8EC' },
  pillText: { fontFamily: fonts.sans[700], fontSize: 11, color: '#C21F43' },
  primary: {
    width: '100%',
    marginTop: 16,
    height: 56,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    backgroundColor: brand.primary,
    shadowColor: brand.primary,
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.45,
    shadowRadius: 12,
    elevation: 6,
  },
  primaryText: { fontFamily: fonts.sans[800], fontSize: 16, color: '#FFFFFF' },
  bottomRow: { width: '100%', marginTop: 10, flexDirection: 'row', gap: 10 },
  stay: { flex: 1, height: 50, borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: brand.border, backgroundColor: '#FFFFFF' },
  stayText: { fontFamily: fonts.sans[700], fontSize: 14.5, color: brand.ink },
  leave: { flex: 1.15, height: 50, borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: brand.dangerBorder, backgroundColor: '#FFFFFF' },
  leaveText: { fontFamily: fonts.sans[700], fontSize: 14.5, color: DANGER },
  disabled: { opacity: 0.6 },
});
