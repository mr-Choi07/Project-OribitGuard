import React, { useState } from 'react';
import { Platform, Share, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { RESPONSE_ORDER, colors, radius, responseLabels } from '@/constants/theme';
import { api } from '@/lib/api';
import type { ResponseStatus } from '@/lib/types';
import { Button, ErrorBox } from './ui';

interface Props {
  eventId: number;
  initialStatus: ResponseStatus;
  initialMemo: string;
  briefing: string; // 공유할 요약 텍스트
  onChanged?: (status: ResponseStatus) => void;
}

async function shareText(text: string): Promise<string> {
  if (Platform.OS === 'web') {
    const nav = navigator as Navigator & { share?: (d: { text: string }) => Promise<void> };
    if (nav.share) {
      await nav.share({ text });
      return '공유했어요';
    }
    await navigator.clipboard.writeText(text);
    return '요약을 클립보드에 복사했어요';
  }
  await Share.share({ message: text });
  return '';
}

// OG-F-019: 이벤트별 대응 상태·메모. 팀에는 요약 텍스트로 공유한다.
export function ResponsePanel({ eventId, initialStatus, initialMemo, briefing, onChanged }: Props) {
  const [status, setStatus] = useState<ResponseStatus>(initialStatus);
  const [memo, setMemo] = useState(initialMemo);
  const [savedMemo, setSavedMemo] = useState(initialMemo);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const save = async (patch: { status?: ResponseStatus; memo?: string }): Promise<void> => {
    setError(null);
    setNote(null);
    setBusy(true);
    try {
      const r = await api.put<{ status: ResponseStatus; memo: string }>(`/conjunctions/${eventId}/response`, patch);
      setStatus(r.status);
      setSavedMemo(r.memo);
      onChanged?.(r.status);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const changeStatus = (next: ResponseStatus): void => {
    const prev = status;
    setStatus(next); // 즉시 반영, 실패하면 되돌린다
    api
      .put(`/conjunctions/${eventId}/response`, { status: next })
      .then(() => onChanged?.(next))
      .catch((e: Error) => {
        setStatus(prev);
        setError(e.message);
      });
  };

  const share = async (): Promise<void> => {
    try {
      const msg = await shareText(briefing);
      if (msg) setNote(msg);
    } catch {
      /* 사용자가 공유를 취소한 경우 */
    }
  };

  return (
    <View style={{ gap: 12 }}>
      <View style={s.chips}>
        {RESPONSE_ORDER.map((st) => (
          <TouchableOpacity key={st} onPress={() => changeStatus(st)} style={[s.chip, status === st && s.chipOn]}>
            <Text style={[s.chipText, status === st && { color: colors.onPrimary }]}>{responseLabels[st]}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <TextInput
        style={s.input}
        value={memo}
        onChangeText={setMemo}
        placeholder="메모 (예: 3번 교신에서 명령 전송 예정)"
        placeholderTextColor={colors.textSubtle}
        multiline
        maxLength={300}
      />
      {error ? <ErrorBox message={error} /> : null}
      {note ? <Text style={s.note}>{note}</Text> : null}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button label="메모 저장" variant="ghost" onPress={() => void save({ memo })} loading={busy} disabled={memo === savedMemo} style={{ flex: 1 }} />
        <Button label="팀에 공유" onPress={() => void share()} style={{ flex: 1 }} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: radius.chip, borderWidth: 1, borderColor: colors.borderStrong },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: colors.text, fontSize: 14, fontWeight: '700' },
  input: { minHeight: 70, borderRadius: radius.button, backgroundColor: colors.bgSurface, padding: 14, color: colors.text, fontSize: 14, textAlignVertical: 'top' },
  note: { color: colors.success, fontSize: 13 },
});
