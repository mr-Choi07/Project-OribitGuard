import { config } from '../config.ts';
import { store } from '../store/index.ts';
import { userEvents, sortByRisk, type EventView } from './conjunctions.ts';
import { withTleInfo, type SatelliteView } from './satellites.ts';
import { localAnswer } from './localCoach.ts';
import type { AuthUser, RiskLevel } from '../types.ts';

const LEVEL_KO: Record<RiskLevel, string> = { CRITICAL: '위급', HIGH: '고위험', MEDIUM: '주의', LOW: '낮음', SAFE: '안전' };
const BASE_PROMPT =
  "너는 소형위성 운영자를 돕는 충돌위험 분석 코치 'Orbit AI'야. 반드시 한국어로만 대답해. " +
  '제공된 데이터에 없는 수치는 지어내지 말고, 최종 회피기동 판단은 운영팀과 공식 CDM 확인이 필요하다고 안내해. ' +
  '이전 대화가 함께 주어지면 그 맥락을 이어서 답해("그건", "그럼" 같은 말은 앞선 내용을 가리켜). 답변은 핵심만 12줄 이내로 간결하게 쓰고, 표나 긴 제목은 쓰지 마. ' +
  '사용자는 우주 분야를 모르는 사람일 수 있어. TCA·TLE·Pc 같은 전문용어는 쓰지 말고 "가장 가까워지는 시각", "궤도 정보", "충돌확률"처럼 쉬운 말로 풀어서 설명해.';

// OG-F-015: 사용자의 위성과 최신 위험도 평가를 system prompt에 주입
export interface PromptContext {
  prompt: string;
  satCount: number;
  live: boolean;
  sats: SatelliteView[];
  events: EventView[];
}

export async function buildSystemPrompt(user: AuthUser): Promise<PromptContext> {
  try {
    const sats = await store.find('TB_SATELLITE', [['OWNER_USER_ID', '==', user.uid]]);
    if (sats.length === 0) return { prompt: `${BASE_PROMPT}\n사용자는 아직 등록한 위성이 없어. 일반 지식으로 답하고 위성 등록을 안내해.`, satCount: 0, live: false, sats: [], events: [] };

    const infos = await Promise.all(sats.map(withTleInfo));
    const all = sortByRisk(await userEvents(user, { from: new Date().toISOString() }));
    const events = all.slice(0, 10);
    const satLines = infos.map(
      (s) => `- ${s.SAT_NAME} (NORAD ${s.NORAD_ID}): ${s.STATUS_CD === 'STALE' ? 'TLE 갱신 필요' : '정상'}, TLE 경과 ${s.TLE_AGE_DAYS ?? '?'}일`,
    );
    const evLines = events.map((e) => {
      const r = e.risk;
      return (
        `- ${e.SAT_NAME} ↔ ${e.TARGET_OBJ_NAME}(${e.TARGET_OBJ_TYPE}) TCA ${e.TCA_DTM} UTC, ` +
        `원시거리 ${(e.MISS_DISTANCE / 1000).toFixed(3)}km, 상대속도 ${e.REL_VELOCITY < 0 ? '미상(계산 불가, Fail-safe 적용)' : `${e.REL_VELOCITY}km/s`}, ` +
        `충돌확률(Pc) ${e.MAX_PROB > 0 ? e.MAX_PROB.toExponential(2) : '미제공'}, 보정점수 ${r?.CORRECTED_RISK_SCORE ?? '?'}, 등급 ${r ? LEVEL_KO[r.RISK_LEVEL_CD] : '?'}`
      );
    });
    const prompt =
      `${BASE_PROMPT}\n현재 시각: ${new Date().toISOString()}\n` +
      `사용자 등록 위성:\n${satLines.join('\n')}\n` +
      `위험도 높은 순 근접 이벤트(최대 10건):\n${evLines.join('\n') || '- 예정된 이벤트 없음'}\n` +
      '보정점수 = 원시거리(km) ÷ (불확실성 계수 × 상대속도 계수), 낮을수록 위험. 불확실성 계수 = 활동위성은 1+TLE경과일/7(최대 2.0), 우주쓰레기·로켓 잔해는 1+경과일/4(최대 3.0). 상대속도 계수 = 1+속도(km/s)/10(최대 2.0). 이 계수들은 실측으로 맞춘 값이 아니라 설계 파라미터이고, 점수는 확률이 아니라 우선순위 점수야. 등급 경계: 0~2 위급, 2~5 고위험, 5~10 주의, 10~20 낮음, 20 이상 안전.';
    return { prompt, satCount: sats.length, live: true, sats: infos, events: all };
  } catch {
    // 데이터 수집 실패 → 일반 지식 기반 응답
    return { prompt: `${BASE_PROMPT}\n실시간 데이터를 불러오지 못했어. 일반 지식으로 답하고 그 사실을 알려줘.`, satCount: 0, live: false, sats: [], events: [] };
  }
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

// 이전 대화 + 이번 질문을 "user 로 시작하고 user/assistant 가 번갈아 나오는" 형태로 정리한다 (Claude API 규칙)
export function buildMessages(history: ChatTurn[], question: string): ChatTurn[] {
  const all: ChatTurn[] = [...history, { role: 'user', content: question }];
  const out: ChatTurn[] = [];
  for (const m of all) {
    const last = out[out.length - 1];
    if (!last && m.role !== 'user') continue; // 첫 메시지는 user
    if (last && last.role === m.role) last.content += `
${m.content}`;
    else out.push({ role: m.role, content: m.content });
  }
  return out;
}

async function askClaude(system: string, question: string, history: ChatTurn[]): Promise<string> {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': config.anthropicApiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: config.anthropicModel, max_tokens: 1500, thinking: { type: 'between_tools' }, system, messages: buildMessages(history, question) }),
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`anthropic ${res.status}`);
  const data = (await res.json()) as { content: { type: string; text?: string }[] };
  const text = data.content.filter((b) => b.type === 'text').map((b) => b.text ?? '').join('').trim();
  if (!text) throw new Error('anthropic empty');
  return text;
}

async function askSolar(system: string, question: string, history: ChatTurn[]): Promise<string> {
  const res = await fetch('https://api.upstage.ai/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.upstageApiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: config.upstageModel, messages: [{ role: 'system', content: system }, ...buildMessages(history, question)], max_tokens: 700 }),
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`upstage ${res.status}`);
  const data = (await res.json()) as { choices: { message: { content: string } }[] };
  return data.choices[0]!.message.content.trim();
}

export type ChatMode = 'live' | 'local' | 'general' | 'fallback';

export async function chat(
  user: AuthUser,
  question: string,
  history: ChatTurn[] = [],
): Promise<{ answer: string; mode: ChatMode; satCount: number }> {
  const ctx = await buildSystemPrompt(user);
  let answer: string;
  let mode: ChatMode = ctx.live ? 'live' : 'general';

  // LLM 키가 없거나 호출이 실패하면 사용자의 실제 데이터로 답하는 규칙 기반 코치로 대체한다
  const useLocal = (): string => {
    mode = 'local';
    return localAnswer(question, ctx.sats, ctx.events);
  };

  const provider = config.anthropicApiKey ? 'anthropic' : config.upstageApiKey ? 'upstage' : null;
  if (!provider) {
    answer = useLocal();
  } else {
    try {
      answer = provider === 'anthropic' ? await askClaude(ctx.prompt, question, history) : await askSolar(ctx.prompt, question, history);
    } catch {
      answer = ctx.live ? useLocal() : '통신에 문제가 생겼어요. 잠시 후 다시 시도해 주세요. (일반 안내 모드)';
      if (!ctx.live) mode = 'fallback';
    }
  }

  await store.insert(
    'TB_AI_CHAT_LOG',
    { USER_ID: user.uid, QUESTION: question.slice(0, 500), ANSWER: answer.slice(0, 1000) },
    { actor: user.uid },
  );
  return { answer, mode, satCount: ctx.satCount };
}
