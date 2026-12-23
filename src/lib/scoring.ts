import { DIMENSIONS } from './types'
import type { Dim, DimScores, Game, Player, PlayerData, Settings } from './types'

export const DEFAULT_SETTINGS: Settings = {
  base: { serve: 70, attack: 65, receive: 95, defense: 95, block: 65, set: 60 },
  weight: { serve: 1, attack: 1, receive: 1, defense: 1, block: 1, set: 1 },
  excludeUnset: false,
  liberoExclude: true,
}

const clamp = (n: number) => Math.min(100, Math.max(20, Math.round(n)))

/** 整列都是 0 視為未出賽（開新比賽會沿用名單，不一定每人都上場） */
export const hasRecord = (p: PlayerData) => Object.values(p.stats).some((n) => n > 0)
export const hasSet = (p: PlayerData) => p.stats.setGood + p.stats.setBad > 0

export function dimScores(p: PlayerData, { base }: Settings): DimScores {
  const s = p.stats
  return {
    serve: clamp(base.serve + s.servePoint * 6 - s.serveError * 8 + Math.min(s.serveCount * 0.5, 10)),
    attack: clamp(base.attack + s.attackPoint * 4 - s.attackError * 6),
    receive: clamp(base.receive - s.receiveError * 8 - s.receiveOff * 3),
    defense: clamp(base.defense - s.defenseError * 8 - s.defenseOff * 3),
    block: clamp(base.block + s.blockPoint * 8 - s.blockError * 6),
    set: clamp(hasSet(p) ? (s.setGood / (s.setGood + s.setBad)) * 100 : base.set),
  }
}

/** 不列入綜合評分的項目 */
export function excludedDims(p: PlayerData, settings: Settings): Dim[] {
  const out: Dim[] = []
  if (settings.liberoExclude && p.position === '自由') out.push('serve', 'block')
  if (settings.excludeUnset && !hasSet(p)) out.push('set')
  return out
}

export function overallScore(p: PlayerData, settings: Settings, scores = dimScores(p, settings)): number {
  const excluded = excludedDims(p, settings)
  const dims = DIMENSIONS.map((d) => d.key).filter((d) => !excluded.includes(d))
  const total = dims.reduce((n, d) => n + settings.weight[d], 0)
  // 權重全部為 0 時退回等權平均，避免除以 0
  const sum = dims.reduce((n, d) => n + scores[d] * (total > 0 ? settings.weight[d] : 1), 0)
  return Math.round(sum / (total > 0 ? total : dims.length))
}

export interface Rated {
  player: Player
  scores: DimScores
  overall: number
  excluded: Dim[]
  /** 只有「所有比賽」才有：出賽的各場，由新到舊 */
  history?: { game: Game; scores: DimScores; overall: number }[]
}
export interface TeamRating {
  rated: Rated[]
  average: DimScores
  overall: number
}

export function rateTeam(players: Player[], settings: Settings): TeamRating {
  return summarize(
    players.filter(hasRecord).map((player) => ({
      player,
      scores: dimScores(player, settings),
      overall: overallScore(player, settings),
      excluded: excludedDims(player, settings),
    })),
  )
}

export function summarize(rated: Rated[]): TeamRating {
  const mean = (f: (r: Rated) => number) =>
    rated.length ? Math.round(rated.reduce((n, r) => n + f(r), 0) / rated.length) : 0
  return {
    rated,
    average: Object.fromEntries(
      DIMENSIONS.map(({ key }) => [key, mean((r) => r.scores[key])]),
    ) as DimScores,
    overall: mean((r) => r.overall),
  }
}

export const formatDiff = (d: number) => (d > 0 ? `+${d}` : d < 0 ? `${d}` : '±0')
export const diffColor = (d: number) => (d > 0 ? '#15803D' : d < 0 ? '#DC2626' : '#64748B')
