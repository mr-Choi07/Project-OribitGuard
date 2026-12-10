// DB 설계서 테이블 행 타입 (Firestore 컬렉션 1:1)
export type RiskLevel = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'SAFE';
export type ObjType = 'PAYLOAD' | 'DEBRIS' | 'ROCKET_BODY';
export type SatStatus = 'NORMAL' | 'STALE';
export type YN = 'Y' | 'N';

export interface Audit {
  CID?: string | null;
  CDTM?: string | null;
  MID?: string | null;
  MDTM?: string | null;
}

export interface UserRow extends Audit {
  USER_ID: string;
  USER_NAME: string;
  EMAIL: string;
  ROLE_CD: string;
  PUSH_TOKEN: string | null;
}

export interface SatelliteRow extends Audit {
  SAT_ID: number;
  SAT_NAME: string;
  NORAD_ID: string;
  OWNER_USER_ID: string;
  STATUS_CD: SatStatus;
}

export interface TleRow extends Audit {
  TLE_ID: number;
  SAT_ID: number;
  TLE_LINE1: string;
  TLE_LINE2: string;
  EPOCH_DTM: string;
}

export interface EventRow extends Audit {
  EVENT_ID: number;
  SAT_ID: number;
  TARGET_OBJ_NAME: string;
  TARGET_NORAD_ID: string;
  TARGET_OBJ_TYPE: ObjType;
  TCA_DTM: string;
  MISS_DISTANCE: number; // m
  REL_VELOCITY: number; // km/s
  MAX_PROB: number;
  SOURCE_CD: string;
}

export interface RiskRow extends Audit {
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

export interface OrbitCacheRow extends Audit {
  CACHE_ID: number;
  SAT_ID: number;
  CACHE_KEY: string;
  BUCKET: number;
  CALC_DTM: string;
  POSITION_VEC: string;
  POINTS: string;
}

export interface GroundStationRow extends Audit {
  GS_ID: number;
  GS_NAME: string;
  LATITUDE: number;
  LONGITUDE: number;
}

export interface NotificationRow extends Audit {
  NOTI_ID: number;
  USER_ID: string;
  RISK_ID: number;
  EVENT_ID: number;
  RISK_LEVEL_CD: RiskLevel;
  TITLE: string;
  BODY: string;
  PUSHED_YN: YN;
  SENT_DTM: string;
}

export interface NotificationSettingRow extends Audit {
  SETTING_ID: number;
  USER_ID: string;
  RISK_LEVEL_CD: RiskLevel;
  ALARM_YN: YN;
}

export interface AiChatLogRow extends Audit {
  CHAT_ID: number;
  USER_ID: string;
  QUESTION: string;
  ANSWER: string;
}

export interface CodeCommonRow extends Audit {
  CODE_ID: number;
  GROUP_CD: string;
  CODE_VALUE: string;
  CODE_NAME: string;
}

// 확장 테이블(기획서 11개 외): 이벤트별 대응 상태·메모 (OG-F-019)
export type ResponseStatus = 'NEW' | 'REVIEWING' | 'PLANNED' | 'DONE' | 'IGNORED';
export const RESPONSE_STATUSES: ResponseStatus[] = ['NEW', 'REVIEWING', 'PLANNED', 'DONE', 'IGNORED'];

export interface EventResponseRow extends Audit {
  RESP_ID: number;
  EVENT_ID: number;
  USER_ID: string;
  STATUS_CD: ResponseStatus;
  MEMO: string;
}

export interface TableRows {
  TB_USER: UserRow;
  TB_SATELLITE: SatelliteRow;
  TB_TLE_HISTORY: TleRow;
  TB_CONJUNCTION_EVENT: EventRow;
  TB_RISK_ASSESSMENT: RiskRow;
  TB_ORBIT_CACHE: OrbitCacheRow;
  TB_GROUND_STATION: GroundStationRow;
  TB_NOTIFICATION: NotificationRow;
  TB_NOTIFICATION_SETTING: NotificationSettingRow;
  TB_AI_CHAT_LOG: AiChatLogRow;
  TB_CODE_COMMON: CodeCommonRow;
  TB_EVENT_RESPONSE: EventResponseRow;
}
export type TableName = keyof TableRows;

export interface AuthUser {
  uid: string;
  email: string;
}

export interface PkOf {
  TB_USER: never; // USER_ID는 외부(Firebase UID)에서 받으므로 입력에 포함
  TB_SATELLITE: 'SAT_ID';
  TB_TLE_HISTORY: 'TLE_ID';
  TB_CONJUNCTION_EVENT: 'EVENT_ID';
  TB_RISK_ASSESSMENT: 'RISK_ID';
  TB_ORBIT_CACHE: 'CACHE_ID';
  TB_GROUND_STATION: 'GS_ID';
  TB_NOTIFICATION: 'NOTI_ID';
  TB_NOTIFICATION_SETTING: 'SETTING_ID';
  TB_AI_CHAT_LOG: 'CHAT_ID';
  TB_CODE_COMMON: 'CODE_ID';
  TB_EVENT_RESPONSE: 'RESP_ID';
}

// 신규 행 입력: identity PK와 감사 컬럼은 저장소가 채운다
export type NewRow<T extends TableName> = Omit<TableRows[T], keyof Audit | PkOf[T]>;
export type Where = [field: string, op: '==' | '!=' | 'in' | '>' | '>=' | '<' | '<=', value: unknown][];
export interface QueryOptions {
  orderBy?: string;
  desc?: boolean;
  limit?: number;
}
export interface WriteOptions {
  actor?: string;
}

export interface Store {
  kind: 'file' | 'firestore';
  insert<T extends TableName>(table: T, data: NewRow<T>, opts?: WriteOptions): Promise<TableRows[T]>;
  insertMany<T extends TableName>(table: T, rows: NewRow<T>[], opts?: WriteOptions): Promise<TableRows[T][]>;
  get<T extends TableName>(table: T, id: string | number): Promise<TableRows[T] | null>;
  update<T extends TableName>(table: T, id: string | number, patch: Partial<TableRows[T]>, opts?: WriteOptions): Promise<TableRows[T] | null>;
  remove(table: TableName, id: string | number): Promise<void>;
  find<T extends TableName>(table: T, where?: Where, opts?: QueryOptions): Promise<TableRows[T][]>;
  removeWhere(table: TableName, where: Where): Promise<number>;
}
