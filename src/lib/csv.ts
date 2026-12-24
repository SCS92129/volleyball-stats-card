import { POSITIONS, STAT_FIELDS, emptyStats } from './types'
import type { PlayerData, Position } from './types'

const SETS = '上場局數'
const HEADERS = ['背號', '姓名', '位置', SETS, ...STAT_FIELDS.map((f) => f.label)]
/** 較早匯出的 CSV 沒有這些欄位，仍可匯入 */
const OPTIONAL = ['攻擊次數', '接發到位', '防守到位', SETS]
const BOM = '\uFEFF'

const cell = (v: string | number) => {
  const s = String(v)
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function toCsv(players: PlayerData[]): string {
  const rows = players.map((p) => [p.number, p.name, p.position, p.sets ?? '', ...STAT_FIELDS.map((f) => p.stats[f.key])])
  return BOM + [HEADERS, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'
}

export function templateCsv(): string {
  const row = (number: string, name: string, position: Position, values: number[]): PlayerData => ({
    number,
    name,
    position,
    stats: Object.fromEntries(STAT_FIELDS.map((f, i) => [f.key, values[i]])) as PlayerData['stats'],
  })
  // 同一位球員兩列，示範「一局一列」會自動加總
  return toCsv([
    row('1', '範例甲', '舉球', [5, 1, 0, 3, 1, 0, 3, 0, 1, 2, 0, 1, 0, 0, 6, 1, 0]),
    row('1', '範例甲', '舉球', [4, 0, 1, 2, 0, 1, 2, 0, 0, 3, 1, 0, 1, 0, 6, 1, 1]),
    row('5', '範例乙', '大砲', [6, 1, 1, 14, 5, 2, 8, 1, 1, 5, 0, 2, 1, 1, 0, 0, 0]),
  ])
}

export function parseRows(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '')
  const firstLine = src.split(/\r?\n/, 1)[0]
  const sep = !firstLine.includes(',') && firstLine.includes('\t') ? '\t' : firstLine.includes(',') ? ',' : ';'
  const rows: string[][] = []
  let row: string[] = []
  let cur = ''
  let quoted = false
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cur += '"'
        i++
      } else if (c === '"') quoted = false
      else cur += c
    } else if (c === '"') quoted = true
    else if (c === sep) {
      row.push(cur)
      cur = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++
      row.push(cur)
      rows.push(row)
      row = []
      cur = ''
    } else cur += c
  }
  if (cur || row.length) rows.push([...row, cur])
  return rows.map((r) => r.map((v) => v.trim())).filter((r) => r.some(Boolean))
}

export interface CsvResult {
  players: PlayerData[]
  /** 單一球員最多的資料列數，用來推測局數 */
  maxRows: number
  rowCount: number
  errors: string[]
  warnings: string[]
}

export const playerKey = (p: { number: string; name: string }) => `${p.number}\u0000${p.name}`

export function parseCsv(text: string): CsvResult {
  const errors: string[] = []
  const warnings: string[] = []
  const result = (players: PlayerData[] = [], maxRows = 0, rowCount = 0): CsvResult => ({
    players: errors.length ? [] : players,
    maxRows,
    rowCount,
    errors,
    warnings,
  })

  const [head, ...body] = parseRows(text)
  if (!head) {
    errors.push('檔案是空的。')
    return result()
  }
  const headers = head.map((h) => h.replace(/\s/g, ''))
  const missing = HEADERS.filter((h) => !headers.includes(h) && !OPTIONAL.includes(h))
  if (missing.length) {
    errors.push(`缺少欄位：${missing.join('、')}。請使用標準範本的標題列。`)
    return result()
  }
  if (!body.length) {
    errors.push('檔案只有標題列，沒有球員資料。')
    return result()
  }

  const at = (r: string[], h: string) => r[headers.indexOf(h)] ?? ''
  const merged = new Map<string, { data: PlayerData; rows: number; position: string; sets: number; given: boolean }>()
  body.forEach((r, i) => {
    const where = `第 ${i + 1} 筆資料`
    const number = at(r, '背號').replace(/^#/, '')
    const name = at(r, '姓名')
    if (!number && !name) {
      errors.push(`${where}：缺少背號與姓名。`)
      return
    }
    const stats = emptyStats()
    for (const f of STAT_FIELDS) {
      const raw = at(r, f.label).normalize('NFKC')
      if (!raw) continue
      if (!/^\d+(\.0+)?$/.test(raw)) {
        errors.push(`${where}（${name || number}）：「${f.label}」的值「${raw}」不是 0 以上的整數。`)
        continue
      }
      stats[f.key] = Number(raw)
    }
    const rawSets = at(r, SETS).normalize('NFKC')
    if (rawSets && !/^[1-9]\d*$/.test(rawSets)) {
      errors.push(`${where}（${name || number}）：「${SETS}」的值「${rawSets}」不是 1 以上的整數。`)
    }
    // 沒填時，有紀錄的一列算一局；全檔都是一人一列則無從判斷，最後再略過
    const sets = Number(rawSets) || (Object.values(stats).some((n) => n > 0) ? 1 : 0)
    const position = at(r, '位置')
    if (position && !POSITIONS.includes(position as Position)) {
      errors.push(`${where}（${name || number}）：位置「${position}」不在 ${POSITIONS.join('、')} 之中。`)
    }
    const key = playerKey({ number, name })
    const prev = merged.get(key)
    if (!prev) {
      merged.set(key, { data: { number, name, position: '大砲', stats }, rows: 1, position, sets, given: Boolean(rawSets) })
      return
    }
    prev.rows++
    prev.sets += sets
    prev.given ||= Boolean(rawSets)
    for (const f of STAT_FIELDS) prev.data.stats[f.key] += stats[f.key]
    if (position && prev.position && position !== prev.position) {
      warnings.push(`#${number} ${name} 有不同的位置，採用第一筆「${prev.position}」。`)
    }
    prev.position ||= position
  })

  const all = [...merged.values()]
  const seen = new Set<string>()
  const maxRows = Math.max(0, ...all.map((m) => m.rows))
  for (const m of all) {
    if (m.sets && (m.given || maxRows > 1)) m.data.sets = m.sets
    if (m.position) m.data.position = m.position as Position
    else warnings.push(`#${m.data.number} ${m.data.name} 沒有填位置，暫設為「大砲」。`)
    if (m.data.number && seen.has(m.data.number)) {
      warnings.push(`背號 #${m.data.number} 對應到不同姓名，已視為不同球員，請確認姓名是否一致。`)
    }
    seen.add(m.data.number)
  }
  return result(all.map((m) => m.data), maxRows, body.length)
}

/** Excel 繁中版另存「CSV（逗號分隔）」是 Big5，不是 UTF-8，兩種都要能讀 */
export function decodeCsv(buffer: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer)
  } catch {
    return new TextDecoder('big5').decode(buffer)
  }
}
