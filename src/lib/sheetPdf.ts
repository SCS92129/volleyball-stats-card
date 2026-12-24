import type { PDFPageProxy } from 'pdfjs-dist'
import { PAGE_WIDTH, countIgnored, countTally, detectLayout, outlineToStroke } from './tally'
import type { SetTable, Stroke, TallyRow } from './tally'

type Pdfjs = typeof import('pdfjs-dist')
type Matrix = [number, number, number, number, number, number]

const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[1] * n[2],
  m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2],
  m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4],
  m[4] * n[1] + m[5] * n[3] + n[5],
]

/** 取出手寫筆畫。記分表本身只用填色矩形與文字，描邊路徑與彎曲的填色形狀都是後來寫上去的 */
async function readStrokes(page: PDFPageProxy, OPS: Pdfjs['OPS']): Promise<Stroke[]> {
  const { fnArray, argsArray } = await page.getOperatorList()
  const strokes: Stroke[] = []
  const stack: Matrix[] = []
  let ctm: Matrix = [1, 0, 0, 1, 0, 0]
  let inAnnotation = false
  const at = (x: number, y: number): [number, number] => [
    x * ctm[0] + y * ctm[2] + ctm[4],
    x * ctm[1] + y * ctm[3] + ctm[5],
  ]
  fnArray.forEach((fn, i) => {
    const args = argsArray[i]
    if (fn === OPS.beginAnnotation) inAnnotation = true
    else if (fn === OPS.endAnnotation) inAnnotation = false
    else if (fn === OPS.save) stack.push(ctm)
    else if (fn === OPS.restore) ctm = stack.pop() ?? ctm
    else if (fn === OPS.transform) ctm = multiply(args as Matrix, ctm)
    else if (fn === OPS.paintFormXObjectBegin) {
      stack.push(ctm)
      if (args[0]) ctm = multiply(args[0] as Matrix, ctm)
    } else if (fn === OPS.paintFormXObjectEnd) ctm = stack.pop() ?? ctm
    else if (fn === OPS.constructPath && [OPS.stroke, OPS.fill, OPS.eoFill].includes(args[0]) && !inAnnotation) {
      const d = args[1]?.[0] as ArrayLike<number> | null
      if (!d) return
      const parts: Stroke[] = []
      let curved = false
      let current: Stroke = []
      // 0 移動、1 直線、2 三次曲線、3 二次曲線、4 封閉
      for (let k = 0; k < d.length; ) {
        const op = d[k++]
        const size = [2, 2, 6, 4, 0][op] ?? 0
        if (op === 0) {
          if (current.length > 1) parts.push(current)
          current = []
        }
        if (op === 2 || op === 3) curved = true
        if (size) current.push(at(d[k + size - 2], d[k + size - 1]))
        k += size
      }
      if (current.length > 1) parts.push(current)
      if (args[0] === OPS.stroke) strokes.push(...parts)
      // 直角矩形是表格本身；一個彎曲的填色路徑就是一筆
      else if (parts.length && (curved || parts.some((p) => p.length > 5))) strokes.push(outlineToStroke(parts))
    }
  })
  // 部分 App 把手寫存成 PDF 註解，而不是頁面內容
  for (const a of await page.getAnnotations()) {
    for (const list of (a.inkLists ?? []) as ArrayLike<number>[]) {
      const s: Stroke = []
      for (let k = 0; k + 1 < list.length; k += 2) s.push([list[k], list[k + 1]])
      if (s.length) strokes.push(s)
    }
  }
  return strokes
}

export class SheetError extends Error {}

async function findTables(page: PDFPageProxy, pageNumber: number): Promise<SetTable[]> {
  const scale = page.getViewport({ scale: 1 }).width / PAGE_WIDTH
  const { items } = await page.getTextContent()
  // 「第一局」可能因字型分段被拆成多個文字項目，先接起來再找，並記住每個字元的位置
  let text = ''
  const heights: number[] = []
  const xs: number[] = []
  for (const item of items) {
    if (!('str' in item)) continue
    // 有些 PDF 把「一」「二」存成外觀相同的部首字元（⼀、⼆），先轉回一般字
    const str = item.str.normalize('NFKC')
    text += str
    for (let i = 0; i < str.length; i++) {
      heights.push(item.transform[5])
      xs.push((item.transform[4] + (item.width * i) / str.length) / scale)
    }
  }
  const layout = detectLayout(text, xs)
  const titles = [...text.matchAll(/第\s*([一二三四五])\s*局/g)]
  if (!titles.length) return []
  if (!layout)
    throw new SheetError('這份是定稿前的草稿版記分表，欄位順序和現在不同，無法自動讀取。請手動輸入，之後改用網站下載的空白表。')
  return titles.map((m) => ({
    set: '一二三四五'.indexOf(m[1]) + 1,
    page: pageNumber,
    titleY: heights[m.index],
    scale,
    layout,
  }))
}

export interface SheetReading {
  /** 每列附上原圖裁切，供核對 */
  rows: (TallyRow & { image: string })[]
  /** 表格內沒有計入的筆跡 */
  ignored: { dots: number; scribbles: number }
}

export async function readSheet(data: ArrayBuffer): Promise<SheetReading> {
  // 函式庫較大，用到時才下載；legacy 版支援較舊的 Safari
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs') as unknown as Promise<Pdfjs>,
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
  ])
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  const task = pdfjs.getDocument({ data })
  try {
    const doc = await task.promise
    const rows: SheetReading['rows'] = []
    const ignored = { dots: 0, scribbles: 0 }
    let foundTable = false
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n)
      const tables = await findTables(page, n)
      if (!tables.length) continue
      foundTable = true
      const strokes = await readStrokes(page, pdfjs.OPS)
      for (const t of tables) {
        const { dots, scribbles } = countIgnored(strokes, t)
        ignored.dots += dots
        ignored.scribbles += scribbles
      }
      const pageRows = tables.flatMap((t) => countTally(strokes, t))
      if (!pageRows.length) continue

      const viewport = page.getViewport({ scale: 2.5 })
      const canvas = document.createElement('canvas')
      canvas.width = viewport.width
      canvas.height = viewport.height
      await page.render({ canvas, viewport }).promise
      for (const row of pageRows) {
        const [x0, y0] = viewport.convertToViewportPoint(row.box.left, row.box.top)
        const [x1, y1] = viewport.convertToViewportPoint(row.box.right, row.box.bottom)
        const strip = document.createElement('canvas')
        strip.width = Math.round(x1 - x0)
        strip.height = Math.round(y1 - y0)
        strip.getContext('2d')!.drawImage(canvas, x0, y0, x1 - x0, y1 - y0, 0, 0, strip.width, strip.height)
        rows.push({ ...row, image: strip.toDataURL('image/png') })
      }
    }
    if (!foundTable)
      throw new SheetError('這份 PDF 找不到「第一局」等表格標題，可能是掃描檔、照片，或不是目前版本的記分表，無法自動讀取。')
    if (!rows.length)
      throw new SheetError('表格內沒有讀到手寫筆畫。如果確實有填寫，可能是書寫 App 把筆跡轉成圖片，請改用其他匯出方式。')
    return { rows: rows.sort((a, b) => a.set - b.set || a.row - b.row), ignored }
  } catch (e) {
    if (e instanceof SheetError) throw e
    console.error(e)
    throw new SheetError('無法讀取這份 PDF，檔案可能損毀或設有密碼。')
  } finally {
    void task.destroy()
  }
}
