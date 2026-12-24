import type { Condition } from './condition'

export const POSITIONS = ['大砲', '攔中', '舉球', '輔舉', '自由'] as const
export type Position = (typeof POSITIONS)[number]

/** 欄位順序與球隊手寫記分表相同 */
export const STAT_FIELDS = [
  { key: 'serveCount', label: '發球顆數', short: '顆數', group: '發球' },
  { key: 'servePoint', label: '發球得分', short: '得分', group: '發球' },
  { key: 'serveError', label: '發球失分', short: '失分', group: '發球' },
  { key: 'attackCount', label: '攻擊次數', short: '次數', group: '攻擊／吊球' },
  { key: 'attackPoint', label: '攻擊得分', short: '得分', group: '攻擊／吊球' },
  { key: 'attackError', label: '攻擊失分', short: '失分', group: '攻擊／吊球' },
  { key: 'receiveGood', label: '接發到位', short: '到位', group: '接發' },
  { key: 'receiveError', label: '接發失分', short: '失分', group: '接發' },
  { key: 'receiveOff', label: '接發未到位', short: '未到位', group: '接發' },
  { key: 'defenseGood', label: '防守到位', short: '到位', group: '防守' },
  { key: 'defenseError', label: '防守失分', short: '失分', group: '防守' },
  { key: 'defenseOff', label: '防守未到位', short: '未到位', group: '防守' },
  { key: 'blockPoint', label: '攔網得分', short: '得分', group: '攔網' },
  { key: 'blockError', label: '攔網失分', short: '失分', group: '攔網' },
  { key: 'setGood', label: '舉球到位', short: '到位', group: '舉球' },
  { key: 'setBad', label: '舉球沒到位', short: '沒到位', group: '舉球' },
  { key: 'foul', label: '犯規失分', short: '失分', group: '犯規' },
] as const
export type StatKey = (typeof STAT_FIELDS)[number]['key']
export type Stats = Record<StatKey, number>

/** 順時針，由正上方開始 */
export const DIMENSIONS = [
  { key: 'serve', label: '發球' },
  { key: 'attack', label: '攻擊' },
  { key: 'receive', label: '接發' },
  { key: 'defense', label: '防守' },
  { key: 'block', label: '攔網' },
  { key: 'set', label: '舉球' },
] as const
export type Dim = (typeof DIMENSIONS)[number]['key']
export type DimScores = Record<Dim, number>

export interface Notes {
  strength: string
  weakness: string
  training: string
}
export type NoteKey = keyof Notes

export interface PlayerData {
  number: string
  name: string
  position: Position
  stats: Stats
  /** 上場局數；沒有填代表打滿整場 */
  sets?: number
}
export interface Player extends PlayerData {
  id: string
  starter: boolean
  /** 只存教練改過的段落，其餘由系統依數據產生 */
  notes: Partial<Notes>
  /** 當天身體狀態，不影響分數；沒有代表正常 */
  condition?: Condition
}

export interface Match {
  team: string
  opponent: string
  date: string
  sets: number
}

export interface Settings {
  base: DimScores
  /** 各位置的六維權重，0 代表不計入綜合評分 */
  weights: Record<Position, DimScores>
  /** 接發、防守「未到位」折算的分數；到位為 100、失分為 0 */
  offCredit: number
  excludeUnset: boolean
  /** 預設值的版本，用來把舊設定轉換一次 */
  rev: number
}

export interface Game {
  id: string
  match: Match
  players: Player[]
}

/** 實際儲存的內容；評分設定由所有比賽共用 */
export interface Store {
  games: Game[]
  currentId: string
  settings: Settings
  season: Season
  roster: Roster
}

/** 球員名單的標記；鍵由 roster.ts 的 identify 產生 */
export interface Roster {
  graduated: string[]
  /** 被合併的鍵 → 合併對象的鍵 */
  merged: Record<string, string>
}

/** 「所有比賽」專用的評語與先發，以球員的鍵（見 roster.ts）為鍵，不影響各場內容 */
export interface Season {
  notes: Record<string, Partial<Notes>>
  /** null 表示自動選出賽最多的 6 位 */
  starters: string[] | null
}

/** 目前開啟的那一場，各頁籤只需要看到這個 */
export interface AppState {
  match: Match
  players: Player[]
  settings: Settings
}

export const emptyStats = (): Stats =>
  Object.fromEntries(STAT_FIELDS.map((f) => [f.key, 0])) as Stats
