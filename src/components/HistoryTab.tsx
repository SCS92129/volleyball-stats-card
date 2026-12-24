import { useEffect, useRef, useState } from 'react'
import type { Store } from '../lib/types'
import { rateTeam } from '../lib/scoring'
import { mergeBackup, parseBackup, removeGame } from '../lib/storage'
import { groupBySemester } from '../lib/semester'
import { lastBackup, markRestored, sameExtras } from '../lib/backup'
import { PARTIAL_BACKUP, downloadBackup } from '../lib/backupFile'
import RosterSection from './RosterSection'
import { addSheets, deleteSheets, loadSheets, openSheet, parseSheets, sheetNames } from '../lib/sheetStore'

interface Props {
  store: Store
  setStore: (f: (s: Store) => Store) => void
  onNewGame: () => void
}

export default function HistoryTab({ store, setStore, onNewGame }: Props) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [message, setMessage] = useState('')
  const [withSheet, setWithSheet] = useState<Record<string, string[]>>({})
  const refreshSheets = () => sheetNames().then(setWithSheet, () => setWithSheet({}))
  useEffect(() => void refreshSheets(), [])

  const backup = async () => {
    setMessage((await downloadBackup(store)) ? '' : PARTIAL_BACKUP)
  }
  const showSheet = async (id: string, index: number) => {
    try {
      const file = (await loadSheets(id))[index]
      if (file) openSheet(file)
    } catch {
      setMessage('無法開啟這場的手寫記分表。')
    }
  }
  // 日期新到舊；同一天則較晚建立的在前
  const games = store.games
    .map((game, index) => ({ game, index, team: rateTeam(game.players, store.settings, game.match.sets) }))
    .sort((a, b) => b.game.match.date.localeCompare(a.game.match.date) || b.index - a.index)

  const saved = lastBackup()
  const open = (id: string, tab: string) => {
    setStore((s) => ({ ...s, currentId: id }))
    location.hash = tab
  }

  const restore = async (file: File) => {
    const text = await file.text()
    const backup = parseBackup(text)
    if (!backup) {
      setMessage('無法還原：這不是本系統的完整備份檔（.json）。')
      return
    }
    const existing = backup.games.filter((b) => store.games.some((g) => g.id === b.id)).length
    if (existing && !window.confirm(`備份中有 ${existing} 場比賽已存在，會以備份內容取代，確定嗎？`)) return
    setStore((s) => mergeBackup(s, backup))
    let failed = 0
    const sheets = parseSheets(text).filter(([id]) => backup.games.some((g) => g.id === id))
    const total = sheets.reduce((n, [, files]) => n + files.length, 0)
    // 這台裝置已有的原檔保留，只補上缺少的
    const inBackup = new Map(sheets)
    const same: typeof backup.games = []
    for (const g of backup.games) {
      const files = inBackup.get(g.id) ?? []
      try {
        const kept = files.length ? await addSheets(g.id, files) : await loadSheets(g.id)
        // 這台裝置另有備份檔沒有的原檔時，仍算尚未備份
        if (kept.length === files.length) same.push(g)
      } catch {
        failed += files.length
      }
    }
    const merged = mergeBackup(store, backup)
    markRestored(same, sameExtras(merged, backup) ? merged : undefined)
    await refreshSheets()
    setMessage(
      `已還原 ${backup.games.length} 場比賽（新增 ${backup.games.length - existing}、更新 ${existing}）` +
        (sheets.length ? `，手寫記分表 ${total - failed} 份。` : '。') +
        (failed ? `有 ${failed} 份記分表無法保存，可能是瀏覽器空間不足。` : ''),
    )
  }

  return (
    <div className="space-y-5">
      <section className="panel">
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
          <div>
            <h2 className="text-lg font-bold">比賽紀錄（{games.length} 場）</h2>
            <p className="text-sm text-slate-600">每場比賽的數據與評語都會自動保存，開啟後可繼續修改或下載分析卡。</p>
          </div>
          <button className="btn btn-primary" onClick={onNewGame}>
            開始新比賽
          </button>
        </div>
        {groupBySemester(games, ({ game }) => game.match.date).map(({ semester, items }) => (
          <details key={semester.key} open className="group border-t border-slate-200">
            <summary className="flex cursor-pointer flex-wrap items-baseline gap-x-3 bg-slate-100 px-4 py-2.5 sm:px-5">
              <h3 className="font-bold">{semester.label}</h3>
              <span className="text-sm text-slate-600">
                {semester.period && `${semester.period} ｜ `}
                {items.length} 場
              </span>
              <span className="ml-auto text-sm text-slate-600">
                <span className="group-open:hidden">展開</span>
                <span className="hidden group-open:inline">收合</span>
              </span>
            </summary>
            <ul>
              {items.map(({ game, team }) => {
                const { match, players } = game
                const current = game.id === store.currentId
                const title = `${match.date || '未填日期'} VS. ${match.opponent || '未填對手'}`
                return (
                  <li
                    key={game.id}
                    className={`flex flex-wrap items-center gap-3 border-t border-slate-200 px-4 py-3 sm:px-5 ${current ? 'bg-blue-50' : ''}`}
                  >
                    <div className="min-w-0 flex-1 basis-56">
                      <p className="font-bold break-words">
                        {title}
                        {current && (
                          <span className="ml-2 rounded-md bg-blue-600 px-2 py-0.5 text-xs font-medium whitespace-nowrap text-white">
                            目前開啟
                          </span>
                        )}
                      </p>
                      <p className="text-sm text-slate-600">
                        {match.sets} 局 ｜ {players.length} 位球員
                        {team.rated.length > 0 && ` ｜ 全隊平均 ${team.overall}`}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {(withSheet[game.id] ?? []).map((name, i, all) => (
                        <button
                          key={i}
                          className="btn"
                          title={name}
                          aria-label={`開啟 ${title} 的手寫記分表 ${name}`}
                          onClick={() => void showSheet(game.id, i)}
                        >
                          記分表{all.length > 1 && ` ${i + 1}`}
                        </button>
                      ))}
                      <button className="btn" aria-label={`開啟 ${title} 的數據`} onClick={() => open(game.id, 'input')}>
                        開啟
                      </button>
                      <button className="btn" aria-label={`查看 ${title} 的分析卡`} onClick={() => open(game.id, 'card')}>
                        分析卡
                      </button>
                      <button
                        className="btn btn-danger"
                        aria-label={`刪除 ${title}`}
                        onClick={() => {
                          if (window.confirm(`確定刪除「${title}」的全部數據、評語與手寫記分表？刪除後無法復原。`)) {
                            setStore((s) => removeGame(s, game.id))
                            void deleteSheets(game.id).then(refreshSheets, () => {})
                          }
                        }}
                      >
                        刪除
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>
          </details>
        ))}
      </section>

      <RosterSection store={store} setStore={setStore} />

      <section className="panel p-4 sm:p-5">
        <h2 className="text-lg font-bold">完整備份</h2>
        <p className="mb-3 text-sm text-slate-600">
          備份檔包含所有比賽的賽事資訊、數據、評語與手寫記分表原檔，可用來換裝置或防止資料遺失。還原時會保留這台裝置上的其他比賽，評分設定不變。
          {saved && ` 上次下載：${new Date(saved).toLocaleString('zh-TW', { dateStyle: 'medium', timeStyle: 'short' })}。`}
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            className="btn"
            onClick={() => void backup()}
          >
            下載完整備份
          </button>
          <button className="btn" onClick={() => fileRef.current?.click()}>
            從備份還原
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            aria-label="選擇備份檔案"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void restore(file)
            }}
          />
        </div>
        <p role="status" className="mt-3 text-sm text-blue-700 empty:hidden">
          {message}
        </p>
      </section>
    </div>
  )
}
