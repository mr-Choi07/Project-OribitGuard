import React, { useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { Card } from '@/components/ui';
import { colors } from '@/constants/theme';

// 처음 보는 사람을 위한 쉬운 용어 설명. 화면에 나오는 말을 그대로 풀어 쓴다.
const TERMS: { term: string; desc: string }[] = [
  { term: '최근접', desc: '두 물체가 가장 가까워지는 순간이에요. (영어: TCA)' },
  { term: '궤도 정보', desc: '위성이 어디를 어떻게 도는지 적어 둔 공개 데이터예요. 오래될수록 위치가 부정확해져요. (영어: TLE)' },
  { term: '위성 번호', desc: '위성과 우주쓰레기마다 붙은 고유 번호예요. (영어: NORAD ID)' },
  { term: '충돌확률', desc: '두 물체가 실제로 부딪힐 가능성이에요. 위험 점수와는 다른 값이에요. (영어: Pc)' },
  { term: '위험 점수', desc: '가까운 거리를 “데이터 오래됨 보정 × 속도 보정”으로 나눈 값이에요. 낮을수록 위험하고, 확률이 아니라 “무엇부터 볼지” 정하는 점수예요.' },
  { term: '회피기동', desc: '충돌을 피하려고 위성을 조금 움직이는 일이에요.' },
  { term: '기동 마감', desc: '위성에 움직이라는 명령을 보낼 수 있는 마지막 시각이에요. 이 시각이 지나면 피하고 싶어도 못 피해요.' },
  { term: '교신', desc: '지상국과 위성이 통신하는 거예요. 지상국에서 위성이 하늘 위로 충분히 높이 보일 때만 가능해요.' },
  { term: '기동량', desc: '위성 속도를 바꾸는 크기예요. 단위는 cm/s(1초에 몇 cm 빨라지거나 느려지는지)예요. (영어: Δv)' },
  { term: '우주쓰레기', desc: '수명이 끝난 위성이나 로켓 조각처럼 더 이상 조종되지 않는 물체예요.' },
];

export function Glossary() {
  const [open, setOpen] = useState(false);
  return (
    <Card>
      <TouchableOpacity onPress={() => setOpen((v) => !v)} activeOpacity={0.7} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, fontSize: 16, fontWeight: '800' }}>쉬운 용어 설명</Text>
          <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 2 }}>모르는 말이 나오면 여기서 확인하세요</Text>
        </View>
        <Text style={{ color: colors.text, fontSize: 20, fontWeight: '700' }}>{open ? '−' : '+'}</Text>
      </TouchableOpacity>
      {open ? (
        <View style={{ marginTop: 14, gap: 12 }}>
          {TERMS.map((t) => (
            <View key={t.term}>
              <Text style={{ color: colors.text, fontSize: 14, fontWeight: '800' }}>{t.term}</Text>
              <Text style={{ color: colors.textMuted, fontSize: 14, lineHeight: 21, marginTop: 2 }}>{t.desc}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </Card>
  );
}
