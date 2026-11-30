import React, { useEffect, useState } from 'react';
import { Dimensions, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { fonts } from '../../theme/colors';
import { brand, cardStyle } from '../../theme/brand';
import { BottomSheet } from '../BottomSheet';
import { LineIcon } from '../LineIcon';
import { PressableScale } from '../PressableScale';
import { SavedTemplate, SchoolTemplate, TemplateChapter, countSections, plural, savedLabel } from '../../services/templates';

// A long chapter shows this many sections until "+N more" is tapped
const COLLAPSED = 7;

type ChapterCardProps = {
  number: number;
  chapter: TemplateChapter;
  expanded: boolean;
  onToggle: () => void;
  onRename: (section: number) => void;
  onRemove: (section: number) => void;
  onAdd: () => void;
};

/** One chapter of the template with its sections as chips: tap to rename, × to remove. */
export const ChapterCard: React.FC<ChapterCardProps> = ({ number, chapter, expanded, onToggle, onRename, onRemove, onAdd }) => {
  const long = chapter.sections.length > COLLAPSED + 1;
  const shown = long && !expanded ? chapter.sections.slice(0, COLLAPSED) : chapter.sections;
  return (
    <View style={[cardStyle, styles.chapter]}>
      <View style={styles.chapterHead}>
        <View style={styles.chapterNum}>
          <Text style={styles.chapterNumText}>{number}</Text>
        </View>
        <Text style={styles.chapterTitle}>{chapter.title}</Text>
        <Text style={styles.chapterCount}>{plural(chapter.sections.length, 'section')}</Text>
      </View>
      <View style={styles.chips}>
        {shown.map((section, i) => (
          <View key={`${i}-${section}`} style={styles.chip}>
            <Pressable onPress={() => onRename(i)} accessibilityRole="button" accessibilityLabel={`Rename ${section}`} style={styles.chipLabel}>
              <Text style={styles.chipText}>{section}</Text>
            </Pressable>
            <Pressable onPress={() => onRemove(i)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Remove ${section}`}>
              <LineIcon name="close" size={10} color={brand.icon} strokeWidth={2.4} />
            </Pressable>
          </View>
        ))}
        {long && (
          <Pressable onPress={onToggle} accessibilityRole="button" style={[styles.chip, styles.chipToggle]}>
            <Text style={styles.chipToggleText}>{expanded ? 'Show less' : `+${chapter.sections.length - COLLAPSED} more`}</Text>
          </Pressable>
        )}
        <Pressable onPress={onAdd} accessibilityRole="button" style={[styles.chip, styles.chipAdd]}>
          <LineIcon name="plus" size={11} color={brand.sub} strokeWidth={2.4} />
          <Text style={styles.chipAddText}>Add section</Text>
        </Pressable>
      </View>
    </View>
  );
};

type HeadingDialogProps = { visible: boolean; title: string; initial: string; onSave: (text: string) => void; onClose: () => void };

/** Names a new section or renames one. */
export const HeadingDialog: React.FC<HeadingDialogProps> = ({ visible, title, initial, onSave, onClose }) => {
  const [text, setText] = useState(initial);
  useEffect(() => {
    if (visible) setText(initial);
  }, [visible, initial]);
  const ready = !!text.trim();
  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.dialog} accessibilityViewIsModal>
          <Text style={styles.dialogTitle}>{title}</Text>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="Section heading"
            placeholderTextColor={brand.placeholder}
            autoFocus
            selectTextOnFocus
            returnKeyType="done"
            onSubmitEditing={() => ready && onSave(text.trim())}
            style={styles.dialogInput}
          />
          <PressableScale onPress={() => onSave(text.trim())} disabled={!ready} style={[styles.primaryBtn, !ready && styles.off]}>
            <Text style={styles.primaryText}>Save</Text>
          </PressableScale>
          <PressableScale onPress={onClose} style={styles.ghostBtn}>
            <Text style={styles.ghostText}>Cancel</Text>
          </PressableScale>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

type SavedSheetProps = { visible: boolean; templates: SavedTemplate[]; onUse: (template: SavedTemplate) => void; onClose: () => void };

/** Picks one of the templates saved on this phone. */
export const SavedTemplatesSheet: React.FC<SavedSheetProps> = ({ visible, templates, onUse, onClose }) => {
  const [picked, setPicked] = useState<string | undefined>(templates[0]?.id);
  useEffect(() => {
    if (visible) setPicked(templates[0]?.id);
  }, [visible, templates]);
  const chosen = templates.find((t) => t.id === picked);
  return (
    <BottomSheet visible={visible} onClose={onClose}>
      <View>
        <Text style={styles.sheetTitle}>Use a saved template</Text>
        <Text style={styles.sheetSub}>Pick a template you saved before. It replaces the sections shown now.</Text>
      </View>
      <ScrollView style={styles.savedList} contentContainerStyle={styles.savedListBody}>
        {templates.map((t) => {
          const on = t.id === picked;
          return (
            <Pressable key={t.id} onPress={() => setPicked(t.id)} accessibilityRole="radio" accessibilityState={{ checked: on }} style={[styles.savedRow, on && styles.savedRowOn]}>
              <View style={styles.ic}>
                <LineIcon name="docLines" size={20} color={brand.primary} />
              </View>
              <View style={styles.flex1}>
                <Text style={styles.savedName} numberOfLines={1}>{t.name}</Text>
                <Text style={styles.savedMeta}>
                  {plural(t.chapters.length, 'chapter')} · {plural(countSections(t.chapters), 'section')} · {savedLabel(t.savedAt)}
                </Text>
              </View>
              {on ? (
                <View style={styles.tick}>
                  <LineIcon name="check" size={14} color="#FFFFFF" strokeWidth={3} />
                </View>
              ) : (
                <View style={styles.tickOff} />
              )}
            </Pressable>
          );
        })}
      </ScrollView>
      <View style={styles.sheetActions}>
        <PressableScale onPress={() => chosen && onUse(chosen)} disabled={!chosen} style={[styles.primaryBtn, !chosen && styles.off]}>
          <Text style={styles.primaryText}>Use this template</Text>
        </PressableScale>
        <PressableScale onPress={onClose} style={styles.ghostBtn}>
          <Text style={styles.ghostText}>Cancel</Text>
        </PressableScale>
      </View>
    </BottomSheet>
  );
};

type ViewerProps = { visible: boolean; template: SchoolTemplate | null; onClose: () => void };

/** The template's chapters and sections as a read-only page. */
export const TemplateViewer: React.FC<ViewerProps> = ({ visible, template, onClose }) => (
  <BottomSheet visible={visible} onClose={onClose}>
    {template && (
      <>
        <View style={styles.viewerHead}>
          <View style={styles.ic}>
            <LineIcon name="docLines" size={20} color={brand.primary} />
          </View>
          <View style={styles.flex1}>
            <Text style={styles.viewerName} numberOfLines={1}>{template.name}</Text>
            <Text style={styles.viewerMeta}>{template.source === 'gdocs' ? 'Linked template' : 'Uploaded template'} · read only</Text>
          </View>
          <PressableScale onPress={onClose} style={styles.smallBtn}>
            <Text style={styles.smallBtnText}>Close</Text>
          </PressableScale>
        </View>
        <ScrollView style={styles.page} contentContainerStyle={styles.pageBody}>
          <Text style={[styles.pageText, styles.pageCenter, styles.bold]}>TEMPLATE HEADINGS</Text>
          <Text style={[styles.pageMeta, styles.pageCenter]}>
            {plural(template.chapters.length, 'chapter')} · {plural(countSections(template.chapters), 'section')}
          </Text>
          {template.chapters.map((chapter, c) => (
            <View key={`${c}-${chapter.title}`}>
              <Text style={[styles.pageText, styles.bold, styles.pageChapter]}>{chapter.title}</Text>
              {chapter.sections.map((section, s) => (
                <Text key={`${s}-${section}`} style={[styles.pageText, styles.pageItem]}>•  {section}</Text>
              ))}
            </View>
          ))}
        </ScrollView>
      </>
    )}
  </BottomSheet>
);

const styles = StyleSheet.create({
  flex1: { flex: 1, minWidth: 0 },
  ic: { width: 40, height: 40, borderRadius: 13, backgroundColor: brand.tint, alignItems: 'center', justifyContent: 'center' },

  // Chapter card
  chapter: { padding: 14 },
  chapterHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  chapterNum: { width: 24, height: 24, borderRadius: 12, backgroundColor: brand.primary, alignItems: 'center', justifyContent: 'center' },
  chapterNumText: { fontFamily: fonts.sans[800], fontSize: 12, color: '#FFFFFF' },
  chapterTitle: { flex: 1, minWidth: 0, fontFamily: fonts.sans[700], fontSize: 12.5, lineHeight: 16, color: brand.ink },
  chapterCount: { fontFamily: fonts.mono[400], fontSize: 10.5, color: brand.muted },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 11 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '100%',
    minHeight: 30,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: brand.line,
    backgroundColor: '#FAFAFF',
  },
  chipLabel: { flexShrink: 1 },
  chipText: { fontFamily: fonts.sans[400], fontSize: 12, color: '#2A2750' },
  chipToggle: { backgroundColor: brand.tint, borderColor: brand.border },
  chipToggleText: { fontFamily: fonts.sans[700], fontSize: 12, color: brand.primary },
  chipAdd: { borderStyle: 'dashed', backgroundColor: '#FFFFFF' },
  chipAddText: { fontFamily: fonts.sans[400], fontSize: 12, color: brand.sub },

  // Heading dialog
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 22, backgroundColor: 'rgba(11,10,46,0.55)' },
  dialog: { width: '100%', maxWidth: 420, borderRadius: 26, padding: 22, gap: 10, backgroundColor: '#FFFFFF', elevation: 10 },
  dialogTitle: { marginBottom: 4, fontFamily: fonts.sans[800], fontSize: 21, letterSpacing: -0.4, color: brand.ink },
  dialogInput: {
    height: 48,
    marginBottom: 6,
    paddingHorizontal: 14,
    paddingVertical: 0,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: brand.primary,
    fontFamily: fonts.sans[400],
    fontSize: 15,
    color: brand.ink,
  },

  // Saved templates sheet
  sheetTitle: { marginBottom: 4, fontFamily: fonts.sans[800], fontSize: 21, letterSpacing: -0.4, color: brand.ink },
  sheetSub: { fontFamily: fonts.sans[400], fontSize: 13.5, lineHeight: 20, color: brand.sub },
  savedList: { maxHeight: 300 },
  savedListBody: { gap: 8 },
  savedRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: brand.line, backgroundColor: '#FFFFFF' },
  savedRowOn: { borderWidth: 2, borderColor: brand.primary, backgroundColor: '#F7F7FF' },
  savedName: { fontFamily: fonts.sans[700], fontSize: 14, color: brand.ink },
  savedMeta: { marginTop: 2, fontFamily: fonts.sans[400], fontSize: 12, color: brand.muted },
  tick: { width: 24, height: 24, borderRadius: 12, backgroundColor: brand.primary, alignItems: 'center', justifyContent: 'center' },
  tickOff: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: '#CFCDE6' },
  sheetActions: { gap: 8, marginTop: 2 },

  // Viewer
  viewerHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 6 },
  viewerName: { fontFamily: fonts.sans[700], fontSize: 15, color: brand.ink },
  viewerMeta: { marginTop: 2, fontFamily: fonts.sans[400], fontSize: 12, color: brand.muted },
  page: { height: Dimensions.get('window').height * 0.62, borderRadius: 6, borderWidth: 1, borderColor: '#D9D8E6', backgroundColor: '#FFFFFF' },
  pageBody: { paddingVertical: 22, paddingHorizontal: 20 },
  pageText: { fontFamily: 'serif', fontSize: 12, lineHeight: 18.6, color: '#111111' },
  pageCenter: { textAlign: 'center' },
  pageMeta: { fontFamily: 'serif', fontSize: 10.5, color: '#666666' },
  pageChapter: { marginTop: 16, marginBottom: 4, fontSize: 12.5 },
  pageItem: { paddingLeft: 8 },
  bold: { fontWeight: '700' },

  // Buttons
  primaryBtn: { height: 52, borderRadius: 15, backgroundColor: brand.primary, alignItems: 'center', justifyContent: 'center' },
  primaryText: { fontFamily: fonts.sans[800], fontSize: 15.5, color: '#FFFFFF' },
  ghostBtn: { height: 48, borderRadius: 15, borderWidth: 1, borderColor: brand.border, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  ghostText: { fontFamily: fonts.sans[700], fontSize: 14.5, color: brand.ink },
  smallBtn: { height: 38, paddingHorizontal: 14, borderRadius: 11, borderWidth: 1, borderColor: brand.border, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  smallBtnText: { fontFamily: fonts.sans[700], fontSize: 12.5, color: brand.ink },
  off: { opacity: 0.45 },
});
