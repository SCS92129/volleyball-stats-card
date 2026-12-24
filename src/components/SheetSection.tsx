import { useEffect, useRef, useState } from 'react'
import { STAT_FIELDS, emptyStats } from '../lib/types'
import type { Player, StatKey, Stats } from '../lib/types'
import { hasRecord } from '../lib/scoring'
import { SheetError, readSheet } from '../lib/sheetPdf'
import type { SheetReading } from '../lib/sheetPdf'
import type { Layout } from '../lib/tally'
import { SHEET_TYPES, deleteSheet, loadSheet, openSheet, saveSheet } from '../lib/sheetStore'
import type { SheetFile } from '../lib/sheetStore'

export interface SheetResult {
  /** 既有球員以 id 對應；新球員的 id 不在名單內 */
  totals: { id: string; number: string; name: string; stats: Stats; playedSets?: number }[]
  sets: number
}

interface Props {
  gameId: string
  players: Player[]
  onApply: (r: SheetResult) => void
}

type Row = SheetReading['rows'][number] & { who: string }
type Person = Pick<Player, 'id' | 'number' | 'name'>

const SKIP = 'skip'
const SET_NAMES = ['一', '二', '三', '四', '五']
// 與原圖欄寬成比例，輸入格才會正對著手寫內容
const grid = ({ cols }: Layout) => ({
  gridTemplateColumns: cols.slice(1).map((x, i) => `${(x - cols[i]).toFixed(1)}fr`).join(' '),
})
const FIELD = Object.fromEntries(STAT_FIELDS.map((f) => [f.key, f])) as Record<StatKey, (typeof STAT_FIELDS)[number]>

export default function SheetSection({ gameId, players, onApply }: Props) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<SheetFile>()
  const [rows, setRows] = useState<Row[]>()
  const [added, setAdded] = useState<Person[]>([])
  const [draft, setDraft] = useState({ number: '', name: '' })
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ text: string; error?: boolean }>()

  useEffect(() => {
    let live = true
    loadSheet(gameId).then(
      (f) => live && setFile(f),
      () => live && setMessage({ text: '這個瀏覽器無法保存檔案（可能是無痕模式），仍可讀取 PDF 填入數據。', error: true }),
    )
    return () => {
      live = false
    }
  }, [gameId])

  const read = async (f: SheetFile) => {
    setBusy(true)
    setRows(undefined)
    try {
      // pdf.js 會取走傳入的緩衝區，給它一份複本
      const reading = await readSheet(f.data.slice(0))
      setAdded([])
      setRows(reading.rows.map((r) => ({ ...r, who: '' })))
      setMessage(undefined)
    } catch (e) {
      setMessage({ text: e instanceof SheetError ? e.message : '讀取失敗，請再試一次。', error: true })
    } finally {
      setBusy(false)
    }
  }

  const choose = async (picked: File) => {
    if (!SHEET_TYPES.includes(picked.type)) {
      setMessage({ text: '請選擇 PDF、PNG 或 JPG 檔案。', error: true })
      return
    }
    if (file && !window.confirm(`這場比賽已保存「${file.name}」，要用新檔案取代嗎？`)) return
    const next = { name: picked.name, type: picked.type, data: await picked.arrayBuffer() }
    let saved = true
    try {
      await saveSheet(gameId, next)
      setFile(next)
    } catch {
      saved = false
    }
    if (next.type === 'application/pdf') await read(next)
    else {
      setRows(undefined)
      setMessage({ text: '圖片已保存。自動讀取只支援平板書寫的 PDF，這份請手動輸入數據。' })
    }
    if (!saved) setMessage({ text: '檔案無法保存在這個瀏覽器（可能是無痕模式或空間不足），請自行保留原檔。', error: true })
  }

  const patch = (i: number, f: (r: Row) => Row) => setRows((rs) => rs?.map((r, j) => (j === i ? f(r) : r)))
  const assign = (i: number, who: string) =>
    setRows((rs) => {
      const target = rs?.[i]
      return rs?.map((r, j) =>
        // 各局通常依同樣順序填寫：後面幾局同一列還沒選時先沿用，再由使用者核對
        j === i || (target && r.set > target.set && r.row === target.row && !r.who) ? { ...r, who } : r,
      )
    })

  const people: Person[] = [...players, ...added]
  const label = (p: Person) => `#${p.number || '－'} ${p.name || '未命名'}`
  const pendingRows = rows?.filter((r) => !r.who).length ?? 0
  const suspects = rows?.reduce((n, r) => n + r.suspect.filter(Boolean).length, 0) ?? 0
  const repeated = rows
    ? [
        ...new Set(
          rows
            .filter((r, i) => r.who && r.who !== SKIP && rows.some((x, j) => j < i && x.set === r.set && x.who === r.who))
            .map((r) => `第${SET_NAMES[r.set - 1]}局 ${label(people.find((p) => p.id === r.who)!)}`),
        ),
      ]
    : []

  const apply = () => {
    if (!rows) return
    const totals = people.flatMap((p) => {
      const mine = rows.filter((r) => r.who === p.id)
      if (!mine.length) return []
      const stats = emptyStats()
      for (const r of mine) r.layout.fields.forEach((k, i) => (stats[k] += r.counts[i]))
      // 那一局有任何紀錄就算上場
      const playedSets = new Set(mine.filter((r) => r.counts.some((n) => n > 0)).map((r) => r.set)).size
      return [{ id: p.id, number: p.number, name: p.name, stats, playedSets: playedSets || undefined }]
    })
    if (!totals.length) {
      setMessage({ text: '所有列都設為不匯入，沒有資料可以填入。', error: true })
      return
    }
    const overwrite = players.filter((p) => hasRecord(p) && totals.some((t) => t.id === p.id))
    if (
      overwrite.length &&
      !window.confirm(`${overwrite.map(label).join('、')} 在這場已有數據，會被記分表的合計取代，確定嗎？`)
    )
      return
    const sets = new Set(rows.filter((r) => r.who !== SKIP).map((r) => r.set)).size
    onApply({ totals, sets })
    setRows(undefined)
    setMessage({ text: `已填入 ${sets} 局、${totals.length} 位球員的合計次數。上場局數依「那一局有沒有紀錄」判斷，請在下方表格核對。` })
  }

  return (
    <section className="panel">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
        <div className="min-w-0">
          <h2 className="text-lg font-bold">手寫記分表</h2>
          <p className="text-sm text-slate-600">
            {file
              ? `已保存：${file.name}`
              : '丟入用平板填寫的記分表 PDF，會自動數「正」字的筆畫，原檔也會保存在這場比賽。'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a className="btn" href={`${import.meta.env.BASE_URL}score-sheet.pdf`} download="動機女排比賽數據記分表.pdf">
            下載空白記分表
          </a>
          {file && (
            <>
              <button
                className="btn btn-danger"
                onClick={async () => {
                  if (!window.confirm(`確定移除「${file.name}」？已填入的數據不受影響。`)) return
                  try {
                    await deleteSheet(gameId)
                    setFile(undefined)
                    setRows(undefined)
                    setMessage(undefined)
                  } catch {
                    setMessage({ text: '移除失敗，請再試一次。', error: true })
                  }
                }}
              >
                移除
              </button>
              <button className="btn" onClick={() => openSheet(file)}>
                開啟原檔
              </button>
              {file.type === 'application/pdf' && (
                <button className="btn" disabled={busy} onClick={() => void read(file)}>
                  重新讀取
                </button>
              )}
            </>
          )}
          <button className="btn btn-primary" disabled={busy} onClick={() => fileRef.current?.click()}>
            {busy ? '讀取中…' : file ? '更換檔案' : '選擇記分表'}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept={SHEET_TYPES.join(',')}
            className="hidden"
            aria-label="選擇手寫記分表"
            onChange={(e) => {
              const picked = e.target.files?.[0]
              e.target.value = ''
              if (picked) void choose(picked)
            }}
          />
        </div>
      </div>

      {!file && !rows && (
        <div
          className="mx-4 mb-4 rounded-lg border-2 border-dashed border-slate-300 p-6 text-center text-sm text-slate-600 sm:mx-5 sm:mb-5"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            const picked = e.dataTransfer.files[0]
            if (picked && !busy) void choose(picked)
          }}
        >
          也可以把檔案拖曳到這裡
        </div>
      )}
      <p
        role="status"
        className={`px-4 pb-4 text-sm empty:hidden sm:px-5 ${message?.error ? 'text-red-700' : 'text-blue-700'}`}
      >
        {message?.text}
      </p>

      {rows && (
        <div className="border-t border-slate-200 p-4 sm:p-5">
          <h3 className="font-bold">核對讀取結果</h3>
          <p className="mt-1 text-sm text-slate-600">
            每列上方是原圖，下方是讀到的次數。請對照背號選擇球員，並修正讀錯的格子。
            {suspects > 0 && (
              <span className="font-medium text-amber-800"> 黃色的 {suspects} 格可能有連筆或寫出格線，請特別留意。</span>
            )}
          </p>
          <form
            className="mt-3 flex flex-wrap items-center gap-2 text-sm"
            onSubmit={(e) => {
              e.preventDefault()
              const number = draft.number.normalize('NFKC').replace(/\D/g, '').slice(0, 3)
              if (!number || people.some((p) => p.number === number)) return
              setAdded((a) => [...a, { id: `sheet-${number}`, number, name: draft.name.trim() }])
              setDraft({ number: '', name: '' })
            }}
          >
            <span className="text-slate-600">名單沒有的球員：</span>
            <input
              aria-label="新球員背號"
              placeholder="背號"
              inputMode="numeric"
              className="field w-20"
              value={draft.number}
              onChange={(e) => setDraft({ ...draft, number: e.target.value })}
            />
            <input
              aria-label="新球員姓名"
              placeholder="姓名"
              className="field w-32"
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
            <button className="btn">加入選單</button>
          </form>

          {rows.map((r, i) => (
            <div key={`${r.set}-${r.row}`}>
              {(i === 0 || rows[i - 1].set !== r.set) && (
                <h4 className="mt-5 mb-1 font-bold">第{SET_NAMES[r.set - 1]}局</h4>
              )}
              <div className="mt-2 rounded-lg border border-slate-200 p-3">
                <label className="mb-2 flex items-center gap-2 text-sm">
                  <span className="shrink-0 text-slate-600">第 {r.row + 1} 列</span>
                  <select
                    className={`field w-auto min-w-44 ${r.who ? '' : 'border-amber-500'}`}
                    aria-label={`第${SET_NAMES[r.set - 1]}局第 ${r.row + 1} 列的球員`}
                    value={r.who}
                    onChange={(e) => assign(i, e.target.value)}
                  >
                    <option value="" disabled>
                      請選擇球員
                    </option>
                    {people.map((p) => (
                      <option key={p.id} value={p.id}>
                        {label(p)}
                      </option>
                    ))}
                    <option value={SKIP}>不匯入這一列</option>
                  </select>
                </label>
                <div className="overflow-x-auto">
                  <div className={`min-w-[760px] ${r.who === SKIP ? 'opacity-40' : ''}`}>
                    <div className="grid text-center text-[11px] text-slate-600" style={grid(r.layout)}>
                      <span>背號</span>
                      {r.layout.fields.map((k) => FIELD[k]).map((f) => (
                        <span key={f.key} className="leading-tight">
                          {f.label.replace(f.short, '')}
                          <br />
                          {f.short}
                        </span>
                      ))}
                    </div>
                    <img src={r.image} alt={`第${SET_NAMES[r.set - 1]}局第 ${r.row + 1} 列原圖`} className="block w-full" />
                    <div className="mt-1 grid" style={grid(r.layout)}>
                      <span />
                      {r.layout.fields.map((k) => FIELD[k]).map((f, c) => (
                        <span key={f.key} className="px-0.5">
                          <input
                            aria-label={`第${SET_NAMES[r.set - 1]}局第 ${r.row + 1} 列 ${f.label}`}
                            inputMode="numeric"
                            className={`field px-0 text-center tabular-nums ${
                              r.suspect[c] ? 'border-amber-500 bg-amber-100 font-bold' : r.counts[c] ? 'font-bold' : 'text-slate-500'
                            }`}
                            value={r.counts[c]}
                            onFocus={(e) => e.target.select()}
                            onChange={(e) => {
                              const n = Number(e.target.value.normalize('NFKC').replace(/\D/g, '').slice(0, 3))
                              patch(i, (x) => ({
                                ...x,
                                counts: x.counts.map((v, j) => (j === c ? n : v)),
                                suspect: x.suspect.map((v, j) => (j === c ? false : v)),
                              }))
                            }}
                          />
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ))}

          {repeated.length > 0 && (
            <p className="mt-3 text-sm text-amber-800">
              同一局有兩列選了同一位球員，次數會相加：{repeated.join('、')}
            </p>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button className="btn btn-primary" disabled={pendingRows > 0} onClick={apply}>
              填入這場比賽
            </button>
            <button className="btn" onClick={() => setRows(undefined)}>
              取消
            </button>
            {pendingRows > 0 && <span className="text-sm text-slate-600">還有 {pendingRows} 列沒有選擇球員</span>}
          </div>
        </div>
      )}
    </section>
  )
}
