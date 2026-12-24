import { STAT_FIELDS } from './types'
import type { StatKey } from './types'

/** 一筆畫；座標為 PDF 點（原點在左下） */
export type Stroke = [number, number][]

/** 欄位邊界（背號＋各數據欄，單位為 A4 橫式的 PDF 點）與對應的數據 */
export interface Layout {
  /** 顯示給使用者的名稱 */
  name: string
  cols: number[]
  fields: StatKey[]
}
const KEYS = STAT_FIELDS.map((f) => f.key)
/** 「攻擊次數」加入前的欄位 */
const OLD_KEYS = KEYS.filter((k) => k !== 'attackCount')
const PASSING: StatKey[] = [
  'receiveGood', 'receiveError', 'receiveOff', 'defenseGood', 'defenseError', 'defenseOff', 'setGood', 'setBad',
]
export const LAYOUTS = {
  /** 接發、防守沒有「到位」欄 */
  v2: {
    name: '舊版記分表',
    cols: [
      27.1, 69.8, 111.1, 152.4, 193.2, 240.2, 286.6, 333.6, 380.2, 427.2, 473.8, 520.6, 567.1, 614.2, 660.7, 707.3,
    ],
    fields: OLD_KEYS.filter((k) => k !== 'receiveGood' && k !== 'defenseGood'),
  },
  /** 接發、防守依序為失分、未到位、到位 */
  v3: {
    name: '舊版記分表',
    cols: [
      27.7, 65.7, 105.4, 145.1, 184.8, 224.4, 264.1, 303.8, 343.5, 398.5, 438.2, 477.9, 532.9, 572.6, 612.2, 667.2,
      722.2, 761.9,
    ],
    fields: [
      ...OLD_KEYS.slice(0, 5),
      'receiveError', 'receiveOff', 'receiveGood', 'defenseError', 'defenseOff', 'defenseGood',
      ...OLD_KEYS.slice(11),
    ],
  },
  /** 接發、防守依序為到位、失分、未到位；沒有攻擊次數 */
  v4: {
    name: '舊版記分表',
    cols: [
      27.7, 65.7, 105.4, 145.1, 184.8, 224.4, 264.1, 319.1, 358.8, 398.5, 453.5, 493.2, 532.9, 572.6, 612.2, 667.2,
      722.2, 761.9,
    ],
    fields: OLD_KEYS,
  },
  /** public/score-sheet.pdf */
  all: {
    name: '整合版',
    cols: [
      27.7, 65.7, 103.3, 141.0, 178.6, 228.6, 266.2, 303.9, 353.9, 391.5, 429.1, 479.1, 516.8, 554.4, 582.4, 610.4,
      660.4, 710.4, 748.0,
    ],
    fields: KEYS,
  },
  /** public/score-sheet-a.pdf */
  a: {
    name: 'A 進攻',
    cols: [27.7, 65.7, 160.7, 227.5, 294.2, 389.2, 484.2, 551.0, 617.8, 684.5, 751.3],
    fields: KEYS.filter((k) => !PASSING.includes(k)),
  },
  /** public/score-sheet-b.pdf */
  b: {
    name: 'B 防守與舉球',
    cols: [27.7, 65.7, 170.7, 253.1, 335.5, 440.5, 522.9, 605.3, 710.3, 815.3],
    fields: PASSING,
  },
} satisfies Record<string, Layout>

/**
 * v3、v4 每局有 3 個單獨的「到位」（接發、防守、舉球），v2 只有舉球 1 個；以「沒到位」的數量為局數基準。
 * v3 與 v4 的字樣相同、只有順序不同，而文字在 PDF 內的先後不一定等於畫面順序，因此看「未到位」印在哪一欄。
 * xs 為 text 每個字元的水平位置（A4 橫式的 PDF 點）。無法支援的草稿版回傳 null。
 */
export function detectLayout(text: string, xs: number[]): Layout | null {
  const t = text.replace(/\s/g, '')
  const fieldAt = ({ cols, fields }: Layout, x: number) => fields[cols.findIndex((c, i) => x >= c && x < cols[i + 1]) - 1]
  if (t.includes('攻擊次數')) {
    const layout = t.includes('接發') ? LAYOUTS.all : LAYOUTS.a
    // 定稿前的草稿把「攻擊次數」放在右邊，硬讀會把得分、失分對錯欄
    const placed = [...text.matchAll(/攻\s*擊\s*次\s*數/g)].some((m) => fieldAt(layout, xs[m.index]) === 'attackCount')
    return placed ? layout : null
  }
  if (t.includes('未得分')) return null // 同為草稿
  if (t.includes('接發') && !t.includes('顆數')) return LAYOUTS.b
  const count = (word: string) => t.split(word).length - 1
  const sets = count('沒到位')
  const good = count('到位') - count('未到位') - sets
  if (!sets || good < sets * 2) return LAYOUTS.v2
  const marks = [...text.matchAll(/未\s*到\s*位/g)].map((m) => xs[m.index])
  const hits = (layout: Layout) =>
    marks.filter((x) => {
      const field = fieldAt(layout, x)
      return field === 'receiveOff' || field === 'defenseOff'
    }).length
  return hits(LAYOUTS.v3) > hits(LAYOUTS.v4) ? LAYOUTS.v3 : LAYOUTS.v4
}

export const PAGE_WIDTH = 841.92
export const ROW_HEIGHT = 17.4
const ROWS = 10
/** 「第Ｘ局」標題基線到第一列上緣的距離 */
const TITLE_TO_ROWS = 29

/** 由「第Ｘ局」文字位置定位的表格，列印或匯出時整頁縮放也能對齊 */
export interface SetTable {
  set: number
  page: number
  titleY: number
  scale: number
  layout: Layout
}

export interface TallyRow {
  set: number
  page: number
  row: number
  /** 該列的裁切範圍，PDF 點 */
  box: { left: number; right: number; top: number; bottom: number }
  layout: Layout
  /** 與 layout.fields 同順序 */
  counts: number[]
  /** 可能數錯、需要特別核對的欄位 */
  suspect: boolean[]
}

const bounds = (s: Stroke) => {
  const xs = s.map((p) => p[0])
  const ys = s.map((p) => p[1])
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }
}

/** 正字的每一劃都接近直線；明顯轉彎代表連筆、寫成數字或塗改 */
export function isBent(s: Stroke): boolean {
  let length = 0
  for (let i = 1; i < s.length; i++) length += Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1])
  const { x0, x1, y0, y1 } = bounds(s)
  return length > 1.35 * Math.hypot(x1 - x0, y1 - y0)
}

const size = (s: Stroke) => {
  const { x0, x1, y0, y1 } = bounds(s)
  return Math.hypot(x1 - x0, y1 - y0)
}

/** 點到筆畫的最短距離 */
function distance([px, py]: [number, number], s: Stroke): number {
  let min = Math.hypot(px - s[0][0], py - s[0][1])
  for (let i = 1; i < s.length; i++) {
    const [ax, ay] = s[i - 1]
    const [dx, dy] = [s[i][0] - ax, s[i][1] - ay]
    const t = Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)))
    min = Math.min(min, Math.hypot(px - ax - t * dx, py - ay - t * dy))
  }
  return min
}

/**
 * 有些書寫 App（例如 Mac 的標示工具用較粗的筆時）把筆跡存成填色的外框，而不是線條。
 * 一筆可能由許多小段外框連成；取各段中心與頭尾端點連成線，只有一兩段時取最遠的兩點，再扣掉筆寬。
 */
export function outlineToStroke(parts: Stroke[]): Stroke {
  if (parts.length > 2) {
    const centers = parts.map((p): [number, number] => {
      const { x0, x1, y0, y1 } = bounds(p)
      return [(x0 + x1) / 2, (y0 + y1) / 2]
    })
    const tip = (part: Stroke, [x, y]: [number, number]) =>
      part.reduce((a, b) => (Math.hypot(b[0] - x, b[1] - y) > Math.hypot(a[0] - x, a[1] - y) ? b : a))
    return [tip(parts[0], centers[1]), ...centers, tip(parts[parts.length - 1], centers[centers.length - 2])]
  }
  const points = parts.flat()
  let [a, b, far] = [points[0], points[0], 0]
  for (const p of points)
    for (const q of points) {
      const d = Math.hypot(p[0] - q[0], p[1] - q[1])
      if (d > far) [a, b, far] = [p, q, d]
    }
  if (!far) return [a, b]
  const area = parts.reduce(
    (sum, p) => sum + Math.abs(p.reduce((n, [x, y], i) => {
      const [u, v] = p[(i + 1) % p.length]
      return n + x * v - u * y
    }, 0)) / 2,
    0,
  )
  const cut = Math.min(0.5, area / far / 2 / far) // 兩端各扣半個筆寬
  const at = (t: number): [number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
  return [at(cut), at(1 - cut)]
}

/** 筆尖點到但沒有劃出去的小點 */
const isDot = (s: Stroke, scale: number) => size(s) < scale
/** 高度超過一列半以上，或橫跨約三列高的寬度，不可能是正字的一劃 */
const isScribble = (s: Stroke, scale: number) => {
  const { x0, x1, y0, y1 } = bounds(s)
  return y1 - y0 > 1.6 * ROW_HEIGHT * scale || x1 - x0 > 3.5 * ROW_HEIGHT * scale
}

/** 表格內沒有計入的筆跡數，提醒使用者核對；緊貼筆畫的小點是下筆的痕跡，不必提醒 */
export function countIgnored(strokes: Stroke[], { layout, titleY, scale }: SetTable) {
  const top = titleY - TITLE_TO_ROWS * scale
  const { cols } = layout
  const inside = strokes.filter((s) => {
    if (!s.length) return false
    const { x0, x1, y0, y1 } = bounds(s)
    const [x, y] = [(x0 + x1) / 2 / scale, (y0 + y1) / 2]
    return x >= cols[1] && x < cols[cols.length - 1] && y <= top && y > top - ROWS * ROW_HEIGHT * scale
  })
  const real = inside.filter((s) => !isDot(s, scale))
  return {
    dots: inside.filter((s) => isDot(s, scale) && !real.some((r) => distance(s[0], r) < 1.5 * scale)).length,
    scribbles: real.filter((s) => isScribble(s, scale)).length,
  }
}

/** 超出儲存格的比例 */
const outside = (a: number, b: number, lo: number, hi: number) =>
  b - a < 2 ? 0 : (Math.max(0, lo - a) + Math.max(0, b - hi)) / (b - a)

/** 正字一劃算一次：每筆依中心點歸入儲存格，格內筆畫數即次數 */
export function countTally(strokes: Stroke[], table: SetTable): TallyRow[] {
  const { scale, titleY, set, page, layout } = table
  const top = titleY - TITLE_TO_ROWS * scale
  const height = ROW_HEIGHT * scale
  const cols = layout.cols.map((x) => x * scale)
  const rows = new Map<number, TallyRow>()

  for (const stroke of strokes) {
    if (!stroke.length || isDot(stroke, scale) || isScribble(stroke, scale)) continue
    const { x0, x1, y0, y1 } = bounds(stroke)
    const cx = (x0 + x1) / 2
    const row = Math.floor((top - (y0 + y1) / 2) / height)
    const col = cols.findIndex((x, i) => cx >= x && cx < cols[i + 1])
    if (row < 0 || row >= ROWS || col < 0) continue

    const box = { left: cols[0], right: cols[cols.length - 1], top: top - row * height, bottom: top - (row + 1) * height }
    const entry = rows.get(row) ?? {
      set,
      page,
      row,
      box,
      layout,
      counts: layout.fields.map(() => 0),
      suspect: layout.fields.map(() => false),
    }
    rows.set(row, entry)
    if (col === 0) continue // 背號由使用者對照原圖選擇

    entry.counts[col - 1]++
    if (
      isBent(stroke) ||
      Math.hypot(x1 - x0, y1 - y0) < 2.5 * scale ||
      outside(x0, x1, cols[col], cols[col + 1]) > 0.25 ||
      outside(y0, y1, box.bottom, box.top) > 0.25
    ) {
      entry.suspect[col - 1] = true
    }
  }
  return [...rows.values()].sort((a, b) => a.row - b.row)
}
