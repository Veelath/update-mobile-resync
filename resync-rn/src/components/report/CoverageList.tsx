// "See every section": a port of the website's CoverageSummary. A dropdown under the Pairings lists, one line per section with its
// status and what was compared. Shown only when the report carries its ledger (older reports have no data for it).
import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { coverageReport, sectionLabel, STATUS_LABEL, type SectionStatus } from '../../data/coverage';
import type { BackendScanResult, LedgerRow } from '../../data/scans';
import { brand } from '../../theme/brand';

const TONE: Record<SectionStatus, { bg: string; ink: string }> = {
  scanned: { bg: '#ECFDF5', ink: '#065F46' },
  part: { bg: '#FFFBEB', ink: '#92400E' },
  joined: { bg: '#F0F9FF', ink: '#075985' },
  citations: { bg: '#EEF2FF', ink: '#2b25c8' },
  heading: { bg: '#F3F4F6', ink: '#4B5563' },
  excluded: { bg: '#F3F4F6', ink: '#4B5563' },
};

export const CoverageList: React.FC<{ result: BackendScanResult; ledger: LedgerRow[] | undefined }> = ({ result, ledger }) => {
  const [open, setOpen] = useState(false);
  const report = useMemo(() => (ledger ? coverageReport(result, ledger) : null), [result, ledger]);
  if (!report) return null;
  const notChecked = report.notChecked;
  return (
    <View style={styles.box}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={styles.head}>
        <Text style={styles.title}>See every section</Text>
        <Text style={styles.chevron}>{open ? '▴' : '▾'}</Text>
      </Pressable>
      {notChecked > 0 ? (
        <Text style={styles.warn}>{`${notChecked} ${notChecked === 1 ? 'comparison' : 'comparisons'} could not be checked in this scan.`}</Text>
      ) : null}
      {open ? (
        <View style={styles.body}>
          {report.sections.map((section) => (
            <View key={`${section.status}|${section.name}`} style={styles.row}>
              <Text style={[styles.badge, { backgroundColor: TONE[section.status].bg, color: TONE[section.status].ink }]}>
                {STATUS_LABEL[section.status]}
              </Text>
              <Text style={styles.name}>{sectionLabel(section.name, result)}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  box: { borderRadius: 16, borderWidth: 1, borderColor: '#e9e8f1', backgroundColor: '#fff', marginTop: 12 },
  head: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12 },
  title: { flex: 1, fontSize: 13, fontWeight: '700', color: brand.ink },
  chevron: { fontSize: 14, color: brand.hint },
  warn: { paddingHorizontal: 16, paddingBottom: 8, fontSize: 11.5, fontWeight: '700', color: '#92400E' },
  body: { borderTopWidth: 1, borderTopColor: '#eeedfb', paddingHorizontal: 16, paddingVertical: 12, gap: 6 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  badge: { overflow: 'hidden', borderRadius: 999, paddingHorizontal: 6, paddingVertical: 2, fontSize: 10.5, fontWeight: '700' },
  name: { flex: 1, fontSize: 12, lineHeight: 17, fontWeight: '600', color: brand.ink },
});
