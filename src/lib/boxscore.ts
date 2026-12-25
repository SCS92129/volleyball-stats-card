import type { Game, PlayerData, Stats } from './types'
import { hasRecord, setsPlayed, touches, trackedIn } from './scoring'
import { describe, emptyRoster, identify } from './roster'
import type { Identity } from './roster'

/** of 為總次數；hit 為得分、到位，或得失分相減後的淨得分 */
export interface Rate {
  hit: number
  of: number
}
/** 少於這個次數的比率起伏很大，標示僅供參考 */
export const ENOUGH_TOUCHES = 20
export const isFew = (r: Rate | null) => r !== null && r.of < ENOUGH_TOUCHES

/** 轉播常見的得分與成功率。比率只計有記總次數的場次，沒有時為 null */
export interface Line {
  key: string
  number: string
  name: string
  games: number
  sets: number
  attack: number
  block: number
  serve: number
  points: number
  errors: Record<(typeof ERRORS)[number]['key'], number>
  errorTotal: number
  attackRate: Rate | null
  attackEfficiency: Rate | null
  receiveRate: Rate | null
  /** 發球失分 ÷ 發球顆數；漏記顆數時至少以得失分合計 */
  serveErrorRate: Rate | null
}

/** 直接失分；未到位、舉球沒到位不是失分，不列入 */
export const ERRORS = [
  { key: 'attackError', label: '攻擊' },
  { key: 'serveError', label: '發球' },
  { key: 'receiveError', label: '接發' },
  { key: 'defenseError', label: '防守' },
  { key: 'blockError', label: '攔網' },
  { key: 'foul', label: '犯規' },
] as const

type Entry = { player: PlayerData; tracked: ReturnType<typeof trackedIn>; sets: number }

function line(entries: Entry[], who: Pick<Line, 'key' | 'number' | 'name' | 'games' | 'sets'>): Line {
  const sum = (f: (e: Entry) => number, rows = entries) => rows.reduce((n, e) => n + f(e), 0)
  const total = (k: keyof Stats) => sum((e) => e.player.stats[k])
  const rate = (d: 'attack' | 'receive', f: (s: Stats) => number): Rate | null => {
    const rows = entries.filter((e) => e.tracked[d])
    const n = sum((e) => touches(e.player, d), rows)
    return n ? { hit: sum((e) => f(e.player.stats), rows), of: n } : null
  }
  const [attack, block, serve] = [total('attackPoint'), total('blockPoint'), total('servePoint')]
  const serves = sum(({ player: { stats: s } }) => Math.max(s.serveCount, s.servePoint + s.serveError))
  const errors = Object.fromEntries(ERRORS.map(({ key }) => [key, total(key)])) as Line['errors']
  return {
    ...who,
    attack,
    block,
    serve,
    points: attack + block + serve,
    errors,
    errorTotal: Object.values(errors).reduce((a, b) => a + b, 0),
    attackRate: rate('attack', (s) => s.attackPoint),
    attackEfficiency: rate('attack', (s) => s.attackPoint - s.attackError),
    receiveRate: rate('receive', (s) => s.receiveGood),
    serveErrorRate: serves ? { hit: errors.serveError, of: serves } : null,
  }
}

/** games 由新到舊；includes 為 false 的球員不列入個人與全隊數據 */
export function boxScore(
  games: Game[],
  who: Identity = identify(games, emptyRoster()),
  includes: (key: string) => boolean = () => true,
): { players: Line[]; team: Line } {
  const groups = new Map<string, Entry[]>()
  const played = games.filter((g) => g.players.some((p) => hasRecord(p) && includes(who.key(p))))
  for (const { players, match } of played) {
    const tracked = trackedIn(players)
    for (const player of players.filter(hasRecord)) {
      const key = who.key(player)
      if (!includes(key)) continue
      groups.set(key, [...(groups.get(key) ?? []), { player, tracked, sets: setsPlayed(player, match.sets) }])
    }
  }
  return {
    players: [...groups].map(([key, entries]) =>
      line(entries, {
        key,
        ...describe(key, entries.map((e) => e.player), who),
        games: entries.length,
        sets: entries.reduce((n, e) => n + e.sets, 0),
      }),
    ),
    team: line([...groups.values()].flat(), {
      key: 'team',
      number: '',
      name: '全隊',
      games: played.length,
      sets: played.reduce((n, g) => n + g.match.sets, 0),
    }),
  }
}

export const percent = (r: Rate | null) => (r === null ? '－' : `${Math.round((r.hit / r.of) * 100)}%`)

/** 由高到低（lowFirst 時由低到高）；次數不足的排在足夠的之後，沒有紀錄的排最後 */
export function rankBy(
  lines: Line[],
  value: (l: Line) => number | Rate | null,
  lowFirst = false,
): { line: Line; rank: number | null }[] {
  const order = (l: Line): [number, number] => {
    const v = value(l)
    if (v === null) return [2, 0]
    return typeof v === 'number' ? [0, v] : [isFew(v) ? 1 : 0, v.hit / v.of]
  }
  const ahead = (a: Line, b: Line) => {
    const [x, y] = [order(a), order(b)]
    return x[0] - y[0] || (lowFirst ? x[1] - y[1] : y[1] - x[1])
  }
  return [...lines]
    .sort((a, b) => ahead(a, b) || b.points - a.points)
    .map((line) => ({
      line,
      rank: value(line) === null ? null : 1 + lines.filter((x) => ahead(x, line) < 0).length,
    }))
}
