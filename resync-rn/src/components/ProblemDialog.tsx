import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { fonts } from '../theme/colors';
import { brand } from '../theme/brand';
import { LineIcon } from './LineIcon';

type Props = {
  visible: boolean;
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  onClose: () => void;
};

export const ProblemDialog: React.FC<Props> = ({ visible, title, message, actionLabel, onAction, onClose }) => (
  <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
    <View style={styles.backdrop}>
      <View style={styles.card} accessibilityViewIsModal accessibilityRole="alert">
        <View style={styles.icon}><LineIcon name="info" size={28} color={brand.danger} /></View>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.message}>{message}</Text>
        {!!actionLabel && !!onAction && (
          <Pressable onPress={onAction} style={styles.action} accessibilityRole="button">
            <Text style={styles.actionText}>{actionLabel}</Text>
          </Pressable>
        )}
        <Pressable onPress={onClose} style={styles.close} accessibilityRole="button" accessibilityLabel="Close">
          <Text style={styles.closeText}>Close</Text>
        </Pressable>
      </View>
    </View>
  </Modal>
);

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20, backgroundColor: 'rgba(11,10,46,0.55)' },
  card: { width: '100%', maxWidth: 420, borderRadius: 28, padding: 24, backgroundColor: '#FFFFFF', alignItems: 'center', elevation: 10 },
  icon: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FEE8EC' },
  title: { marginTop: 16, fontFamily: fonts.sans[800], fontSize: 23, color: brand.ink, textAlign: 'center' },
  message: { marginTop: 10, fontFamily: fonts.sans[400], fontSize: 15, lineHeight: 23, color: brand.sub, textAlign: 'center' },
  action: { width: '100%', marginTop: 22, borderRadius: 15, paddingVertical: 16, alignItems: 'center', backgroundColor: brand.primary },
  actionText: { fontFamily: fonts.sans[800], fontSize: 15, color: '#FFFFFF' },
  close: { width: '100%', marginTop: 10, borderRadius: 14, paddingVertical: 15, alignItems: 'center', borderWidth: 1, borderColor: brand.line },
  closeText: { fontFamily: fonts.sans[700], fontSize: 15, color: brand.ink },
});
