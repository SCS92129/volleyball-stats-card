import type { Game, Store } from './types'
import { hasRecord } from './scoring'
import { sampleState } from './sample'

/** 記住每場比賽上次備份時的內容摘要，用來判斷哪些還沒備份 */
const KEY = 'volleyball-stats-card:backup'
export const BACKUP_EVENT = 'backup-change'

interface Saved {
  /** ISO 時間；只有還原過、沒有下載過備份時為空 */
  at?: string
  games: Record<string, string>
  season?: string
}

/** 鍵排序、略過空值：重新載入或日後新增欄位時，沒改過的資料摘要不變 */
function stable(v: unknown): string {
  if (Array.isArray(v)) return v.length ? `[${v.map(stable).join()}]` : ''
  if (v && typeof v === 'object') {
    const parts = Object.entries(v)
      .map(([k, x]) => [k, stable(x)])
      .filter(([, x]) => x)
      .sort(([a], [b]) => (a < b ? -1 : 1))
    return parts.length ? `{${parts.map(([k, x]) => `${k}:${x}`).join()}}` : ''
  }
  return v ? JSON.stringify(v) : ''
}
export function digest(v: unknown): string {
  let [a, b] = [5381, 52711]
  for (const c of stable(v)) {
    const n = c.codePointAt(0)!
    a = (Math.imul(a, 33) ^ n) >>> 0
    b = (Math.imul(b, 31) + n) >>> 0
  }
  return `${a.toString(36)}-${b.toString(36)}`
}

function read(): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    return raw && typeof raw.games === 'object' && raw.games ? raw : { games: {} }
  } catch {
    return { games: {} }
  }
}
function write(saved: Saved) {
  try {
    localStorage.setItem(KEY, JSON.stringify(saved))
  } catch {
    // 無法保存時提醒會繼續出現，不影響資料
  }
  window.dispatchEvent(new Event(BACKUP_EVENT))
}

/** 沒改過的內建範例與還沒有數據的比賽不需要備份 */
const isSample = ({ match, players }: Game) => {
  const s = sampleState()
  return digest({ match, players }) === digest({ match: s.match, players: s.players })
}
const worthSaving = (g: Game) => g.players.some(hasRecord) && !isSample(g)

/** 不屬於任何一場的內容 */
const extras = ({ season, roster }: Pick<Store, 'season' | 'roster'>) => ({ season, roster })
export const sameExtras = (a: Store, b: Store) => digest(extras(a)) === digest(extras(b))

export function pendingBackup(store: Store): { games: number; season: boolean } {
  const saved = read()
  const games = store.games.filter((g) => worthSaving(g) && saved.games[g.id] !== digest(g)).length
  const season = stable(extras(store)) !== '' && saved.season !== digest(extras(store))
  return { games, season }
}

export function markBackedUp(store: Store) {
  write({
    at: new Date().toISOString(),
    games: Object.fromEntries(store.games.map((g) => [g.id, digest(g)])),
    season: digest(extras(store)),
  })
}
/** 剛從備份檔還原的內容，本來就在備份裡 */
export function markRestored(games: Game[], whole?: Store) {
  const saved = read()
  write({ ...saved, ...(whole && { season: digest(extras(whole)) }), games: { ...saved.games, ...Object.fromEntries(games.map((g) => [g.id, digest(g)])) } })
}
/** 新增記分表原檔後，這一場需要重新備份 */
export function markChanged(gameId: string) {
  const saved = read()
  const { [gameId]: _, ...games } = saved.games
  write({ ...saved, games })
}
export const lastBackup = () => read().at
