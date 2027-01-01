import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { suggestHabit, type Anchor, type Habit, type Need, type Place } from './habit';

const needs: ReadonlyArray<{value: Need; label: string}> = [
  {value: 'rest', label: 'Rest'}, {value: 'reset', label: 'Reset'}, {value: 'connection', label: 'Connection'},
];
const anchors: ReadonlyArray<{value: Anchor; label: string}> = [
  {value: 'after_waking', label: 'After waking'}, {value: 'after_school', label: 'After daytime activities'}, {value: 'before_bed', label: 'Before bed'},
];
const places: ReadonlyArray<{value: Place; label: string}> = [
  {value: 'quiet_space', label: 'Quiet space'}, {value: 'desk', label: 'Usual seat'}, {value: 'shared_space', label: 'Shared space'},
];
function Choices<T extends string>({title, values, current, select}: {title: string; values: ReadonlyArray<{value: T; label: string}>; current: T | null; select: (value: T) => void}) {
  return <View style={s.group}>
    <Text style={s.label}>{title}</Text>
    <View style={s.row}>{values.map(({value,label}) => (
      <Pressable key={value} accessibilityRole="radio" accessibilityState={{checked: current === value}} accessibilityLabel={label} onPress={() => select(value)} style={[s.choice, current === value && s.selected]}>
        <Text style={s.body}>{current === value ? '✓ ' : ''}{label}</Text>
      </Pressable>
    ))}</View>
  </View>;
}
export function HealthyHabitCard() {
  const [need, setNeed] = useState<Need | null>(null);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const [place, setPlace] = useState<Place | null>(null);
  const [suggestion, setSuggestion] = useState<Habit | null>(null);
  const [expanded, setExpanded] = useState(false);
  const reset = () => { setSuggestion(null); setNeed(null); setAnchor(null); setPlace(null); setExpanded(false); };
  const ready = need !== null && anchor !== null && place !== null;
  return <View testID="healthy-habit-card" style={s.card}>
    <Text accessibilityRole="header" style={s.title}>One small healthy habit</Text>
    <Text style={s.body}>Choose what would support you today. No streaks, pressure, or sharing required.</Text>
    {!expanded ? <Pressable accessibilityRole="button" style={s.action} onPress={() => setExpanded(true)}><Text style={s.actionText}>Choose my routine</Text></Pressable> : <>
      <Text style={s.body}>Your choices are used only by this suggestion feature, in memory. No health account connection is required.</Text>
      <Choices title="What would help?" values={needs} current={need} select={v => {setNeed(v); setSuggestion(null);}} />
      <Choices title="When fits your routine?" values={anchors} current={anchor} select={v => {setAnchor(v); setSuggestion(null);}} />
      <Choices title="Where feels comfortable?" values={places} current={place} select={v => {setPlace(v); setSuggestion(null);}} />
      <Pressable accessibilityRole="button" accessibilityState={{disabled: !ready}} disabled={!ready} style={[s.action,!ready && s.disabled]} onPress={() => setSuggestion(suggestHabit({consent: true, source: 'self_report', need, anchor, place}))}><Text style={s.actionText}>Use my choices to suggest one habit</Text></Pressable>
      {suggestion && <View accessibilityLiveRegion="polite" testID="healthy-habit-result" style={s.result}>
        <Text style={s.label}>{suggestion.habit}</Text>
        <Text style={s.body}>When: {suggestion.when}</Text>
        <Text style={s.body}>Where: {suggestion.where}</Text>
        <Text style={s.body}>Busy day: {suggestion.busyVersion}</Text>
        <Text style={s.body}>Skipping a day is fine. This is general wellbeing support, not medical advice.</Text>
      </View>}
      <Pressable accessibilityRole="button" onPress={reset} style={s.choice}><Text style={s.body}>Clear choices and close</Text></Pressable>
    </>}
  </View>;
}
const s = StyleSheet.create({
  card: {marginHorizontal: 16, marginVertical: 12, padding: 16, gap: 12, backgroundColor: '#211B35', borderWidth: 1, borderColor: '#A78BFA', borderRadius: 16},
  title: {color: '#FFF', fontSize: 19, fontWeight: '700'},
  label: {color: '#FFF', fontSize: 16, fontWeight: '600'},
  body: {color: '#EEE9FC', fontSize: 14, lineHeight: 21},
  group: {gap: 6}, row: {flexDirection: 'row', flexWrap: 'wrap', gap: 8},
  choice: {minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, borderColor: '#B8A9E0', borderWidth: 1},
  selected: {backgroundColor: '#4C3978', borderColor: '#FFF'},
  action: {minHeight: 44, padding: 12, justifyContent: 'center', backgroundColor: '#E0D5FF', borderRadius: 10},
  actionText: {color: '#211B35', fontSize: 15, fontWeight: '700'}, disabled: {opacity: 0.65},
  result: {gap: 8, padding: 12, borderRadius: 10, backgroundColor: '#34264C'},
});
