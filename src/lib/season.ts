import { DIMENSIONS, STAT_FIELDS, emptyStats } from './types'
import type { Dim, DimScores, Game, Player, Store } from './types'
import {
  FEW, NO_TOUCH_SCORE, PASS_DIMS, clamp, dimScores, excludedDims, fewDims, hasRecord, hasSet, overallScore, passRate,
  ratePlayer, summarize, touches, trackedIn, rateTeam,
} from './scoring'
import type { PassDim, Rated, TeamRating, Tracked } from './scoring'
import { playerKey } from './csv'
import { MAX_STARTERS } from './storage'

/** 日期新到舊；同一天則較晚建立的在前 */
export const newestFirst = (games: Game[]) =>
  games
    .map((game, index) => ({ game, index }))
    .sort((a, b) => b.game.match.date.localeCompare(a.game.match.date) || b.index - a.index)
    .map(({ game }) => game)

export const gameLabel = ({ match }: Game) => `${match.date || '未填日期'} VS. ${match.opponent || '未填對手'}`

/**
 * 所有比賽的能力分數＝各場分數的平均。
 * 不能把次數加總後直接套公式：得失分會隨場次累積，幾場之後就全部頂到 100 或 20。
 * 舉球本來就是比率，因此用全部場次的到位率，沒舉球的場次不會把分數拉向基準分。
 * 接發與防守同理：有到位紀錄的場次合併計算比率，再與沒有到位紀錄的舊場次依場數平均。
 */
export function rateSeason({ games, settings, season }: Store): TeamRating {
  const groups = new Map<string, { game: Game; player: Player }[]>()
  const trackedBy = new Map<Game, Tracked>()
  for (const game of newestFirst(games)) {
    trackedBy.set(game, trackedIn(game.players))
    for (const player of game.players.filter(hasRecord)) {
      const key = playerKey(player)
      groups.set(key, [...(groups.get(key) ?? []), { game, player }])
    }
  }

  const rate = (key: string, played: { game: Game; player: Player }[]) => {
    const { number, name, position } = played[0].player
    const stats = emptyStats()
    for (const { player } of played) for (const f of STAT_FIELDS) stats[f.key] += player.stats[f.key]
    const player: Player = {
      id: `season:${key}`,
      number,
      name,
      position,
      stats,
      notes: season.notes[key] ?? {},
      starter: false,
    }
    const history = played.map(({ game, player: p }) => {
      const { scores, overall, noTouch, few } = ratePlayer(p, settings, trackedBy.get(game)!)
      return { game, scores, overall, noTouch, few, condition: p.condition }
    })
    const isTracked = (d: PassDim) => played.some(({ game }) => trackedBy.get(game)![d])
    const tracked: Tracked = { receive: isTracked('receive'), defense: isTracked('defense') }
    // 只計有到位紀錄的場次，與比率採用的次數一致
    const few = PASS_DIMS.filter((d) => {
      const n = played.reduce((sum, { game, player: p }) => sum + (trackedBy.get(game)![d] ? touches(p, d) : 0), 0)
      return n > 0 && n < FEW
    }) as Dim[]
    if (fewDims(player, tracked).includes('set')) few.push('set')
    const passScore = (d: PassDim): number | null => {
      const legacy = history.filter(({ game }) => !trackedBy.get(game)![d]).map((h) => h.scores[d])
      const counted = played.filter(({ game, player: p }) => trackedBy.get(game)![d] && touches(p, d))
      if (!legacy.length && !counted.length) return null
      const pooled = emptyStats()
      for (const { player: p } of counted) for (const f of STAT_FIELDS) pooled[f.key] += p.stats[f.key]
      const ratio = counted.length ? clamp(passRate({ ...player, stats: pooled }, d, settings.offCredit)) : 0
      return Math.round(
        (ratio * counted.length + legacy.reduce((n, v) => n + v, 0)) / (counted.length + legacy.length),
      )
    }
    const pass = { receive: passScore('receive'), defense: passScore('defense') }
    const noTouch = PASS_DIMS.filter((d) => pass[d] === null)
    const scores = Object.fromEntries(
      DIMENSIONS.map(({ key: d }) => [
        d,
        d === 'receive' || d === 'defense'
          ? (pass[d] ?? NO_TOUCH_SCORE)
          : d === 'set' && hasSet(player)
            ? dimScores(player, settings).set
            : Math.round(history.reduce((n, h) => n + h.scores[d], 0) / history.length),
      ]),
    ) as DimScores
    const excluded = excludedDims(player, settings, noTouch)
    return {
      player,
      scores,
      overall: overallScore(player, settings, scores, excluded),
      excluded,
      tracked,
      noTouch,
      few,
      history,
    }
  }
  const rated = [...groups].map(([key, played]) => {
    const well = played.filter(({ player }) => !player.condition)
    return {
      ...rate(key, played),
      ...(well.length < played.length && { normal: well.length ? rate(key, well) : null }),
    }
  })

  const starters = new Set(
    season.starters ??
      [...rated]
        .sort((a, b) => b.history.length - a.history.length || b.overall - a.overall)
        .slice(0, MAX_STARTERS)
        .map((r) => playerKey(r.player)),
  )
  for (const r of rated) r.player.starter = starters.has(playerKey(r.player))
  rated.sort((a, b) => Number(a.player.number) - Number(b.player.number))
  return summarize(rated)
}

/** 同背號不同姓名，多半是某一場打錯字，會讓同一人被拆成兩位 */
export function nameConflicts(rated: Rated[]): string[] {
  const names = new Map<string, string[]>()
  for (const { player: p } of rated) {
    if (p.number) names.set(p.number, [...(names.get(p.number) ?? []), p.name || '未命名'])
  }
  return [...names].filter(([, n]) => n.length > 1).map(([num, n]) => `#${num}：${n.join('、')}`)
}

export type Scope = 'game' | 'all'

/** 目前檢視的範圍與其評分結果 */
export interface View {
  scope: Scope
  team: string
  label: string
  /** 統計基準文字 */
  basis: string
  fileLabel: string
  rating: TeamRating
}

export const currentGame = (store: Store) =>
  store.games.find((g) => g.id === store.currentId) ?? store.games[0]

export function buildView(store: Store, scope: Scope): View {
  const game = currentGame(store)
  const { match } = game
  if (scope === 'game') {
    return {
      scope,
      team: match.team,
      label: gameLabel(game),
      basis: `${match.sets} 局`,
      fileLabel: match.date || '未填日期',
      rating: rateTeam(game.players, store.settings),
    }
  }
  const played = store.games.filter((g) => g.players.some(hasRecord))
  return {
    scope,
    team: match.team,
    label: '所有比賽',
    basis: `${played.length} 場，共 ${played.reduce((n, g) => n + g.match.sets, 0)} 局`,
    fileLabel: '所有比賽',
    rating: rateSeason(store),
  }
}
