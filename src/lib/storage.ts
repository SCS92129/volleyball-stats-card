import { DIMENSIONS, POSITIONS, STAT_FIELDS, emptyStats } from './types'
import type { AppState, DimScores, Player, PlayerData } from './types'
import { DEFAULT_SETTINGS } from './scoring'
import { sampleState } from './sample'

const KEY = 'volleyball-stats-card:v1'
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
      weight: dims(raw.settings?.weight, DEFAULT_SETTINGS.weight, 3),
      excludeUnset: raw.settings?.excludeUnset ?? DEFAULT_SETTINGS.excludeUnset,
      liberoExclude: raw.settings?.liberoExclude ?? DEFAULT_SETTINGS.liberoExclude,
    },
    players: raw.players.map((p: any): Player => ({
      id: str(p?.id) || newId(),
      number: str(p?.number),
      name: str(p?.name),
      position: POSITIONS.includes(p?.position) ? p.position : '大砲',
      starter: Boolean(p?.starter),
      notes: Object.fromEntries(
        ['strength', 'weakness', 'training']
          .filter((k) => typeof p?.notes?.[k] === 'string')
          .map((k) => [k, p.notes[k]]),
      ),
      stats: Object.fromEntries(STAT_FIELDS.map((f) => [f.key, int(p?.stats?.[f.key])])) as Player['stats'],
    })),
  }
}

export function loadState(): AppState {
  try {
    const saved = localStorage.getItem(KEY)
    return saved ? sanitize(JSON.parse(saved)) : sampleState()
  } catch {
    return sampleState()
  }
}

export function saveState(state: AppState): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(state))
    return true
  } catch {
    return false
  }
}
