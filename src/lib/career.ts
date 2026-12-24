import { DIMENSIONS, STAT_FIELDS } from './types'
import type { Identity } from './roster'
import type { Rated } from './scoring'
import { semesterOf } from './semester'

const cell = (v: string | number) => (/[",\r\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v))

/** 個人歷年各場的次數與評分，由舊到新；不含當天狀態 */
export function careerCsv(rated: Rated, key: string, who: Identity): string {
  const head = [
    '日期', '對手', '學期', '背號', '位置', '上場局數',
    ...STAT_FIELDS.map((f) => f.label),
    ...DIMENSIONS.map((d) => `${d.label}分數`), '綜合評分',
  ]
  const rows = [...(rated.history ?? [])].reverse().flatMap((h) => {
    const p = h.game.players.find((x) => who.key(x) === key)
    if (!p) return []
    const { date, opponent } = h.game.match
    return [[
      date, opponent, semesterOf(date).label, p.number, p.position, h.sets,
      ...STAT_FIELDS.map((f) => p.stats[f.key]),
      ...DIMENSIONS.map((d) => (h.noTouch.includes(d.key) ? '' : h.scores[d.key])), h.overall,
    ]]
  })
  return '\uFEFF' + [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'
}
