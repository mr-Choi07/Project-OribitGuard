// LLM 없이 사용자의 실제 위성·위험도 데이터로 답하는 규칙 기반 코치.
// Upstage 키가 없거나 호출이 실패해도 AI 탭이 "데이터에 근거한" 답을 하도록 하는 폴백이다.
import { RECOMMENDATIONS, RISK_LEVELS } from '../lib/risk.ts';
import type { RiskLevel } from '../types.ts';
import type { EventView } from './conjunctions.ts';
import type { SatelliteView } from './satellites.ts';

const LEVEL_KO: Record<RiskLevel, string> = { CRITICAL: '위급', HIGH: '고위험', MEDIUM: '주의', LOW: '낮음', SAFE: '안전' };

const fmtTca = (iso: string): string => {
  // 서버 시간대와 무관하게 한국 시간으로 적는다 (배포 서버는 UTC)
  const d = new Date(new Date(iso).getTime() + 9 * 3_600_000);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
};
const fmtDist = (m: number): string => (m >= 1000 ? `${(m / 1000).toFixed(2)}km` : `${Math.round(m)}m`);

function describe(e: EventView): string {
  const r = e.risk;
  return (
    `${e.SAT_NAME} ↔ ${e.TARGET_OBJ_NAME}(${e.TARGET_OBJ_TYPE}), TCA ${fmtTca(e.TCA_DTM)}, ` +
    `원시거리 ${fmtDist(e.MISS_DISTANCE)}, 상대속도 ${e.REL_VELOCITY < 0 ? '미상' : `${e.REL_VELOCITY}km/s`}` +
    (r ? `, 보정점수 ${r.CORRECTED_RISK_SCORE} → ${LEVEL_KO[r.RISK_LEVEL_CD]}` : '')
  );
}

function has(q: string, ...words: string[]): boolean {
  return words.some((w) => q.includes(w));
}

export function localAnswer(question: string, sats: SatelliteView[], events: EventView[]): string {
  const q = question.toLowerCase().replace(/\s+/g, '');
  const top = events[0];

  if (sats.length === 0) {
    return '아직 등록된 위성이 없어요. 위성 탭에서 NORAD ID로 위성을 등록하면 근접 이벤트를 분석해서 알려드릴게요.';
  }

  if (has(q, '계산', '점수', '보정', '공식', '어떻게', '근거')) {
    const r = top?.risk;
    const base =
      '보정 점수 = 원시 최근접거리(km) ÷ (불확실성 계수 × 상대속도 계수) 이고, 점수가 낮을수록 위험해요.\n' +
      '· 불확실성 계수: 활동위성은 1+(TLE 경과일÷7, 최대 2.0), 우주쓰레기·로켓 잔해는 1+(경과일÷4, 최대 3.0)\n' +
      '· 상대속도 계수: 1+(상대속도÷10, 최대 2.0)\n' +
      '· 등급: 0~2 위급, 2~5 고위험, 5~10 주의, 10~20 낮음, 20 이상 안전';
    if (top && r) {
      return (
        `${base}\n\n예를 들어 가장 위험한 이벤트(${top.TARGET_OBJ_NAME})는 ` +
        `${(top.MISS_DISTANCE / 1000).toFixed(3)}km ÷ (${r.UNCERTAINTY_FACTOR} × ${r.REL_VEL_FACTOR}) = ${r.CORRECTED_RISK_SCORE} 로 ${LEVEL_KO[r.RISK_LEVEL_CD]} 등급이에요.`
      );
    }
    return base;
  }

  if (has(q, 'tle', '갱신', '오래', '최신')) {
    const stale = sats.filter((s) => s.STATUS_CD === 'STALE');
    if (stale.length === 0) return '등록된 위성의 TLE가 모두 24시간 이내라 최신 상태예요.';
    return (
      `TLE 갱신이 필요한 위성이 ${stale.length}기 있어요: ` +
      stale.map((s) => `${s.SAT_NAME}(${s.TLE_AGE_DAYS}일 경과)`).join(', ') +
      '.\nTLE가 오래될수록 불확실성 계수가 커져 같은 거리라도 위험 등급이 올라가요. 위성 탭에서 "TLE 갱신"을 누르면 바로 재평가돼요.'
    );
  }

  if (has(q, '회피', '기동', '조치', '대응', '해야')) {
    if (!top?.risk) return '예정된 근접 이벤트가 없어서 지금은 따로 필요한 조치가 없어요.';
    return `가장 위험한 이벤트: ${describe(top)}\n\n권고사항\n${RECOMMENDATIONS[top.risk.RISK_LEVEL_CD].map((r) => `• ${r}`).join('\n')}\n\n최종 기동 판단은 운영팀과 공식 CDM 확인이 필요해요.`;
  }

  if (has(q, '몇', '요약', '현황', '건수', '오늘', '전체')) {
    const counts = Object.fromEntries(RISK_LEVELS.map((l) => [l, 0])) as Record<RiskLevel, number>;
    for (const e of events) if (e.risk) counts[e.risk.RISK_LEVEL_CD]++;
    const parts = RISK_LEVELS.filter((l) => counts[l] > 0).map((l) => `${LEVEL_KO[l]} ${counts[l]}건`);
    return `등록 위성 ${sats.length}기 기준 앞으로 근접 이벤트는 총 ${events.length}건이에요. ${parts.join(' · ') || '해당 없음'}.`;
  }

  if (has(q, '위험', '급', '임박', '가까', '제일', '가장', '먼저', '1위')) {
    if (!top) return '예정된 근접 이벤트가 없어요. 위성 상태는 모두 안정적이에요.';
    const second = events[1];
    return `가장 위험한 이벤트는 이거예요.\n${describe(top)}${second ? `\n\n그다음은 ${describe(second)}` : ''}\n\n자세한 근거는 충돌분석 탭에서 확인할 수 있어요.`;
  }

  if (has(q, '위성', '내')) {
    return sats.map((s) => `• ${s.SAT_NAME} (NORAD ${s.NORAD_ID}) — ${s.STATUS_CD === 'STALE' ? 'TLE 갱신 필요' : '정상'}, TLE ${s.TLE_AGE_DAYS}일 경과`).join('\n');
  }

  return (
    '이런 걸 물어볼 수 있어요.\n' +
    '• "가장 위험한 이벤트가 뭐야?"\n• "위험도는 어떻게 계산해?"\n• "TLE 갱신이 필요한 위성은?"\n• "회피기동 해야 해?"\n• "오늘 이벤트 몇 건이야?"'
  );
}
