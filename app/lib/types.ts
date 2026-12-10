export type RiskLevel = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'SAFE';
export type ObjType = 'PAYLOAD' | 'DEBRIS' | 'ROCKET_BODY';
export type YN = 'Y' | 'N';

export interface Satellite {
  SAT_ID: number;
  SAT_NAME: string;
  NORAD_ID: string;
  STATUS_CD: 'NORMAL' | 'STALE';
  TLE_EPOCH_DTM: string | null;
  TLE_AGE_DAYS: number | null;
  TLE_OLD_WARNING: boolean;
}

export interface SatelliteStatus {
  SAT_ID: number;
  SAT_NAME: string;
  NORAD_ID: string;
  STATUS_CD: 'NORMAL' | 'STALE';
  TLE_EPOCH_DTM: string | null;
  TLE_AGE_DAYS: number | null;
}

export interface RiskAssessment {
  RISK_ID: number;
  EVENT_ID: number;
  UNCERTAINTY_FACTOR: number;
  REL_VEL_FACTOR: number;
  CORRECTED_RISK_SCORE: number;
  RISK_LEVEL_CD: RiskLevel;
  DATA_ERROR_YN: YN;
  FAIL_SAFE_YN: YN;
  NOTES: string;
  TLE_AGE_DAYS: number | null;
}

export type ResponseStatus = 'NEW' | 'REVIEWING' | 'PLANNED' | 'DONE' | 'IGNORED';

export interface EventResponse {
  RESP_ID: number;
  STATUS_CD: ResponseStatus;
  MEMO: string;
}

export interface ConjunctionEvent {
  EVENT_ID: number;
  SAT_ID: number;
  SAT_NAME: string | null;
  TARGET_OBJ_NAME: string;
  TARGET_NORAD_ID: string;
  TARGET_OBJ_TYPE: ObjType;
  TCA_DTM: string;
  MISS_DISTANCE: number; // m
  REL_VELOCITY: number; // km/s
  MAX_PROB: number;
  SOURCE_CD?: string; // DEMO | SPACETRACK | SOCRATES
  risk: RiskAssessment | null;
  response?: EventResponse | null;
}

export interface SyncState {
  running: boolean;
  lastSuccessAt: string | null;
  lastError: string | null;
  lastRunAt: string | null;
}

export interface RiskSummary {
  date: string;
  satelliteCount: number;
  counts: { high: number; caution: number; safe: number };
  total: number;
}

export interface EventDetail {
  event: ConjunctionEvent;
  satellite: { SAT_NAME: string; NORAD_ID: string };
  basis: {
    formula: string;
    missDistanceKm: number;
    uncertaintyFactor: number;
    relVelFactor: number;
    correctedRiskScore: number;
    tleAgeDays: number | null;
    dataError: boolean;
    failSafe: boolean;
    notes: string[];
  } | null;
  recommendations: string[];
}

export interface TrackPoint {
  t: string;
  lat: number;
  lon: number;
  altKm: number;
}

export interface OrbitResponse {
  satellite: string;
  cached: boolean;
  points: TrackPoint[];
  station?: { name: string; latitude: number; longitude: number };
  tleAgeDays: number;
  warning: string | null;
}

export interface DistancePoint {
  t: string;
  offsetMin: number;
  distanceKm: number;
}

export interface SeriesResponse {
  cached: boolean;
  demo?: boolean;
  tca: string;
  series: DistancePoint[];
  socratesMissKm: number;
}

export interface NotificationSetting {
  RISK_LEVEL_CD: RiskLevel;
  ALARM_YN: YN;
}

export interface ChatResponse {
  answer: string;
  mode: 'live' | 'local' | 'general' | 'fallback';
  satCount: number;
}

export interface UserProfile {
  USER_ID: string;
  USER_NAME: string;
  EMAIL: string;
  ROLE_CD: string;
  PUSH_TOKEN: string | null;
}

// ── 기동 마감 · 시뮬레이터 · 대응 (OG-F-017~019) ─────────────────
export type PlanStatus = 'OK' | 'URGENT' | 'MISSED' | 'EXPIRED';

export interface PlanPass {
  index: number;
  aos: string;
  los: string;
  tMax: string;
  maxElDeg: number;
  feasible: boolean;
}

export interface Plan {
  status: PlanStatus;
  station: { name: string; latitude: number; longitude: number };
  periodMin: number;
  tca: string;
  burnLatest: string;
  passes: PlanPass[];
  passesLeft: number;
  deadlineAt: string | null;
  decideBy: string | null;
  hoursToDeadline: number | null;
  assumptions: { minElevationDeg: number; minEffectOrbits: number; prepHours: number };
}

export interface RiskBrief {
  level: RiskLevel;
  score: number;
}

export interface ManeuverResult {
  dvCms: number;
  burnAt: string;
  hypothetical: boolean;
  leadHours: number;
  displacementM: number;
  missM: { before: number; typical: number; best: number; worst: number };
  before: RiskBrief;
  after: RiskBrief;
  afterWorst: RiskBrief;
  required: { level: RiskLevel; dvCms: number }[];
  model: string;
}

export interface ActionItem {
  event: ConjunctionEvent;
  plan: {
    status: PlanStatus;
    deadlineAt: string | null;
    decideBy: string | null;
    hoursToDeadline: number | null;
    passesLeft: number;
  } | null;
}

// 지구본 (/globe)
export interface GlobePartner {
  eventId: number;
  satId: number;
  satName: string | null;
  name: string;
  noradId: string;
  type: ObjType;
  level: RiskLevel;
  tca: string;
  minutesFromNow: number;
  missKm: number;
  relVelKmS: number;
  source: string;
  lat: number;
  lon: number;
  altKm: number;
}

export interface GlobeKoreaSat {
  id: string;
  name: string;
  type: ObjType;
  epoch: string;
  points: [number, number, number][]; // [lat, lon, altKm]
}

export interface GlobeResponse {
  generatedAt: string;
  partners: GlobePartner[];
  korea: { source: string; fetchedAt: string; stepMin: number; excluded: string[]; items: GlobeKoreaSat[] } | null;
}
