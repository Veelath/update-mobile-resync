import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { fonts } from '../theme/colors';
import { brand } from '../theme/brand';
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

// Same wording and layout as the website's "Download before you go" dialog.
export const LeaveReportDialog: React.FC<Props> = ({ visible, title, score, busy, onDownload, onStay, onLeave }) => (
  <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onStay}>
    <View style={styles.backdrop}>
      <View style={styles.card} accessibilityViewIsModal accessibilityRole="alert">
        <View style={styles.icon}><LineIcon name="info" size={28} color="#E08A00" /></View>
        <Text style={styles.title}>Download before you go</Text>
        <Text style={styles.message}>Reports aren’t stored. If you leave now, this one is gone for good.</Text>

        <View style={styles.row}>
          <View style={styles.score} accessibilityLabel={`Score ${Math.round(score)}`}>
            <Text style={styles.scoreText}>{Math.round(score)}</Text>
          </View>
          <View style={styles.rowText}>
            <Text style={styles.rowTitle} numberOfLines={1}>{title}</Text>
            <Text style={styles.rowSub}>Coherence report</Text>
          </View>
          <View style={styles.pill}>
            <Text style={styles.pillText}>Deleted if you leave</Text>
          </View>
        </View>

        <Pressable onPress={onDownload} disabled={busy} style={[styles.primary, busy && styles.disabled]} accessibilityRole="button" accessibilityLabel="Download PDF">
          <LineIcon name="download" size={17} color="#FFFFFF" />
          <Text style={styles.primaryText}>Download PDF</Text>
        </Pressable>

        <View style={styles.bottomRow}>
          <Pressable onPress={onStay} disabled={busy} style={[styles.stay, busy && styles.disabled]} accessibilityRole="button" accessibilityLabel="Stay here">
            <Text style={styles.stayText}>Stay here</Text>
          </Pressable>
          <Pressable onPress={onLeave} disabled={busy} style={[styles.leave, busy && styles.disabled]} accessibilityRole="button" accessibilityLabel="Leave without saving">
            <Text style={styles.leaveText}>{busy ? 'Leaving...' : 'Leave without saving'}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  </Modal>
);

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20, backgroundColor: 'rgba(11,10,46,0.55)' },
  card: { width: '100%', maxWidth: 420, borderRadius: 28, padding: 24, backgroundColor: '#FFFFFF', alignItems: 'center', elevation: 10 },
  icon: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF1DA' },
  title: { marginTop: 16, fontFamily: fonts.sans[800], fontSize: 23, color: brand.ink, textAlign: 'center' },
  message: { marginTop: 10, marginBottom: 20, fontFamily: fonts.sans[400], fontSize: 15, lineHeight: 23, color: brand.sub, textAlign: 'center' },
  row: { width: '100%', flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: brand.border, backgroundColor: '#F0F0FE' },
  score: { width: 46, height: 46, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: brand.primary },
  scoreText: { fontFamily: fonts.sans[800], fontSize: 18, color: '#FFFFFF' },
  rowText: { flex: 1, minWidth: 0 },
  rowTitle: { fontFamily: fonts.sans[800], fontSize: 14, color: brand.ink },
  rowSub: { marginTop: 2, fontFamily: fonts.sans[400], fontSize: 12, color: brand.muted },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: '#FEE8EC' },
  pillText: { fontFamily: fonts.sans[700], fontSize: 11.5, color: brand.danger },
  primary: { width: '100%', marginTop: 20, height: 56, borderRadius: 15, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, backgroundColor: brand.primary },
  primaryText: { fontFamily: fonts.sans[800], fontSize: 16, color: '#FFFFFF' },
  bottomRow: { width: '100%', marginTop: 10, flexDirection: 'row', gap: 10 },
  stay: { flex: 1, height: 50, borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: brand.border, backgroundColor: '#FFFFFF' },
  stayText: { fontFamily: fonts.sans[700], fontSize: 14.5, color: brand.ink },
  leave: { flex: 1, height: 50, borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: brand.dangerBorder, backgroundColor: '#FFFFFF' },
  leaveText: { fontFamily: fonts.sans[700], fontSize: 14.5, color: brand.danger },
  disabled: { opacity: 0.6 },
});
