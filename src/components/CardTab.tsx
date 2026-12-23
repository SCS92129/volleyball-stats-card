import { useState } from 'react'
import JSZip from 'jszip'
import type { AppState, NoteKey } from '../lib/types'
import type { Rated, TeamRating } from '../lib/scoring'
import { draftNotes } from '../lib/insights'
import { cardFilename, download, renderPng, safeName, uniqueName } from '../lib/export'
import PlayerCard, { CARD_H, CARD_W, NOTE_ROWS } from './PlayerCard'
import ScaledCard from './ScaledCard'

interface Props {
  state: AppState
  team: TeamRating
  setState: (f: (s: AppState) => AppState) => void
}

export default function CardTab({ state, team, setState }: Props) {
  const { match } = state
  const [selected, setSelected] = useState('')
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const [overflow, setOverflow] = useState(false)
  const current = team.rated.find((r) => r.player.id === selected) ?? team.rated[0]
  const { player } = current
  const draft = draftNotes(current)

  const patchNotes = (f: (n: typeof player.notes) => typeof player.notes) =>
    setState((s) => ({
      ...s,
      players: s.players.map((p) => (p.id === player.id ? { ...p, notes: f(p.notes) } : p)),
    }))
  // 清空或改回與初稿相同時，恢復為自動產生
  const setNote = (key: NoteKey, text: string) =>
    patchNotes(({ [key]: _, ...rest }) => (text.trim() && text !== draft[key] ? { ...rest, [key]: text } : rest))

  const png = (r: Rated) => renderPng(<PlayerCard rated={r} team={team} match={match} />, CARD_W, CARD_H)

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
      download(await png(current), cardFilename(player))
    })
  const exportAll = () =>
    run(async () => {
      const zip = new JSZip()
      const used = new Set<string>()
      for (const [i, r] of team.rated.entries()) {
        setProgress(`產生圖片中 ${i + 1}／${team.rated.length}`)
        zip.file(uniqueName(cardFilename(r.player), used), await png(r))
      }
      setProgress('打包中…')
      const blob = await zip.generateAsync({ type: 'blob' })
      download(blob, safeName(`${match.team || '球隊'}_${match.date || '未填日期'}_能力分析卡`) + '.zip')
    })

  return (
    <div className="grid gap-5 lg:grid-cols-[190px_minmax(0,1fr)]">
      <nav aria-label="選擇球員" className="flex gap-2 overflow-x-auto p-1 lg:flex-col">
        {team.rated.map(({ player: p, overall }) => (
          <button
            key={p.id}
            aria-current={p.id === player.id}
            onClick={() => setSelected(p.id)}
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
            <button className="btn" onClick={() => patchNotes(() => ({}))}>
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

        <ScaledCard>
          <PlayerCard
            key={player.id}
            rated={current}
            team={team}
            match={match}
            onNote={setNote}
            onOverflow={setOverflow}
          />
        </ScaledCard>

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
