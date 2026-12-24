import { DIMENSIONS } from './types'
import type { Dim, Player } from './types'

export const LEVELS = [
  { key: 'mild', label: '有點不舒服' },
  { key: 'bad', label: '明顯不舒服' },
] as const

/** 只記大部位、不記原因；affects 依動作推估，僅作為看分數時的提醒 */
export const PARTS = [
  { key: 'head', label: '頭', affects: ['receive', 'defense', 'set'] },
  { key: 'arm', label: '手', affects: ['serve', 'attack', 'block', 'set'] },
  { key: 'leg', label: '腳', affects: ['attack', 'receive', 'defense', 'block'] },
  { key: 'belly', label: '腹部', affects: ['serve', 'attack', 'defense', 'block'] },
  { key: 'back', label: '腰背', affects: ['serve', 'attack', 'receive', 'defense'] },
  { key: 'other', label: '其他／不方便說', affects: [] },
] as const satisfies readonly { key: string; label: string; affects: readonly Dim[] }[]

export type Level = (typeof LEVELS)[number]['key']
export type Part = (typeof PARTS)[number]['key']
/** 沒有這個欄位代表狀態正常 */
export interface Condition {
  level: Level
  parts: Part[]
}

export function cleanCondition(raw: any): Condition | undefined {
  const level = LEVELS.find((l) => l.key === raw?.level)?.key
  if (!level) return undefined
  const picked: unknown[] = Array.isArray(raw.parts) ? raw.parts : []
  return { level, parts: PARTS.filter((p) => picked.includes(p.key)).map((p) => p.key) }
}

export function conditionText({ level, parts }: Condition): string {
  const names = PARTS.filter((p) => parts.includes(p.key)).map((p) => p.label)
  return LEVELS.find((l) => l.key === level)!.label + (names.length ? `（${names.join('、')}）` : '')
}

/** 狀態不佳時的提醒；hidden 為本來就不計入的項目 */
export function conditionHint({ condition }: Pick<Player, 'condition'>, hidden: Dim[]): string {
  if (!condition) return ''
  const affected = new Set<Dim>(PARTS.filter((p) => condition.parts.includes(p.key)).flatMap((p) => [...p.affects]))
  const names = DIMENSIONS.filter((d) => affected.has(d.key) && !hidden.includes(d.key)).map((d) => d.label)
  return `${names.length ? `${names.join('、')}可能受影響，` : ''}這場的分數請斟酌看，不要只憑這一場判斷能力。`
}
