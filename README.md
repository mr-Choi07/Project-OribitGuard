# OrbitGuard

소형위성 운영자를 위한 충돌위험(Conjunction) 예측·의사결정 지원 앱 — 동의대학교 프로토타입프로젝트 II (20243594 최승재)

| 구분 | 스택 |
|---|---|
| 앱 (`app/`) | React Native (Expo SDK 54) · expo-router · TypeScript · react-native-svg |
| 서버 (`server/`) | Node.js · Express 5 · TypeScript(tsx) · satellite.js(SGP4) · firebase-admin |
| 데이터 | Space-Track(TLE, 공개 CDM) · CelesTrak(대체) · 시연용 합성 데이터 |
| 저장소 | Firestore (서비스계정 있을 때) · 없으면 `server/data/db.json` 로컬 저장소 |
| AI | Claude (Anthropic API) → Upstage Solar → 규칙 기반 코치 순으로 사용 |

## 실행

```bash
# 서버 (기본 :4000). Firebase·AI 키 없이도 동작 (dev 인증 + 로컬 JSON + 규칙 기반 AI)
cd server && cp .env.example .env && npm install && npm start

# 앱
cd app && cp .env.example .env && npm install && npx expo start     # w: 웹, 실기기는 Expo Go
```

- 실기기에서는 `EXPO_PUBLIC_API_URL`의 localhost를 Expo 개발 서버 호스트(PC IP)로 자동 치환한다.
- `app/.env`에 Firebase 값이 없으면 **개발 모드 로그인**(아무 이메일 + 6자 이상 비밀번호)이 켜진다.
- 서버 `.env`에 `FIREBASE_PROJECT_ID`(+ `FIREBASE_SERVICE_ACCOUNT_PATH`)를 넣으면 ID 토큰 검증과 Firestore/FCM이 활성화된다.
- AI 탭은 `ANTHROPIC_API_KEY`가 있으면 Claude, 없으면 `UPSTAGE_API_KEY`(Solar), 둘 다 없거나 호출이 실패하면 내 위성·위험도 데이터로 답하는 규칙 기반 코치로 응답한다. 최근 대화 8개를 함께 보내 이어서 답하고, 앱에는 대화 기록(최대 10개)이 저장된다.

```bash
cd server && npm test && npm run typecheck   # 자동 테스트(33개) + 타입체크
cd app && npm run typecheck
```

## 실데이터 연동

CelesTrak 서버가 불안정할 때를 위해 **Space-Track**(TLE + 공개 CDM) 연동을 지원한다(현재 기본 실데이터 경로). 계정 발급·점검·실행 방법과 호출 한도 정책은 [docs/REAL_DATA.md](docs/REAL_DATA.md) 참고.
`DATA_SOURCE=auto`(기본)는 `SPACETRACK_USER/PASS` 가 있으면 Space-Track, 없으면 CelesTrak을 쓴다. 점검은 `cd server && npm run check:spacetrack`.

## 시연 모드 (`DEMO_MODE=true`)

`server/.env`에 `DEMO_MODE=true`를 넣으면 외부 데이터 없이 합성 TLE·근접이벤트로 전체 흐름이 동작한다.
앱에는 `DEMO` 배지가 표시되고, 로그인 화면의 "데모로 바로 입장", 마이페이지의 "시연 도구(데모 위성 불러오기 / 내 데이터 초기화)"가 열린다.

- 합성 TLE는 형식·체크섬이 유효하고 SGP4가 LEO 고도를 계산한다 (`server/test/demo.test.ts`).
- 위성 3기 중 STARLINK-4429는 TLE가 3.2일 지난 상태로 시작해 "TLE 갱신"으로 위험도가 재계산되는 것을 보여준다.
- 홈 "위험 요약"은 기본적으로 **지금부터 24시간** 기준이다 (`/risk/summary?date=YYYY-MM-DD`로 KST 하루 조회도 가능).

## 기능정의서 매핑

| 기능ID | 구현 위치 |
|---|---|
| OG-F-001 로그인 | `app/app/login.tsx`, `app/context/AuthContext.tsx` (디바운스 검증, 5회 실패 30초 잠금) |
| OG-F-002~004 홈 | `app/app/(tabs)/index.tsx`, `server/src/routes/api.ts` (`/risk/summary`, `/satellites/status`, `/conjunctions/upcoming`) |
| OG-F-005~006 위성 목록·TLE 등록 | `app/app/(tabs)/satellites.tsx`, `server/src/services/satellites.ts` |
| OG-F-007 궤도 시각화 | `app/app/satellite/[id].tsx`, `server/src/services/orbit.ts` (SGP4, `TB_ORBIT_CACHE`) |
| OG-F-008 근접이벤트 목록 | `server/src/services/conjunctions.ts` (SOCRATES 6시간 배치) |
| **OG-F-009 위험도 보정** | `server/src/lib/risk.ts`, 테스트 `server/test/risk.test.ts` |
| OG-F-010~011 그래프·리포트 | `app/app/event/[id].tsx`, `app/components/DistanceChart.tsx` (핀치줌) |
| OG-F-012~013 알림 | `app/app/(tabs)/alerts.tsx`, `server/src/services/notify.ts` (FCM) |
| OG-F-014~015 AI 코치 | `app/app/(tabs)/ai.tsx`, `server/src/services/ai.ts` (system prompt 컨텍스트 주입, 대화 맥락 유지) |
| OG-F-016 마이페이지 | `app/app/mypage.tsx` |
| **OG-F-017 기동 마감** (확장) | `server/src/services/plan.ts`, `passes.ts` (지상국 패스, SGP4) · `app/components/PlanPanel.tsx` |
| **OG-F-018 회피기동 시뮬레이터** (확장) | `server/src/lib/maneuver.ts` (CW 선형화) · `app/components/ManeuverSim.tsx` |
| **OG-F-019 대응 상태** (확장) | `TB_EVENT_RESPONSE`, `app/components/ResponsePanel.tsx`, 홈 `/actions` |
| **지구본** (확장) | `app/app/globe.tsx`, `app/components/Globe.tsx`, `server/src/services/globe.ts` (`/globe`), 한국 위성 스냅샷 `server/src/data/korea-sats.json` (`npm run snapshot:korea`로 갱신) |
| **추력기 설정** (확장) | `app/lib/useThruster.ts`, `app/components/NoThrusterGuide.tsx` |

OG-F-017~019는 기획서의 "다음 학기 로드맵"(지상국 가시성, 회피기동)을 앞당기고 "위험도 판정 뒤의 의사결정"까지 잇기 위한 확장이다.
DB 11개 테이블은 `server/src/types.ts` / `server/src/store/schema.ts`에서 Firestore 컬렉션과 1:1로 대응한다.

## 위험도 보정 (OG-F-009)

```
CORRECTED_RISK_SCORE = MISS_DISTANCE(km) ÷ (UNCERTAINTY_FACTOR × REL_VEL_FACTOR)
UNCERTAINTY_FACTOR   PAYLOAD: 1 + 경과일/7 (최대 2.0) · DEBRIS/ROCKET_BODY: 1 + 경과일/4 (최대 3.0)
REL_VEL_FACTOR       1 + 상대속도(km/s)/10 (최대 2.0)
등급  0~2 CRITICAL · 2~5 HIGH · 5~10 MEDIUM · 10~20 LOW · 20+ SAFE
```

MISS_DISTANCE가 0 이하이거나 50,000m 초과면 데이터 오류(경고 배지 + HIGH), 계수 계산 실패 시 최댓값 적용 후 등급을 한 단계 상향(Fail-safe)한다.

## 알려진 한계

- 지상궤적은 지도 타일 없이 위경도 격자 위에 그린다 (Expo Go에서 별도 지도 키 없이 동작시키기 위함).
- 거리-시간 그래프는 TLE 전파 기반 추정이라 SOCRATES 최근접 거리와 차이가 날 수 있다.
- Expo Go에서는 푸시 토큰 발급이 제한된다. 안드로이드 APK(`cd app/android && ./gradlew assembleRelease`, `app/google-services.json` 필요)로 빌드하면 FCM을 받는다.
- Firestore는 실제 프로젝트(project-orbitguard)에 읽기·쓰기를 확인했다. 배포 서버(Render)는 서비스 계정 키를 넣기 전까지 로컬 JSON 저장소를 쓴다.
