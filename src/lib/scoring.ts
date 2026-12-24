import { DIMENSIONS } from './types'
import type { Condition } from './condition'
import type { Dim, DimScores, Game, Player, PlayerData, Position, Settings } from './types'

const w = (serve: number, attack: number, receive: number, defense: number, block: number, set: number): DimScores => ({
  serve, attack, receive, defense, block, set,
})
export const DEFAULT_WEIGHTS: Record<Position, DimScores> = {
  大砲: w(1, 2, 2, 1.5, 1, 0),
  攔中: w(1, 1.5, 0.5, 0.5, 2.5, 0),
  舉球: w(1, 0.5, 0, 1.5, 1, 3),
  輔舉: w(1, 1.5, 1, 1.5, 1.5, 1),
  自由: w(0, 0, 3, 3, 0, 0.5),
}

export const DEFAULT_SETTINGS: Settings = {
  base: { serve: 70, attack: 65, receive: 95, defense: 95, block: 65, set: 60 },
  weights: DEFAULT_WEIGHTS,
  offCredit: 50,
  excludeUnset: true,
  rev: 3,
}

export const clamp = (n: number) => Math.min(100, Math.max(20, Math.round(n)))

/** 整列都是 0 視為未出賽（開新比賽會沿用名單，不一定每人都上場） */
export const hasRecord = (p: PlayerData) => Object.values(p.stats).some((n) => n > 0)
export const hasSet = (p: PlayerData) => p.stats.setGood + p.stats.setBad > 0

/** 發球、攻擊、攔網先換算成打滿這麼多局的次數，再套公式；上場局數不同才能比較 */
export const REF_SETS = 3
export const setsPlayed = (p: PlayerData, matchSets: number) => Math.min(p.sets ?? matchSets, matchSets)

/** 有記錄「到位」、可以計算到位率的項目 */
export type PassDim = 'receive' | 'defense'
export const PASS_DIMS: PassDim[] = ['receive', 'defense']
export type Tracked = Record<PassDim, boolean>
/** 該項沒有觸球紀錄時顯示的中性分數，不列入綜合評分與全隊平均 */
export const NO_TOUCH_SCORE = 60

/** v2 記分表沒有「到位」欄：整場都沒有到位紀錄時，沿用只扣失誤的舊公式 */
export const trackedIn = (players: PlayerData[]): Tracked => ({
  receive: players.some((p) => p.stats.receiveGood > 0),
  defense: players.some((p) => p.stats.defenseGood > 0),
})

export const touches = ({ stats: s }: PlayerData, d: PassDim) =>
  d === 'receive' ? s.receiveGood + s.receiveOff + s.receiveError : s.defenseGood + s.defenseOff + s.defenseError

export const noTouchDims = (p: PlayerData, tracked: Tracked): Dim[] =>
  PASS_DIMS.filter((d) => tracked[d] && !touches(p, d))

/** 次數或上場局數太少時分數容易極端，標示僅供參考 */
export const FEW = 5
export const FEW_SETS = 2
export const FEW_NOTE = `接發、防守、舉球不到 ${FEW} 次，或發球、攻擊、攔網上場不到 ${FEW_SETS} 局`
/** 沒有到位紀錄的場次只記失誤，無從得知總次數，因此不標示 */
export const fewDims = (p: PlayerData, tracked: Tracked, sets = REF_SETS): Dim[] => {
  const s = p.stats
  const few = (n: number) => n > 0 && n < FEW
  const out: Dim[] = PASS_DIMS.filter((d) => tracked[d] && few(touches(p, d)))
  if (few(s.setGood + s.setBad)) out.push('set')
  if (sets < FEW_SETS) {
    if (s.serveCount + s.servePoint + s.serveError) out.push('serve')
    if (s.attackPoint + s.attackError) out.push('attack')
    if (s.blockPoint + s.blockError) out.push('block')
  }
  return out
}

/** 到位 100、未到位折算、失分 0 的平均；尚未取整 */
export function passRate(p: PlayerData, d: PassDim, offCredit: number): number {
  const [good, off] =
    d === 'receive' ? [p.stats.receiveGood, p.stats.receiveOff] : [p.stats.defenseGood, p.stats.defenseOff]
  return (good * 100 + off * offCredit) / touches(p, d)
}

export function dimScores(p: PlayerData, { base, offCredit }: Settings, tracked = trackedIn([p]), sets = REF_SETS): DimScores {
  const s = p.stats
  const k = REF_SETS / Math.max(1, sets)
  const pass = (d: PassDim, legacy: number) =>
    !tracked[d] ? legacy : touches(p, d) ? passRate(p, d, offCredit) : NO_TOUCH_SCORE
  return {
    serve: clamp(base.serve + (s.servePoint * 6 - s.serveError * 8) * k + Math.min(s.serveCount * 0.5 * k, 10)),
    attack: clamp(base.attack + (s.attackPoint * 4 - s.attackError * 6) * k),
    receive: clamp(pass('receive', base.receive - s.receiveError * 8 - s.receiveOff * 3)),
    defense: clamp(pass('defense', base.defense - s.defenseError * 8 - s.defenseOff * 3)),
    block: clamp(base.block + (s.blockPoint * 8 - s.blockError * 6) * k),
    set: clamp(hasSet(p) ? (s.setGood / (s.setGood + s.setBad)) * 100 : base.set),
  }
}

/** 不列入綜合評分的項目 */
export function excludedDims(p: PlayerData, settings: Settings, noTouch = noTouchDims(p, trackedIn([p]))): Dim[] {
  return DIMENSIONS.map((d) => d.key).filter(
    (d) =>
      settings.weights[p.position][d] === 0 ||
      noTouch.includes(d) ||
      (d === 'set' && settings.excludeUnset && !hasSet(p)),
  )
}

export function overallScore(
  p: PlayerData,
  settings: Settings,
  scores = dimScores(p, settings),
  excluded = excludedDims(p, settings),
): number {
  const weight = settings.weights[p.position]
  const all = DIMENSIONS.map((d) => d.key)
  const counted = all.filter((d) => !excluded.includes(d))
  // 所有項目都不列入時（例如自由球員只有犯規紀錄）退回全部平均
  const dims = counted.length ? counted : all
  const total = dims.reduce((n, d) => n + weight[d], 0)
  // 權重全部為 0 時退回等權平均，避免除以 0
  const sum = dims.reduce((n, d) => n + scores[d] * (total > 0 ? weight[d] : 1), 0)
  return Math.round(sum / (total > 0 ? total : dims.length))
}

export interface Rated {
  player: Player
  scores: DimScores
  overall: number
  excluded: Dim[]
  /** 這個位置權重為 0 的項目 */
  weightless: Dim[]
  /** 上場局數合計 */
  sets: number
  /** 有到位紀錄、改用到位率的項目 */
  tracked: Tracked
  /** 沒有觸球紀錄的接發或防守 */
  noTouch: Dim[]
  /** 次數少、分數僅供參考的項目 */
  few: Dim[]
  /** 只有「所有比賽」才有：出賽的各場，由新到舊 */
  history?: { game: Game; scores: DimScores; overall: number; noTouch: Dim[]; few: Dim[]; sets: number; condition?: Condition }[]
  /** 有狀態不佳的場次時才有：只計狀態正常場次的評分；全部場次都不佳時為 null */
  normal?: Rated | null
  /** 出賽超過 3 場時才有：只計最近 3 場 */
  recent?: Rated
}
export interface TeamRating {
  rated: Rated[]
  average: DimScores
  overall: number
}

export function rateTeam(players: Player[], settings: Settings, matchSets = REF_SETS): TeamRating {
  const tracked = trackedIn(players)
  return summarize(players.filter(hasRecord).map((player) => ({ player, ...ratePlayer(player, settings, tracked, matchSets) })))
}

export const weightlessDims = (p: PlayerData, settings: Settings) =>
  DIMENSIONS.map((d) => d.key).filter((d) => settings.weights[p.position][d] === 0)

/** tracked 取自整場比賽：隊友有到位紀錄，就代表這場有在記 */
export function ratePlayer(p: PlayerData, settings: Settings, tracked: Tracked, matchSets = REF_SETS) {
  const sets = setsPlayed(p, matchSets)
  const noTouch = noTouchDims(p, tracked)
  const excluded = excludedDims(p, settings, noTouch)
  const scores = dimScores(p, settings, tracked, sets)
  return {
    scores,
    overall: overallScore(p, settings, scores, excluded),
    excluded,
    weightless: weightlessDims(p, settings),
    sets,
    tracked,
    noTouch,
    few: fewDims(p, tracked, sets),
  }
}

export function summarize(rated: Rated[]): TeamRating {
  const mean = (f: (r: Rated) => number, rows = rated) =>
    rows.length ? Math.round(rows.reduce((n, r) => n + f(r), 0) / rows.length) : 0
  return {
    rated,
    average: Object.fromEntries(
      DIMENSIONS.map(({ key }) => [key, mean((r) => r.scores[key], rated.filter((r) => !r.noTouch.includes(key)))]),
    ) as DimScores,
    overall: mean((r) => r.overall),
  }
}

export const formatDiff = (d: number) => (d > 0 ? `+${d}` : d < 0 ? `${d}` : '±0')
export const diffColor = (d: number) => (d > 0 ? '#15803D' : d < 0 ? '#DC2626' : '#64748B')
