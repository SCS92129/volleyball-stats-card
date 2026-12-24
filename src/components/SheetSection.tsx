import { useEffect, useRef, useState } from 'react'
import { STAT_FIELDS, emptyStats } from '../lib/types'
import type { Player, StatKey, Stats } from '../lib/types'
import { SheetError, readSheet } from '../lib/sheetPdf'
import type { SheetReading } from '../lib/sheetPdf'
import type { Layout } from '../lib/tally'
import { markChanged } from '../lib/backup'
import { SHEET_TYPES, addSheets, loadSheets, openSheet, removeSheet } from '../lib/sheetStore'
import type { SheetFile } from '../lib/sheetStore'

export interface SheetResult {
  /** 既有球員以 id 對應；新球員的 id 不在名單內。stats 只含讀到的那幾種表的欄位 */
  totals: { id: string; number: string; name: string; stats: Partial<Stats>; playedSets?: number }[]
  sets: number
}

interface Props {
  gameId: string
  players: Player[]
  onApply: (r: SheetResult) => void
}

type Row = SheetReading['rows'][number] & { who: string; sheet: number; fileName: string }
type Person = Pick<Player, 'id' | 'number' | 'name'>

const SKIP = 'skip'
const BLANKS = [
  { path: 'score-sheet.pdf', label: '整合版', hint: '一位記錄員' },
  { path: 'score-sheet-a.pdf', label: 'A 進攻', hint: '兩位記錄員' },
  { path: 'score-sheet-b.pdf', label: 'B 防守與舉球', hint: '兩位記錄員' },
]
const SET_NAMES = ['一', '二', '三', '四', '五']
// 與原圖欄寬成比例，輸入格才會正對著手寫內容
const grid = ({ cols }: Layout) => ({
  gridTemplateColumns: cols.slice(1).map((x, i) => `${(x - cols[i]).toFixed(1)}fr`).join(' '),
})
const FIELD = Object.fromEntries(STAT_FIELDS.map((f) => [f.key, f])) as Record<StatKey, (typeof STAT_FIELDS)[number]>

const attackMissed = ({ layout: { fields }, counts }: Row) => {
  const n = (k: StatKey) => counts[fields.indexOf(k)]
  return fields.includes('attackCount') && n('attackCount') < n('attackPoint') + n('attackError')
}

export default function SheetSection({ gameId, players, onApply }: Props) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [files, setFiles] = useState<SheetFile[]>([])
  const [rows, setRows] = useState<Row[]>()
  const [ignored, setIgnored] = useState({ dots: 0, scribbles: 0 })
  const [added, setAdded] = useState<Person[]>([])
  const [draft, setDraft] = useState({ number: '', name: '' })
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ text: string; error?: boolean }>()
  const pdfs = files.filter((f) => f.type === 'application/pdf')

  useEffect(() => {
    let live = true
    loadSheets(gameId).then(
      (f) => live && setFiles(f),
      () => live && setMessage({ text: '這個瀏覽器無法保存檔案（可能是無痕模式），仍可讀取 PDF 填入數據。', error: true }),
    )
    return () => {
      live = false
    }
  }, [gameId])

  /** 依序讀取；note 為保存檔案時的提醒，和讀取結果一起顯示 */
  const read = async (list: SheetFile[], note = '') => {
    setBusy(true)
    setRows(undefined)
    const found: Row[] = []
    const skipped = { dots: 0, scribbles: 0 }
    const problems: string[] = note ? [note] : []
    for (const [sheet, f] of list.entries()) {
      try {
        // pdf.js 會取走傳入的緩衝區，給它一份複本
        const reading = await readSheet(f.data.slice(0))
        // 同一局的同一種數據只能來自一份檔案，否則會加兩次
        const clash = reading.rows
          .map((r) => found.find((x) => x.set === r.set && x.layout.fields.some((k) => r.layout.fields.includes(k))))
          .find(Boolean)
        if (clash) problems.push(`「${f.name}」和「${clash.fileName}」有同一局的相同數據，為避免重複計算，這次沒有讀入。`)
        else {
          found.push(...reading.rows.map((r) => ({ ...r, who: '', sheet, fileName: f.name })))
          skipped.dots += reading.ignored.dots
          skipped.scribbles += reading.ignored.scribbles
        }
      } catch (e) {
        const reason = e instanceof SheetError ? e.message : '讀取失敗，請再試一次。'
        problems.push(list.length > 1 ? `「${f.name}」：${reason}` : reason)
      }
    }
    setAdded([])
    setIgnored(skipped)
    setRows(found.length ? found : undefined)
    setMessage(problems.length ? { text: problems.join('\n'), error: true } : undefined)
    setBusy(false)
  }

  const choose = async (picked: File[]) => {
    const usable = picked.filter((f) => SHEET_TYPES.includes(f.type))
    if (!usable.length) {
      setMessage({ text: '請選擇 PDF、PNG 或 JPG 檔案。', error: true })
      return
    }
    const next = await Promise.all(
      usable.map(async (f) => ({ name: f.name, type: f.type, data: await f.arrayBuffer() })),
    )
    let note = ''
    try {
      const saved = await addSheets(gameId, next)
      if (saved.length > files.length) markChanged(gameId)
      setFiles(saved)
    } catch {
      note = '檔案無法保存在這個瀏覽器（可能是無痕模式或空間不足），請自行保留原檔。'
    }
    const list = next.filter((f) => f.type === 'application/pdf')
    if (list.length) return read(list, note)
    setMessage(
      note
        ? { text: note, error: true }
        : { text: '圖片已保存。自動讀取只支援平板書寫的 PDF，這份請手動輸入數據。' },
    )
  }

  const patch = (i: number, f: (r: Row) => Row) => setRows((rs) => rs?.map((r, j) => (j === i ? f(r) : r)))
  const assign = (i: number, who: string) =>
    setRows((rs) => {
      const target = rs?.[i]
      return rs?.map((r, j) =>
        // 各局、A 與 B 表通常依同樣順序填寫：後面同一列還沒選時先沿用，再由使用者核對
        j === i || (target && j > i && r.row === target.row && !r.who) ? { ...r, who } : r,
      )
    })

  const several = new Set(rows?.map((r) => r.sheet)).size > 1
  const tag = (r: Row) => (several ? `${r.layout.name} ` : '')
  const people: Person[] = [...players, ...added]
  const label = (p: Person) => `#${p.number || '－'} ${p.name || '未命名'}`
  const pendingRows = rows?.filter((r) => !r.who).length ?? 0
  const suspects = rows?.reduce((n, r) => n + r.suspect.filter(Boolean).length, 0) ?? 0
  const repeated = rows
    ? [
        ...new Set(
          rows
            .filter((r, i) => r.who && r.who !== SKIP && rows.some((x, j) => j < i && x.sheet === r.sheet && x.set === r.set && x.who === r.who))
            .map((r) => `${tag(r)}第${SET_NAMES[r.set - 1]}局 ${label(people.find((p) => p.id === r.who)!)}`),
        ),
      ]
    : []

  const apply = () => {
    if (!rows) return
    const totals = people.flatMap((p) => {
      const mine = rows.filter((r) => r.who === p.id)
      if (!mine.length) return []
      // 舊版與整合版代表整場的完整紀錄；A、B 表只取代自己的欄位
      const whole = mine.some((r) => r.layout.fields.includes('serveCount') && r.layout.fields.includes('receiveError'))
      const stats: Partial<Stats> = whole ? emptyStats() : {}
      for (const r of mine) r.layout.fields.forEach((k, i) => (stats[k] = (stats[k] ?? 0) + r.counts[i]))
      // 那一局有任何紀錄就算上場
      const playedSets = new Set(mine.filter((r) => r.counts.some((n) => n > 0)).map((r) => r.set)).size
      return [{ id: p.id, number: p.number, name: p.name, stats, playedSets: playedSets || undefined }]
    })
    if (!totals.length) {
      setMessage({ text: '所有列都設為不匯入，沒有資料可以填入。', error: true })
      return
    }
    const overwrite = players.filter((p) =>
      totals.some((t) => t.id === p.id && Object.keys(t.stats).some((k) => p.stats[k as StatKey] > 0)),
    )
    if (
      overwrite.length &&
      !window.confirm(`${overwrite.map(label).join('、')} 在這場已有同類數據，會被記分表的合計取代，確定嗎？`)
    )
      return
    const sets = new Set(rows.filter((r) => r.who !== SKIP).map((r) => r.set)).size
    // 只有 A 或 B 其中一張時，另一半還沒有數據
    const have = (k: StatKey) => rows.some((r) => r.layout.fields.includes(k)) || players.some((p) => p.stats[k] > 0)
    const attack = have('serveCount') || have('attackCount')
    const passing = have('receiveGood') || have('receiveError') || have('defenseGood') || have('setGood')
    const missing = attack && passing ? '' : `\n還沒有${attack ? '接發、防守、舉球（B 表）' : '發球、攻擊、攔網（A 表）'}的數據，補上後分數才完整。`
    onApply({ totals, sets })
    setRows(undefined)
    setMessage({ text: `已填入 ${sets} 局、${totals.length} 位球員的合計次數。上場局數依「那一局有沒有紀錄」判斷，請在下方表格核對。${missing}` })
  }

  return (
    <section className="panel">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
        <div className="min-w-0">
          <h2 className="text-lg font-bold">手寫記分表</h2>
          <p className="text-sm text-slate-600">
            匯入用平板填寫的記分表 PDF，會自動分辨是哪一種表、數「正」字的筆畫。可以一次選 A、B 兩份，原檔都會保存在這場比賽。
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {pdfs.length > 1 && (
            <button className="btn" disabled={busy} onClick={() => void read(pdfs)}>
              全部重新讀取
            </button>
          )}
          <button className="btn btn-primary" disabled={busy} onClick={() => fileRef.current?.click()}>
            {busy ? '讀取中…' : '匯入記分表'}
          </button>
          <input
            ref={fileRef}
            type="file"
            multiple
            accept={SHEET_TYPES.join(',')}
            className="hidden"
            aria-label="選擇手寫記分表"
            onChange={(e) => {
              const picked = [...(e.target.files ?? [])]
              e.target.value = ''
              if (picked.length) void choose(picked)
            }}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 px-4 pb-4 text-sm sm:px-5">
        <span className="text-slate-600">下載空白記分表</span>
        {BLANKS.map((b) => (
          <a
            key={b.path}
            className="rounded-full border border-slate-300 bg-white px-3 py-1.5 text-slate-700 hover:border-slate-400"
            href={`${import.meta.env.BASE_URL}${b.path}`}
            download={`動機女排記分表-${b.label.replace(' ', '')}.pdf`}
          >
            {b.label}
            <span className="ml-1 text-xs text-slate-500">{b.hint}</span>
          </a>
        ))}
      </div>

      {files.length > 0 && (
        <ul className="mx-4 mb-4 rounded-lg border border-slate-200 sm:mx-5" aria-label="已保存的記分表">
          {files.map((f, i) => (
            <li key={i} className="flex flex-wrap items-center gap-2 border-slate-200 px-3 py-2 not-first:border-t">
              <span className="min-w-0 flex-1 basis-48 text-sm break-all">{f.name}</span>
              <button className="btn" aria-label={`開啟 ${f.name}`} onClick={() => openSheet(f)}>
                開啟原檔
              </button>
              {f.type === 'application/pdf' && (
                <button className="btn" aria-label={`重新讀取 ${f.name}`} disabled={busy} onClick={() => void read([f])}>
                  重新讀取
                </button>
              )}
              <button
                className="btn btn-danger"
                aria-label={`移除 ${f.name}`}
                onClick={async () => {
                  if (!window.confirm(`確定移除「${f.name}」？已填入的數據不受影響。`)) return
                  try {
                    setFiles(await removeSheet(gameId, f))
                    setRows(undefined)
                    setMessage(undefined)
                  } catch {
                    setMessage({ text: '移除失敗，請再試一次。', error: true })
                  }
                }}
              >
                移除
              </button>
            </li>
          ))}
        </ul>
      )}

      {!files.length && !rows && (
        <div
          className="mx-4 mb-4 rounded-lg border-2 border-dashed border-slate-300 p-6 text-center text-sm text-slate-600 sm:mx-5 sm:mb-5"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            const picked = [...e.dataTransfer.files]
            if (picked.length && !busy) void choose(picked)
          }}
        >
          也可以把檔案拖曳到這裡
        </div>
      )}
      <p
        role="status"
        className={`px-4 pb-4 text-sm whitespace-pre-line empty:hidden sm:px-5 ${message?.error ? 'text-red-700' : 'text-blue-700'}`}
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
          {ignored.dots + ignored.scribbles > 0 && (
            <p className="mt-1 text-sm font-medium text-amber-800">
              沒有計入：
              {[
                ignored.scribbles && `${ignored.scribbles} 筆過大的筆畫（可能是塗改或塗鴉）`,
                ignored.dots && `${ignored.dots} 個小點（可能是誤觸）`,
              ]
                .filter(Boolean)
                .join('、')}
              。如果塗改處底下還有正字，請對照原圖修正。
            </p>
          )}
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
            <div key={`${r.sheet}-${r.set}-${r.row}`}>
              {(i === 0 || rows[i - 1].set !== r.set || rows[i - 1].sheet !== r.sheet) && (
                <h4 className="mt-5 mb-1 font-bold">
                  第{SET_NAMES[r.set - 1]}局<span className="ml-2 text-sm font-normal text-slate-600">{r.layout.name}</span>
                </h4>
              )}
              <div className="mt-2 rounded-lg border border-slate-200 p-3">
                <label className="mb-2 flex items-center gap-2 text-sm">
                  <span className="shrink-0 text-slate-600">第 {r.row + 1} 列</span>
                  <select
                    className={`field w-auto min-w-44 ${r.who ? '' : 'border-amber-500'}`}
                    aria-label={`${tag(r)}第${SET_NAMES[r.set - 1]}局第 ${r.row + 1} 列的球員`}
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
                    <img src={r.image} alt={`${tag(r)}第${SET_NAMES[r.set - 1]}局第 ${r.row + 1} 列原圖`} className="block w-full" />
                    <div className="mt-1 grid" style={grid(r.layout)}>
                      <span />
                      {r.layout.fields.map((k) => FIELD[k]).map((f, c) => (
                        <span key={f.key} className="px-0.5">
                          <input
                            aria-label={`${tag(r)}第${SET_NAMES[r.set - 1]}局第 ${r.row + 1} 列 ${f.label}`}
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
                    {attackMissed(r) && (
                      <p className="mt-1 text-sm text-amber-800">攻擊次數比「得分＋失分」少，請核對是否漏記。</p>
                    )}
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
