import { STAT_FIELDS } from './types'

/** 一筆畫；座標為 PDF 點（原點在左下） */
export type Stroke = [number, number][]

/** 記分表 v2 的欄位邊界：背號、14 個數據欄（單位為 A4 橫式的 PDF 點） */
export const COLS = [
  27.1, 69.8, 111.1, 152.4, 193.2, 240.2, 286.6, 333.6, 380.2, 427.2, 473.8, 520.6, 567.1, 614.2, 660.7, 707.3,
]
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
}

export interface TallyRow {
  set: number
  page: number
  row: number
  /** 該列的裁切範圍，PDF 點 */
  box: { left: number; right: number; top: number; bottom: number }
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

/** 超出儲存格的比例 */
const outside = (a: number, b: number, lo: number, hi: number) =>
  b - a < 2 ? 0 : (Math.max(0, lo - a) + Math.max(0, b - hi)) / (b - a)

/** 正字一劃算一次：每筆依中心點歸入儲存格，格內筆畫數即次數 */
export function countTally(strokes: Stroke[], table: SetTable): TallyRow[] {
  const { scale, titleY, set, page } = table
  const top = titleY - TITLE_TO_ROWS * scale
  const height = ROW_HEIGHT * scale
  const cols = COLS.map((x) => x * scale)
  const rows = new Map<number, TallyRow>()

  for (const stroke of strokes) {
    if (!stroke.length) continue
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
      counts: STAT_FIELDS.map(() => 0),
      suspect: STAT_FIELDS.map(() => false),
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
