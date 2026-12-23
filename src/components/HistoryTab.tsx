import { useRef, useState } from 'react'
import type { Store } from '../lib/types'
import { rateTeam } from '../lib/scoring'
import { mergeBackup, parseBackup, removeGame, toBackup, today } from '../lib/storage'
import { download } from '../lib/export'

interface Props {
  store: Store
  setStore: (f: (s: Store) => Store) => void
  onNewGame: () => void
}

export default function HistoryTab({ store, setStore, onNewGame }: Props) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [message, setMessage] = useState('')
  // 日期新到舊；同一天則較晚建立的在前
  const games = store.games
    .map((game, index) => ({ game, index, team: rateTeam(game.players, store.settings) }))
    .sort((a, b) => b.game.match.date.localeCompare(a.game.match.date) || b.index - a.index)

  const open = (id: string, tab: string) => {
    setStore((s) => ({ ...s, currentId: id }))
    location.hash = tab
  }

  const restore = async (file: File) => {
    const backup = parseBackup(await file.text())
    if (!backup) {
      setMessage('無法還原：這不是本系統的完整備份檔（.json）。')
      return
    }
    const existing = backup.games.filter((b) => store.games.some((g) => g.id === b.id)).length
    if (existing && !window.confirm(`備份中有 ${existing} 場比賽已存在，會以備份內容取代，確定嗎？`)) return
    setStore((s) => mergeBackup(s, backup))
    setMessage(`已還原 ${backup.games.length} 場比賽（新增 ${backup.games.length - existing}、更新 ${existing}）。`)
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
        <ul>
          {games.map(({ game, team }) => {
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
                <div className="flex gap-2">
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
                      if (window.confirm(`確定刪除「${title}」的全部數據與評語？刪除後無法復原。`))
                        setStore((s) => removeGame(s, game.id))
                    }}
                  >
                    刪除
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      </section>

      <section className="panel p-4 sm:p-5">
        <h2 className="text-lg font-bold">完整備份</h2>
        <p className="mb-3 text-sm text-slate-600">
          備份檔包含所有比賽的賽事資訊、數據與評語，可用來換裝置或防止資料遺失。還原時會保留這台裝置上的其他比賽，評分設定不變。
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            className="btn"
            onClick={() => download(toBackup(store), `比賽紀錄備份_${today()}.json`, 'application/json')}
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
