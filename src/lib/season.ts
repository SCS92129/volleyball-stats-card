import { STAT_FIELDS, emptyStats } from './types'
import type { Dim, DimScores, Game, Player, Store } from './types'
import {
  FEW, NO_TOUCH_SCORE, RATE_DIMS, clamp, dimScores, excludedDims, fewDims, hasRecord, overallScore, rateScore,
  ratePlayer, rateTeam, setsPlayed, summarize, touches, trackedIn, weightlessDims,
} from './scoring'
import type { RateDim, Rated, TeamRating, Tracked } from './scoring'
import { describe, identify } from './roster'
import type { Identity } from './roster'
import { MAX_STARTERS } from './storage'

/** 日期新到舊；同一天則較晚建立的在前 */
export const newestFirst = (games: Game[]) =>
  games
    .map((game, index) => ({ game, index }))
    .sort((a, b) => b.game.match.date.localeCompare(a.game.match.date) || b.index - a.index)
    .map(({ game }) => game)

export const gameLabel = ({ match }: Game) => `${match.date || '未填日期'} VS. ${match.opponent || '未填對手'}`

/** 「所有比賽」的球員 id 為這個字首加上球員的鍵 */
export const SEASON_ID = 'season:'

/** 先發參考：場次足夠才列入比較、視為差不多的分差、近況採計的場數 */
export const ENOUGH_GAMES = 3
export const CLOSE = 5
export const RECENT_GAMES = 3
export const enoughData = (r: Rated) => (r.history?.length ?? 0) >= ENOUGH_GAMES

/**
 * 所有比賽的發球、攻擊、攔網：次數與上場局數各自加總，再以每局平均套公式。
 * 不能只加總次數：得失分會隨場次累積，幾場之後就全部頂到 100 或 20。
 * 舉球本來就是比率，因此用全部場次的到位率。
 * 接發、防守與有記次數的攻擊同理：有紀錄的場次合併計算比率，再與沒有到位紀錄的舊場次依場數平均。
 */
/** withGraduates 為 false 時，畢業生不列入名單與全隊平均 */
export function rateSeason({ games, settings, season, roster }: Store, withGraduates = false): TeamRating {
  const who = identify(games, roster)
  const groups = new Map<string, { game: Game; player: Player }[]>()
  const trackedBy = new Map<Game, Tracked>()
  for (const game of newestFirst(games)) {
    trackedBy.set(game, trackedIn(game.players))
    for (const player of game.players.filter(hasRecord)) {
      const key = who.key(player)
      if (!withGraduates && roster.graduated.includes(key)) continue
      groups.set(key, [...(groups.get(key) ?? []), { game, player }])
    }
  }

  const rate = (key: string, played: { game: Game; player: Player }[]) => {
    const { position } = played[0].player
    const { number, name } = describe(key, played.map((x) => x.player), who)
    const stats = emptyStats()
    for (const { player } of played) for (const f of STAT_FIELDS) stats[f.key] += player.stats[f.key]
    const player: Player = {
      id: SEASON_ID + key,
      number,
      name,
      position,
      stats,
      notes: season.notes[key] ?? {},
      starter: false,
    }
    const total = played.reduce((n, { game, player: p }) => n + setsPlayed(p, game.match.sets), 0)
    const history = played.map(({ game, player: p }) => {
      const { scores, overall, noTouch, few, sets } = ratePlayer(p, settings, trackedBy.get(game)!, game.match.sets)
      return { game, scores, overall, noTouch, few, sets, condition: p.condition }
    })
    const isTracked = (d: RateDim) => played.some(({ game }) => trackedBy.get(game)![d])
    const tracked: Tracked = {
      attack: isTracked('attack'),
      receive: isTracked('receive'),
      defense: isTracked('defense'),
    }
    // 只計有總次數紀錄的場次，與比率採用的次數一致
    const fewTouches = RATE_DIMS.filter((d) => {
      const n = played.reduce((sum, { game, player: p }) => sum + (trackedBy.get(game)![d] ? touches(p, d) : 0), 0)
      return n > 0 && n < FEW
    })
    const few: Dim[] = [
      ...fewTouches,
      ...fewDims(player, tracked, total).filter((d) => !fewTouches.includes(d as RateDim) && !tracked[d as RateDim]),
    ]
    const passScore = (d: RateDim): number | null => {
      const legacy = history.filter(({ game }) => !trackedBy.get(game)![d]).map((h) => h.scores[d])
      const counted = played.filter(({ game, player: p }) => trackedBy.get(game)![d] && touches(p, d))
      if (!legacy.length && !counted.length) return null
      const pooled = emptyStats()
      for (const { player: p } of counted) for (const f of STAT_FIELDS) pooled[f.key] += p.stats[f.key]
      const ratio = counted.length ? clamp(rateScore({ ...player, stats: pooled }, d, settings)) : 0
      return Math.round(
        (ratio * counted.length + legacy.reduce((n, v) => n + v, 0)) / (counted.length + legacy.length),
      )
    }
    const pass = { attack: passScore('attack'), receive: passScore('receive'), defense: passScore('defense') }
    const noTouch = RATE_DIMS.filter((d) => pass[d] === null)
    const scores: DimScores = {
      ...dimScores(player, settings, tracked, total),
      // 完全沒記次數時，維持以全部上場局數的每局平均計算
      ...(tracked.attack && { attack: pass.attack ?? NO_TOUCH_SCORE }),
      receive: pass.receive ?? NO_TOUCH_SCORE,
      defense: pass.defense ?? NO_TOUCH_SCORE,
    }
    const excluded = excludedDims(player, settings, noTouch)
    return {
      player,
      scores,
      overall: overallScore(player, settings, scores, excluded),
      excluded,
      weightless: weightlessDims(player, settings),
      sets: total,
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
      ...(played.length > RECENT_GAMES && { recent: rate(key, played.slice(0, RECENT_GAMES)) }),
    }
  })

  const keyOf = (r: Rated) => r.player.id.slice(SEASON_ID.length)
  const starters = new Set(
    season.starters ??
      [...rated]
        .sort((a, b) => b.history.length - a.history.length || b.overall - a.overall)
        .slice(0, MAX_STARTERS)
        .map(keyOf),
  )
  for (const r of rated) r.player.starter = starters.has(keyOf(r))
  rated.sort((a, b) => Number(a.player.number) - Number(b.player.number))
  return summarize(rated)
}

/** 目前背號相同但姓名不同，多半是某一場打錯字，會讓同一人被拆成兩位 */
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
  /** 這個範圍內的比賽，由新到舊 */
  games: Game[]
  identity: Identity
  /** 是否列入這位球員；單場一律列入 */
  includes: (key: string) => boolean
}

export const currentGame = (store: Store) =>
  store.games.find((g) => g.id === store.currentId) ?? store.games[0]

export function buildView(store: Store, scope: Scope, withGraduates = false): View {
  const identity = identify(store.games, store.roster)
  const game = currentGame(store)
  const { match } = game
  if (scope === 'game') {
    return {
      scope,
      team: match.team,
      label: gameLabel(game),
      basis: `${match.sets} 局`,
      fileLabel: match.date || '未填日期',
      rating: rateTeam(game.players, store.settings, match.sets),
      games: [game],
      identity,
      includes: () => true,
    }
  }
  const includes = (key: string) => withGraduates || !store.roster.graduated.includes(key)
  const played = store.games.filter((g) => g.players.some((p) => hasRecord(p) && includes(identity.key(p))))
  return {
    scope,
    team: match.team,
    label: '所有比賽',
    basis: `${played.length} 場，共 ${played.reduce((n, g) => n + g.match.sets, 0)} 局`,
    fileLabel: '所有比賽',
    rating: rateSeason(store, withGraduates),
    games: newestFirst(store.games),
    identity,
    includes,
  }
}
