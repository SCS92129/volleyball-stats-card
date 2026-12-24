import { DIMENSIONS, POSITIONS, STAT_FIELDS, emptyStats } from './types'
import type { AppState, DimScores, Game, Notes, Player, PlayerData, Roster, Settings, Store } from './types'
import type { SheetBackup } from './sheetStore'
import { emptyRoster, identify } from './roster'
import type { Identity, RosterEntry } from './roster'
import { cleanCondition } from './condition'
import { DEFAULT_SETTINGS } from './scoring'
import { sampleState } from './sample'

/** v1 只存一場比賽；v2 起存多場。舊資料讀入後原封不動留著 */
const KEY_V1 = 'volleyball-stats-card:v1'
export const KEY = 'volleyball-stats-card:v2'
export const MAX_STARTERS = 6

const str = (v: unknown, fallback = '') => (typeof v === 'string' ? v : fallback)
const int = (v: unknown, fallback = 0) =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : fallback

export const newId = () => `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

export const newPlayer = (data: Partial<PlayerData>, starter: boolean): Player => ({
  id: newId(),
  number: '',
  name: '',
  position: '大砲',
  stats: emptyStats(),
  notes: {},
  ...data,
  starter,
})

function dims(raw: unknown, fallback: DimScores, max: number): DimScores {
  const o = (raw ?? {}) as Record<string, unknown>
  return Object.fromEntries(
    DIMENSIONS.map(({ key }) => {
      const v = o[key]
      return [key, typeof v === 'number' && v >= 0 && v <= max ? v : fallback[key]]
    }),
  ) as DimScores
}

/** rev 3 起各位置有自己的權重；更早的共用權重乘上各位置預設值，保留使用者調整過的輕重 */
const weights = (raw: any): Settings['weights'] => {
  const shared = dims(raw?.weight, { serve: 1, attack: 1, receive: 1, defense: 1, block: 1, set: 1 }, 3)
  return Object.fromEntries(
    POSITIONS.map((pos) => {
      const base = DEFAULT_SETTINGS.weights[pos]
      if (raw?.rev >= 3) return [pos, dims(raw.weights?.[pos], base, 3)]
      return [
        pos,
        Object.fromEntries(
          DIMENSIONS.map(({ key }) => [key, Math.min(3, Math.round(base[key] * shared[key] * 10) / 10)]),
        ),
      ]
    }),
  ) as Settings['weights']
}

const cleanNotes = (raw: any): Partial<Notes> =>
  Object.fromEntries(
    ['strength', 'weakness', 'training'].filter((k) => typeof raw?.[k] === 'string').map((k) => [k, raw[k]]),
  )

/** 逐欄檢查，避免舊版或損毀的資料讓整頁無法開啟 */
export function sanitize(raw: any): AppState {
  if (!raw || !Array.isArray(raw.players)) return sampleState()
  return {
    match: {
      team: str(raw.match?.team, '動機女排'),
      opponent: str(raw.match?.opponent),
      date: str(raw.match?.date),
      sets: Math.max(1, int(raw.match?.sets, 3)),
    },
    settings: {
      base: dims(raw.settings?.base, DEFAULT_SETTINGS.base, 100),
      weights: weights(raw.settings),
      offCredit: Math.min(100, int(raw.settings?.offCredit, DEFAULT_SETTINGS.offCredit)),
      // rev 2 起預設不計入未舉球者；更早的設定轉換一次，之後依使用者的選擇
      excludeUnset:
        raw.settings?.rev >= 2 && typeof raw.settings.excludeUnset === 'boolean'
          ? raw.settings.excludeUnset
          : DEFAULT_SETTINGS.excludeUnset,
      rev: DEFAULT_SETTINGS.rev,
    },
    players: raw.players.map((p: any): Player => {
      const condition = cleanCondition(p?.condition)
      const sets = int(p?.sets)
      return {
        id: str(p?.id) || newId(),
        number: str(p?.number),
        name: str(p?.name),
        position: POSITIONS.includes(p?.position) ? p.position : '大砲',
        starter: Boolean(p?.starter),
        notes: cleanNotes(p?.notes),
        stats: Object.fromEntries(STAT_FIELDS.map((f) => [f.key, int(p?.stats?.[f.key])])) as Player['stats'],
        ...(sets > 0 && { sets }),
        ...(condition && { condition }),
      }
    }),
  }
}

export const today = () => new Date().toLocaleDateString('sv-SE')

export const newGame = (data: Omit<Game, 'id'>): Game => ({ id: newId().replace('p-', 'g-'), ...data })

/** 畢業生不帶入新比賽；從舊比賽開新比賽時，背號改用最近的 */
function current(players: Player[], roster?: RosterEntry[], identity?: Identity): Player[] {
  if (!roster || !identity) return players
  return players.flatMap((p) => {
    const entry = roster.find((r) => r.key === identity.key(p))
    return entry?.graduated ? [] : [{ ...p, number: entry?.number || p.number }]
  })
}

/** 開新比賽時沿用名單與先發，次數歸零，評語、上場局數與當天狀態清空 */
export const nextGame = ({ match, players }: Game, roster?: RosterEntry[], identity?: Identity): Game =>
  newGame({
    match: { ...match, opponent: '', date: today() },
    players: current(players, roster, identity).map(({ condition: _, sets: __, ...p }) => ({ ...p, stats: emptyStats(), notes: {} })),
  })

const storeFrom = ({ match, players, settings }: AppState): Store => {
  const game = newGame({ match, players })
  return { games: [game], currentId: game.id, settings, season: { notes: {}, starters: null }, roster: emptyRoster() }
}

/** 不是有效的多場資料時回傳 null */
export function sanitizeStore(raw: any): Store | null {
  if (!raw || !Array.isArray(raw.games)) return null
  const ids = new Set<string>()
  const games: Game[] = []
  for (const g of raw.games) {
    if (!Array.isArray(g?.players)) continue
    const { match, players } = sanitize(g)
    const id = str(g.id)
    const game = newGame({ match, players })
    if (id && !ids.has(id)) game.id = id
    ids.add(game.id)
    games.push(game)
  }
  if (!games.length) return null
  const roster = cleanRoster(raw.roster)
  // 較早以背號＋姓名為鍵，轉成現在的鍵；已是新鍵的不變
  const who = identify(games, roster)
  const rekey = (k: string) => {
    const at = k.indexOf('\u0000')
    return at < 0 ? k : who.key({ number: k.slice(0, at), name: k.slice(at + 1) })
  }
  return {
    games,
    currentId: ids.has(raw.currentId) ? raw.currentId : games[0].id,
    settings: sanitize({ players: [], settings: raw.settings }).settings,
    // 較早的紀錄與備份沒有這一項
    season: {
      notes: Object.fromEntries(Object.entries(raw.season?.notes ?? {}).map(([k, v]) => [rekey(k), cleanNotes(v)])),
      starters: Array.isArray(raw.season?.starters)
        ? [...new Set<string>(raw.season.starters.filter((k: unknown) => typeof k === 'string').map(rekey))]
        : null,
    },
    roster,
  }
}

function cleanRoster(raw: any): Roster {
  return {
    graduated: Array.isArray(raw?.graduated) ? raw.graduated.filter((k: unknown) => typeof k === 'string') : [],
    merged: Object.fromEntries(
      Object.entries(raw?.merged ?? {}).filter((e): e is [string, string] => typeof e[1] === 'string'),
    ),
  }
}

export function loadStore(): Store {
  try {
    const saved = localStorage.getItem(KEY)
    if (saved) {
      try {
        const store = sanitizeStore(JSON.parse(saved))
        if (store) return store
      } catch {
        // 往下保留損毀的原始內容
      }
      localStorage.setItem(`${KEY}:damaged`, saved)
    }
    const old = localStorage.getItem(KEY_V1)
    return storeFrom(old ? sanitize(JSON.parse(old)) : sampleState())
  } catch {
    return storeFrom(sampleState())
  }
}

export function saveStore(store: Store): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(store))
    return true
  } catch {
    return false
  }
}

export function removeGame(store: Store, id: string): Store {
  const index = store.games.findIndex((g) => g.id === id)
  if (index < 0) return store
  const rest = store.games.filter((g) => g.id !== id)
  // 至少保留一場可供輸入
  const games = rest.length ? rest : [nextGame(store.games[index])]
  const currentId = store.currentId === id ? games[games.length - 1].id : store.currentId
  return { ...store, games, currentId }
}

const BACKUP_APP = 'volleyball-stats-card'
export const toBackup = (store: Store, sheets: SheetBackup = {}) =>
  JSON.stringify({ app: BACKUP_APP, version: 2, ...store, sheets }, null, 2)

export function parseBackup(text: string): Store | null {
  try {
    const raw = JSON.parse(text.replace(/^\uFEFF/, ''))
    return raw?.app === BACKUP_APP ? sanitizeStore(raw) : null
  } catch {
    return null
  }
}

/** 同一場以備份為準，其餘比賽保留；評分設定不變動 */
export function mergeBackup(store: Store, backup: Store): Store {
  const incoming = new Map(backup.games.map((g) => [g.id, g]))
  const games = store.games.map((g) => {
    const replacement = incoming.get(g.id)
    incoming.delete(g.id)
    return replacement ?? g
  })
  return {
    ...store,
    games: [...games, ...incoming.values()],
    season: {
      notes: { ...store.season.notes, ...backup.season.notes },
      starters: store.season.starters ?? backup.season.starters,
    },
    roster: mergeRoster(store, backup),
  }
}

/** 這台裝置已認得的球員以這台的標記為準，其餘採用備份的 */
function mergeRoster(store: Store, backup: Store): Roster {
  const who = identify(store.games, store.roster)
  const known = new Set(store.games.flatMap((g) => g.players.flatMap((p) => [who.base(p), who.key(p)])))
  return {
    graduated: [...new Set([...store.roster.graduated, ...backup.roster.graduated.filter((k) => !known.has(k))])],
    merged: {
      ...Object.fromEntries(Object.entries(backup.roster.merged).filter(([k]) => !known.has(k))),
      ...store.roster.merged,
    },
  }
}
