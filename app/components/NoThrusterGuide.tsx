import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors } from '@/constants/theme';
import type { ObjType } from '@/lib/types';

// 추력기가 없는 위성은 직접 피할 수 없다. 대신 "무엇을 할 수 있는지"를 단계로 안내한다.
export function NoThrusterGuide({ targetName, targetType }: { targetName: string; targetType: ObjType }) {
  const targetIsPayload = targetType === 'PAYLOAD';
  const steps = [
    {
      title: '공식 경보로 다시 확인',
      body: '미 우주군의 공식 충돌 경보(CDM)에서 이 건이 올라왔는지, 충돌확률이 얼마인지 확인하세요. 앱의 점수는 검토 순서를 정하는 용도입니다.',
    },
    targetIsPayload
      ? {
          title: '상대 위성 운영자에게 연락',
          body: `${targetName}은(는) 운영 중인 위성일 수 있어요. 이쪽은 피할 수 없으니, 상대가 움직일 수 있는지 운영자에게 알리고 조율하세요. 연락처는 공식 경보 자료에서 찾을 수 있어요.`,
        }
      : {
          title: '상대는 조종할 수 없는 물체',
          body: `${targetName}은(는) 파편이나 로켓 잔해라서 상대가 피해 주지 않아요. 이쪽도 피할 수 없으므로, 아래 일정 조정과 기록 위주로 대응합니다.`,
        },
    {
      title: '운영 일정 조정',
      body: '최근접 시각 전후의 촬영·통신 계획을 확인하고, 위험 시각에 중요한 작업이 겹치지 않게 조정할 수 있는지 검토하세요.',
    },
    {
      title: '대응 상태와 메모에 기록',
      body: '위 "대응 상태"에 검토 내용과 연락 결과를 남기면, 교대하는 팀원도 같은 상황을 볼 수 있어요.',
    },
  ];
  return (
    <View style={{ gap: 12 }}>
      <Text style={s.lead}>이 위성은 추력기가 없다고 설정되어 있어서 회피기동 시뮬레이터를 쓸 수 없어요. 대신 이렇게 대응합니다.</Text>
      {steps.map((st, i) => (
        <View key={st.title} style={s.step}>
          <View style={s.num}><Text style={s.numText}>{i + 1}</Text></View>
          <View style={{ flex: 1 }}>
            <Text style={s.title}>{st.title}</Text>
            <Text style={s.body}>{st.body}</Text>
          </View>
        </View>
      ))}
      <Text style={s.hint}>추력기 설정은 위성 탭의 각 위성 카드에서 바꿀 수 있어요.</Text>
    </View>
  );
}

const s = StyleSheet.create({
  lead: { color: colors.textMuted, fontSize: 14, lineHeight: 21 },
  step: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  num: { width: 26, height: 26, borderRadius: 13, backgroundColor: colors.bgInk, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  numText: { color: '#fff', fontSize: 13, fontWeight: '800' },
  title: { color: colors.text, fontSize: 15, fontWeight: '800' },
  body: { color: colors.textMuted, fontSize: 14, lineHeight: 20, marginTop: 3 },
  hint: { color: colors.textSubtle, fontSize: 13 },
});
