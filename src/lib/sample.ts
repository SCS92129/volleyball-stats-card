import { STAT_FIELDS } from './types'
import type { AppState, Player, Position, Stats } from './types'
import { DEFAULT_SETTINGS } from './scoring'

const player = (number: string, name: string, position: Position, v: number[]): Player => ({
  id: `sample-${number}`,
  number,
  name,
  position,
  starter: true,
  notes: {},
  stats: Object.fromEntries(STAT_FIELDS.map((f, i) => [f.key, v[i]])) as Stats,
})

/** 虛構的 3 局合計數據 */
export const sampleState = (): AppState => ({
  match: { team: '動機女排', opponent: '範例對手', date: '2026-12-20', sets: 3 },
  settings: structuredClone(DEFAULT_SETTINGS),
  players: [
    // 依序為發球 3、攻擊 3、接發 3、防守 3、攔網 2、舉球 2、犯規 1 欄
    player('1', '林予晴', '舉球', [14, 3, 1, 6, 2, 1, 3, 0, 1, 9, 1, 2, 1, 1, 12, 2, 1]),
    player('3', '張可昕', '自由', [0, 0, 0, 0, 0, 0, 21, 1, 2, 19, 0, 2, 0, 0, 4, 1, 0]),
    player('5', '陳思妤', '大砲', [12, 2, 2, 30, 11, 3, 14, 2, 3, 8, 1, 3, 2, 1, 0, 0, 1]),
    player('7', '黃子芸', '大砲', [10, 1, 1, 22, 7, 4, 12, 1, 4, 6, 2, 2, 1, 1, 1, 1, 2]),
    player('10', '吳佳穎', '攔中', [9, 1, 2, 14, 6, 1, 2, 1, 1, 4, 2, 3, 5, 1, 0, 0, 1]),
    player('12', '李宛柔', '輔舉', [11, 2, 0, 19, 8, 2, 9, 1, 2, 7, 1, 1, 3, 2, 3, 1, 0]),
  ],
})
