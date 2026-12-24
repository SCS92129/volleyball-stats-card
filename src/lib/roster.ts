import type { Game, Player, PlayerData, Position, Roster } from './types'

type Who = Pick<PlayerData, 'number' | 'name'>

export const emptyRoster = (): Roster => ({ graduated: [], merged: {} })

/** 同一場出現兩次以上的姓名：可能是同名同姓，不能只靠姓名認人 */
export function repeatedNames(games: { players: Who[] }[]): Set<string> {
  const out = new Set<string>()
  for (const { players } of games) {
    const seen = new Set<string>()
    for (const { name } of players) {
      const n = name.trim()
      if (n && seen.has(n)) out.add(n)
      seen.add(n)
    }
  }
  return out
}

export interface Identity {
  /** 未套用合併的鍵 */
  base: (p: Who) => string
  key: (p: Who) => string
}

/**
 * 以姓名認人，換背號後成績仍接在一起。沒有姓名時只能用背號；
 * 同一場有同名同姓時，那個姓名改以背號＋姓名分辨。
 */
export function identify(games: Game[], { merged }: Roster): Identity {
  const repeated = repeatedNames(games)
  const base = ({ number, name }: Who) => {
    const n = name.trim()
    return n && !repeated.has(n) ? `\u0000${n}` : `${number}\u0000${n}`
  }
  const root = (key: string) => {
    const seen = new Set<string>()
    while (merged[key] && !seen.has(key)) {
      seen.add(key)
      key = merged[key]
    }
    return key
  }
  return { base, key: (p) => root(base(p)) }
}

/** 顯示用的背號與姓名；players 由新到舊。背號用最近的，合併過的用合併對象的姓名 */
export function describe(key: string, players: Who[], { base }: Identity): Who {
  return {
    number: players.find((p) => p.number)?.number ?? '',
    name: (players.find((p) => base(p) === key) ?? players[0]).name.trim(),
  }
}

export interface RosterEntry extends Who {
  key: string
  /** 以前用過的背號 */
  oldNumbers: string[]
  position: Position
  /** 有數據的場次，由新到舊 */
  games: Game[]
  /** 出現在名單上的所有場次 */
  listed: Set<string>
  graduated: boolean
  /** 合併進來的其他姓名 */
  aliases: { key: string; label: string }[]
}

export const label = ({ number, name }: Who) => `#${number || '－'} ${name || '未命名'}`

/** games 由新到舊 */
export function rosterList(games: Game[], roster: Roster, hasRecord: (p: PlayerData) => boolean): RosterEntry[] {
  const who = identify(games, roster)
  const groups = new Map<string, { game: Game; player: Player }[]>()
  for (const game of games)
    for (const player of game.players) {
      if (!player.name.trim() && !player.number) continue
      const key = who.key(player)
      groups.set(key, [...(groups.get(key) ?? []), { game, player }])
    }
  return [...groups]
    .map(([key, rows]) => {
      const players = rows.map((r) => r.player)
      const shown = describe(key, players, who)
      const aliases = new Map<string, string>()
      for (const p of players) if (who.base(p) !== key) aliases.set(who.base(p), label(p))
      return {
        ...shown,
        key,
        oldNumbers: [...new Set(players.map((p) => p.number))].filter((n) => n && n !== shown.number),
        position: players[0].position,
        games: rows.filter((r) => hasRecord(r.player)).map((r) => r.game),
        listed: new Set(rows.map((r) => r.game.id)),
        graduated: roster.graduated.includes(key),
        aliases: [...aliases].map(([k, l]) => ({ key: k, label: l })),
      }
    })
    .sort((a, b) => Number(a.graduated) - Number(b.graduated) || Number(a.number) - Number(b.number))
}

/** 同一場都在名單上的兩個人不可能是同一人 */
export const canMerge = (a: RosterEntry, b: RosterEntry) => ![...a.listed].some((id) => b.listed.has(id))
