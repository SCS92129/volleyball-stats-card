import { useState } from 'react'
import JSZip from 'jszip'
import { DIMENSIONS } from '../lib/types'
import type { NoteKey, Notes, Player } from '../lib/types'
import { conditionHint, conditionText } from '../lib/condition'
import { FEW_NOTE } from '../lib/scoring'
import type { Rated } from '../lib/scoring'
import { gameLabel } from '../lib/season'
import type { View } from '../lib/season'
import { draftNotes } from '../lib/insights'
import { cardFilename, download, renderPng, safeName, uniqueName } from '../lib/export'
import PlayerCard, { CARD_H, CARD_W, NOTE_ROWS } from './PlayerCard'
import ScaledCard from './ScaledCard'

interface Props {
  view: View
  onNotes: (p: Player, f: (n: Partial<Notes>) => Partial<Notes>) => void
}

export default function CardTab({ view, onNotes }: Props) {
  const team = view.rating
  const season = view.scope === 'all'
  const [selected, setSelected] = useState({ id: '', number: '', name: '' })
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const [overflow, setOverflow] = useState(false)
  // 切換比賽或範圍後 id 可能不同，用姓名（沒有姓名時用背號）停留在同一位球員
  const current =
    team.rated.find((r) => r.player.id === selected.id) ??
    team.rated.find(({ player: p }) => (selected.name ? p.name === selected.name : p.number === selected.number)) ??
    team.rated[0]
  const { player } = current
  const draft = draftNotes(current, team)

  // 清空或改回與初稿相同時，恢復為自動產生
  const setNote = (key: NoteKey, text: string) =>
    onNotes(player, ({ [key]: _, ...rest }) =>
      text.trim() && text !== draft[key] ? { ...rest, [key]: text } : rest,
    )

  const png = (r: Rated) => renderPng(<PlayerCard rated={r} team={team} view={view} />, CARD_W, CARD_H)

  const run = async (job: () => Promise<void>) => {
    setError('')
    try {
      await job()
    } catch (e) {
      console.error(e)
      setError('圖片產生失敗，請再試一次。')
    } finally {
      setProgress('')
    }
  }
  const exportOne = () =>
    run(async () => {
      setProgress('產生圖片中…')
      download(await png(current), cardFilename(player, season))
    })
  const exportAll = () =>
    run(async () => {
      const zip = new JSZip()
      const used = new Set<string>()
      for (const [i, r] of team.rated.entries()) {
        setProgress(`產生圖片中 ${i + 1}／${team.rated.length}`)
        zip.file(uniqueName(cardFilename(r.player, season), used), await png(r))
      }
      setProgress('打包中…')
      const blob = await zip.generateAsync({ type: 'blob' })
      download(blob, safeName(`${view.team || '球隊'}_${view.fileLabel}_能力分析卡`) + '.zip')
    })

  return (
    <div className="grid gap-5 lg:grid-cols-[190px_minmax(0,1fr)]">
      <nav aria-label="選擇球員" className="flex gap-2 overflow-x-auto p-1 lg:flex-col">
        {team.rated.map(({ player: p, overall }) => (
          <button
            key={p.id}
            aria-current={p.id === player.id}
            onClick={() => setSelected({ id: p.id, number: p.number, name: p.name })}
            className={`flex shrink-0 items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm ${
              p.id === player.id
                ? 'border-blue-600 bg-blue-600 text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'
            }`}
          >
            <span className="w-9 text-base font-bold">#{p.number || '－'}</span>
            <span className="truncate">{p.name || '未命名'}</span>
            <span className="ml-auto pl-1 font-bold tabular-nums">{overall}</span>
          </button>
        ))}
      </nav>

      <div className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <p className="mr-auto text-sm text-slate-600">點擊卡片上的虛線框即可修改評語，匯出時不會出現框線。</p>
          {Object.keys(player.notes).length > 0 && (
            <button className="btn" onClick={() => onNotes(player, () => ({}))}>
              恢復自動評語
            </button>
          )}
          <button className="btn" disabled={!!progress} onClick={exportAll}>
            全隊打包下載（ZIP）
          </button>
          <button className="btn btn-primary" disabled={!!progress} onClick={exportOne}>
            下載單張 PNG
          </button>
        </div>
        <p role="status" className="text-sm text-blue-700 empty:hidden">
          {progress}
        </p>
        {error && <p className="text-sm text-red-700">{error}</p>}
        {overflow && (
          <p className="text-sm text-red-700">評語超出卡片範圍，匯出時後段會被截掉，請縮短文字。</p>
        )}

        {player.condition && (
          <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            <span className="font-bold">當天狀態：{conditionText(player.condition)}。</span>
            {conditionHint(player, current.excluded)}
            <span className="block text-xs">這段提醒只在網站上顯示，不會出現在下載的圖片。</span>
          </p>
        )}
        <ScaledCard>
          <PlayerCard
            key={player.id}
            rated={current}
            team={team}
            view={view}
            onNote={setNote}
            onOverflow={setOverflow}
          />
        </ScaledCard>

        {season && <GameScores rated={current} />}

        {/* 手機上卡片縮小後不易點選，提供同步的編輯欄 */}
        <section className="panel space-y-3 p-4 md:hidden">
          <h2 className="font-bold">編輯教練評語</h2>
          {NOTE_ROWS.map((n) => (
            <label key={player.id + n.key} className="block text-sm text-slate-600">
              {n.label}
              <textarea
                className="field mt-1 text-base"
                rows={4}
                key={player.notes[n.key] ?? draft[n.key]}
                defaultValue={player.notes[n.key] ?? draft[n.key]}
                onBlur={(e) => setNote(n.key, e.target.value.trim())}
              />
            </label>
          ))}
        </section>
      </div>
    </div>
  )
}

function GameScores({ rated }: { rated: Rated }) {
  return (
    <section className="panel overflow-hidden">
      <h2 className="px-4 py-3 font-bold sm:px-5">各場評分</h2>
      <div className="overflow-x-auto border-t border-slate-200">
        <table className="w-full text-center text-sm whitespace-nowrap tabular-nums">
          <thead className="bg-slate-50 text-slate-700">
            <tr>
              <th className="px-4 py-2.5 text-left sm:px-5">比賽</th>
              <th className="px-3">綜合評分</th>
              {DIMENSIONS.map((d) => (
                <th key={d.key} className="px-3 font-medium">
                  {d.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rated.history?.map((h) => (
              <tr key={h.game.id} className="border-t border-slate-200">
                <td className="px-4 py-2.5 text-left sm:px-5">
                  {gameLabel(h.game)}
                  <span className="ml-2 font-normal text-slate-500">
                    {h.sets}／{h.game.match.sets} 局
                  </span>
                  {h.condition && (
                    <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-900">
                      {conditionText(h.condition)}
                    </span>
                  )}
                </td>
                <td className="px-3 font-bold">{h.overall}</td>
                {DIMENSIONS.map((d) => (
                  <td key={d.key} className="px-3">
                    {h.noTouch.includes(d.key) ? '－' : h.scores[d.key]}
                    {h.few.includes(d.key) && <span className="text-amber-700">*</span>}
                  </td>
                ))}
              </tr>
            ))}
            <tr className="border-t-2 border-slate-300 bg-slate-50 font-bold">
              <td className="px-4 py-2.5 text-left sm:px-5">所有比賽</td>
              <td className="px-3">{rated.overall}</td>
              {DIMENSIONS.map((d) => (
                <td key={d.key} className="px-3">
                  {rated.noTouch.includes(d.key) ? '－' : rated.scores[d.key]}
                  {rated.few.includes(d.key) && <span className="text-amber-700">*</span>}
                </td>
              ))}
            </tr>
            {rated.normal && (
              <tr className="border-t border-slate-200 bg-slate-50">
                <td className="px-4 py-2.5 text-left sm:px-5">狀態正常的場次（{rated.normal.history?.length} 場）</td>
                <td className="px-3 font-bold">{rated.normal.overall}</td>
                {DIMENSIONS.map((d) => (
                  <td key={d.key} className="px-3">
                    {rated.normal!.noTouch.includes(d.key) ? '－' : rated.normal!.scores[d.key]}
                    {rated.normal!.few.includes(d.key) && <span className="text-amber-700">*</span>}
                  </td>
                ))}
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="border-t border-slate-200 px-4 py-3 text-sm text-slate-600 sm:px-5">
        「所有比賽」的發球、攻擊、攔網以全部上場局數的每局平均計算；舉球、有記次數的攻擊以及有記到位的接發、防守，以全部場次合計的比率計算。「－」代表沒有觸球紀錄，* 代表{FEW_NOTE}，僅供參考。綜合評分再由這六項算出。
        {rated.normal !== undefined &&
          (rated.normal
            ? '兩種平均的差距可能與身體狀態有關；正常與不舒服的場次各滿 3 場再比較較可靠。'
            : '目前沒有狀態正常的場次可以比較。')}
      </p>
    </section>
  )
}
