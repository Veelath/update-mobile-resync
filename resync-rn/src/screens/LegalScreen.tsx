import React from 'react';
import { View, Text, ScrollView, Pressable, StyleSheet, StatusBar } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RootStackParamList } from '../navigation/types';
import { LEGAL_UPDATED, PRIVACY_SECTIONS, TERMS_SECTIONS } from '../data/legalText';
import { brand } from '../theme/brand';
import { fonts } from '../theme/colors';
import { LineIcon } from '../components/LineIcon';

type Props = NativeStackScreenProps<RootStackParamList, 'Legal'>;

/** The Terms of Service or Privacy Policy, word for word from the website (data/legalText.ts). */
export const LegalScreen: React.FC<Props> = ({ navigation, route }) => {
  const insets = useSafeAreaInsets();
  const isTerms = route.params?.kind !== 'privacy';
  const sections = isTerms ? TERMS_SECTIONS : PRIVACY_SECTIONS;
  return (
    <View style={styles.page}>
      <StatusBar translucent backgroundColor="transparent" barStyle="dark-content" />
      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <Pressable onPress={() => navigation.goBack()} hitSlop={10} accessibilityRole="button" accessibilityLabel="Back">
          <LineIcon name="back" size={22} color={brand.ink} />
        </Pressable>
        <Text style={styles.title}>{isTerms ? 'Terms of Service' : 'Privacy Policy'}</Text>
      </View>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 28 + insets.bottom }]}>
        <Text style={styles.updated}>Last updated: {LEGAL_UPDATED}</Text>
        {sections.map((section) => (
          <View key={section.title} style={styles.section}>
            <Text style={styles.heading}>{section.title}</Text>
            {section.body.map((item, i) => (
              <Text key={i} style={styles.body}>{item}</Text>
            ))}
          </View>
        ))}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: brand.page },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingBottom: 12 },
  title: { fontFamily: fonts.sans[700], fontSize: 18, color: brand.ink },
  content: { paddingHorizontal: 20 },
  updated: { fontFamily: fonts.sans[400], fontSize: 12, color: brand.hint, marginBottom: 16 },
  section: { marginBottom: 16, gap: 8 },
  heading: { fontFamily: fonts.sans[700], fontSize: 14, color: brand.ink },
  body: { fontFamily: fonts.sans[400], fontSize: 13, lineHeight: 20, color: brand.label },
});
