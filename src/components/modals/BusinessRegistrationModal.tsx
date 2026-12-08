import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { OperatingStructure } from '../../types/business';
import { designSystem } from '../../theme/designSystem';
import { formatCurrency } from '../../utils/formatCurrency';

const { colors, spacing, radius, controls } = designSystem;
const C = {
  page: colors.surfaceDark,
  surface: colors.surfaceDark,
  surfaceRaised: colors.surfaceDarkRaised,
  selected: colors.successDarkSoft,
  warningSurface: colors.dangerDarkSoft,
  text: colors.textOnDark,
  secondary: colors.textOnDarkSecondary,
  tertiary: colors.textOnDarkMuted,
  border: colors.borderDark,
  borderStrong: colors.borderDarkStrong,
  accent: colors.successDark,
  warning: colors.dangerDark,
};

type Props = {
  visible: boolean;
  cash: number;
  acquisitionCost: number;
  filingFee: number;
  includedItems: string[];
  suggestedName?: string;
  onClose: () => void;
  onIncorporate: (name: string, structure: OperatingStructure, fee: number) => boolean;
};

export function BusinessRegistrationModal({
  visible,
  cash,
  acquisitionCost,
  filingFee,
  includedItems,
  suggestedName = 'Copper & Bloom Market',
  onClose,
  onIncorporate,
}: Props) {
  const [name, setName] = useState(suggestedName);
  const [structure, setStructure] = useState<OperatingStructure>('Licensed_Legal');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitting = useRef(false);

  useEffect(() => {
    if (visible) {
      setName(suggestedName);
      setStructure('Licensed_Legal');
      setIsSubmitting(false);
      submitting.current = false;
    }
  }, [visible, suggestedName]);

  const submit = () => {
    const fee = Math.max(0, Number(filingFee) || 0);
    const total = Math.max(0, Number(acquisitionCost) || 0) + fee;
    if (submitting.current) return;
    if (!name.trim()) {
      Alert.alert('Name your company', 'Choose a registered company name to continue.');
      return;
    }
    if (cash < total) {
      Alert.alert('Insufficient cash', `This registration requires ${formatCurrency(total)} total.`);
      return;
    }
    submitting.current = true;
    setIsSubmitting(true);
    const accepted = onIncorporate(name.trim(), structure, fee);
    if (!accepted) {
      submitting.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.keyboard}>
          <SafeAreaView edges={['bottom']} style={styles.sheet}>
            <View style={styles.grabber} />
            <ScrollView
              bounces={false}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.content}
              keyboardShouldPersistTaps="handled"
            >
              <View style={styles.header}>
                <View style={styles.headerCopy}>
                  <Text style={styles.kicker}>COMPANY SETUP</Text>
              <Text style={styles.title}>Register this company</Text>
              <Text style={styles.subtitle}>
                    Review the launch package and total before you file. Your company starts as a separately owned operating business.
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close company setup"
                  onPress={onClose}
                  style={styles.close}
                >
                  <Text style={styles.closeText}>×</Text>
                </Pressable>
              </View>

              <Text style={styles.fieldLabel}>COMPANY NAME</Text>
              <TextInput
                value={name}
                onChangeText={setName}
                returnKeyType="done"
                placeholder="Enter a company name"
                placeholderTextColor={C.tertiary}
                maxLength={40}
                accessibilityLabel="Registered company name"
                style={styles.input}
              />

              <Text style={styles.fieldLabel}>OPERATING STRUCTURE</Text>
              <Pressable
                onPress={() => setStructure('Licensed_Legal')}
                style={[styles.choice, structure === 'Licensed_Legal' && styles.choiceSelected]}
              >
                <View style={styles.choiceHeader}>
                  <View style={styles.radioOuter}>
                    {structure === 'Licensed_Legal' && <View style={styles.radioInner} />}
                  </View>
                  <View style={styles.choiceCopy}>
                    <Text style={styles.choiceTitle}>Main Street Legal</Text>
                    <Text style={styles.choiceMeta}>Conservative structure · 15% audited tax</Text>
                  </View>
                </View>
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Best for</Text>
                  <Text style={styles.detailValue}>Stable growth and government contracts</Text>
                </View>
              </Pressable>

              <Pressable
                onPress={() => setStructure('Shadow_Underground')}
                style={[styles.choice, structure === 'Shadow_Underground' && styles.choiceWarning]}
              >
                <View style={styles.choiceHeader}>
                  <View style={[styles.radioOuter, structure === 'Shadow_Underground' && styles.radioWarning]}>
                    {structure === 'Shadow_Underground' && <View style={styles.radioInnerWarning} />}
                  </View>
                  <View style={styles.choiceCopy}>
                    <Text style={[styles.choiceTitle, structure === 'Shadow_Underground' && styles.warningText]}>
                      Shadow Route
                    </Text>
                    <Text style={styles.choiceMeta}>Higher margin · greater compliance exposure</Text>
                  </View>
                </View>
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Best for</Text>
                  <Text style={styles.detailValue}>Fast expansion with more operating risk</Text>
                </View>
              </Pressable>

              <View style={styles.quote}>
                <Text style={styles.quoteTitle}>REGISTRATION QUOTE</Text>
                <QuoteRow label="Business acquisition & launch package" value={formatCurrency(acquisitionCost)} />
                <QuoteRow label="Filing & compliance" value={formatCurrency(filingFee)} />
                <View style={styles.quoteTotal}>
                  <Text style={styles.summaryLabel}>TOTAL DUE NOW</Text>
                  <Text style={styles.summaryValue}>{formatCurrency(acquisitionCost + filingFee)}</Text>
                </View>
                <Text style={styles.quoteTitle}>INCLUDED AT LAUNCH</Text>
                {includedItems.map((item, index) => (
                  <Text key={`${index}-${item}`} style={styles.includedItem}>• {item}</Text>
                ))}
                <View style={styles.cashRow}>
                  <Text style={styles.summaryLabel}>AVAILABLE FOUNDER CASH</Text>
                  <Text style={styles.cashValue}>{formatCurrency(cash)}</Text>
                </View>
                <Text style={styles.quoteNote}>The total above is deducted once. Your company ownership and launch package are recorded in the same transaction.</Text>
              </View>

              <View style={styles.actions}>
                <Pressable onPress={onClose} style={styles.cancel}>
                  <Text style={styles.cancelText}>Cancel</Text>
                </Pressable>
                <Pressable onPress={submit} disabled={isSubmitting} style={[styles.primary, isSubmitting && styles.primaryDisabled]}>
                  <Text style={styles.primaryText}>{isSubmitting ? 'PROCESSING…' : 'CONFIRM & REGISTER'}</Text>
                </Pressable>
              </View>
            </ScrollView>
          </SafeAreaView>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(1, 7, 15, 0.42)',
  },
  keyboard: {
    width: '100%',
    maxHeight: '94%',
  },
  sheet: {
    backgroundColor: C.surface,
    flexShrink: 1,
    paddingHorizontal: spacing.xl,
    paddingTop: 14,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    borderWidth: 1,
    borderColor: C.borderStrong,
    overflow: 'hidden',
  },
  content: {
    paddingBottom: 12,
  },
  grabber: {
    alignSelf: 'center',
    width: 36,
    height: 3,
    borderRadius: 3,
    backgroundColor: C.border,
    marginBottom: 20,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  headerCopy: {
    flex: 1,
    paddingRight: 16,
  },
  kicker: {
    color: C.tertiary,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
  },
  title: {
    color: C.text,
    fontSize: 25,
    lineHeight: 30,
    fontWeight: '800',
    marginTop: 7,
  },
  subtitle: {
    color: C.secondary,
    fontSize: 13,
    lineHeight: 19,
    marginTop: 9,
  },
  close: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: C.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: {
    color: C.secondary,
    fontSize: 23,
    lineHeight: 25,
  },
  fieldLabel: {
    color: C.tertiary,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.9,
    marginTop: 22,
    marginBottom: 8,
  },
  input: {
    color: C.text,
    backgroundColor: C.page,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontSize: 15,
  },
  choice: {
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 13,
    padding: 15,
    marginTop: 10,
    backgroundColor: 'transparent',
  },
  choiceSelected: {
    borderColor: C.accent,
    backgroundColor: C.selected,
  },
  choiceWarning: {
    borderColor: C.warning,
    backgroundColor: C.warningSurface,
  },
  choiceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: C.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 11,
  },
  radioWarning: {
    borderColor: C.warning,
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: C.accent,
  },
  radioInnerWarning: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: C.warning,
  },
  choiceCopy: {
    flex: 1,
  },
  choiceTitle: {
    color: C.text,
    fontSize: 15,
    fontWeight: '700',
  },
  warningText: {
    color: C.warning,
  },
  choiceMeta: {
    color: C.secondary,
    fontSize: 11,
    lineHeight: 16,
    marginTop: 3,
  },
  detailRow: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: `${C.border}99`,
    marginTop: 13,
    paddingTop: 11,
  },
  detailLabel: {
    width: 58,
    color: C.tertiary,
    fontSize: 10,
    fontWeight: '700',
  },
  detailValue: {
    flex: 1,
    color: C.secondary,
    fontSize: 11,
    lineHeight: 16,
  },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: C.border,
    marginTop: 20,
    paddingTop: 15,
  },
  summaryLabel: {
    color: C.tertiary,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  summaryValue: {
    color: C.text,
    fontSize: 17,
    fontWeight: '800',
  },
  quote: { marginTop: 18, borderWidth: 1, borderColor: C.border, borderRadius: 12, padding: 12, backgroundColor: C.page },
  quoteTitle: { color: C.tertiary, fontSize: 10, fontWeight: '800', letterSpacing: 0.8, marginBottom: 7, marginTop: 5 },
  quoteRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, paddingVertical: 5 },
  quoteLabel: { flex: 1, color: C.secondary, fontSize: 11, lineHeight: 15 },
  quoteValue: { color: C.text, fontSize: 11, fontWeight: '800' },
  quoteTotal: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, borderTopColor: C.border, marginTop: 5, paddingTop: 10, marginBottom: 12 },
  cashRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, borderTopColor: C.border, marginTop: 8, paddingTop: 9 },
  cashValue: { color: C.text, fontSize: 13, fontWeight: '800' },
  quoteNote: { color: C.tertiary, fontSize: 10, lineHeight: 14, marginTop: 9 },
  includedItem: { color: C.secondary, fontSize: 11, lineHeight: 16, paddingVertical: 1 },
  verified: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 13,
  },
  verifiedDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: C.accent,
    marginRight: 8,
  },
  verifiedText: {
    color: C.accent,
    fontSize: 11,
    fontWeight: '600',
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 20,
  },
  cancel: {
    flex: 1,
    minHeight: controls.primaryHeight,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: {
    color: C.secondary,
    fontSize: 13,
    fontWeight: '700',
  },
  primary: {
    flex: 1.55,
    minHeight: controls.primaryHeight,
    borderRadius: 10,
    backgroundColor: C.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryDisabled: { opacity: 0.65 },
  primaryText: {
    color: C.page,
    fontSize: 13,
    fontWeight: '800',
  },
});

function QuoteRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.quoteRow}>
      <Text style={styles.quoteLabel}>{label}</Text>
      <Text style={styles.quoteValue}>{value}</Text>
    </View>
  );
}

export default BusinessRegistrationModal;
