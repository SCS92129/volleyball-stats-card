import { useLayoutEffect, useRef } from 'react'
import { DIMENSIONS } from '../lib/types'
import type { Dim, NoteKey, Stats } from '../lib/types'
import type { Rated, TeamRating } from '../lib/scoring'
import { blankDims, hasSet } from '../lib/scoring'
import type { View } from '../lib/season'
import { draftNotes } from '../lib/insights'
import RadarChart, { RadarLegend } from './RadarChart'
import EditableText from './EditableText'

export const CARD_W = 1200
export const CARD_H = 675

const RAW: Record<Dim, (s: Stats) => string[]> = {
  serve: (s) => [`顆數 ${s.serveCount}`, `得分 ${s.servePoint}`, `失分 ${s.serveError}`],
  attack: (s) => [`得分 ${s.attackPoint}`, `失分 ${s.attackError}`],
  receive: (s) => [`失分 ${s.receiveError}`, `未到位 ${s.receiveOff}`],
  defense: (s) => [`失分 ${s.defenseError}`, `未到位 ${s.defenseOff}`],
  block: (s) => [`得分 ${s.blockPoint}`, `失分 ${s.blockError}`],
  set: (s) => [`到位 ${s.setGood}`, `沒到位 ${s.setBad}`],
}

export const NOTE_ROWS: { key: NoteKey; label: string; tag: string }[] = [
  { key: 'strength', label: '核心優勢', tag: 'bg-[#DCFCE7] text-[#166534]' },
  { key: 'weakness', label: '加強重點', tag: 'bg-[#FEE2E2] text-[#991B1B]' },
  { key: 'training', label: '訓練方向', tag: 'bg-[#DBEAFE] text-[#1E40AF]' },
]

interface Props {
  rated: Rated
  team: TeamRating
  view: View
  onNote?: (key: NoteKey, text: string) => void
  onOverflow?: (overflow: boolean) => void
}

export default function PlayerCard({ rated, team, view, onNote, onOverflow }: Props) {
  const { player, scores, overall, excluded, history, tracked, noTouch, few, weightless } = rated
  const s = player.stats
  const raw = (d: Dim) => [
    ...(d === 'attack' && tracked.attack ? [`次數 ${s.attackCount}`] : []),
    ...(d === 'receive' && tracked.receive ? [`到位 ${s.receiveGood}`] : []),
    ...(d === 'defense' && tracked.defense ? [`到位 ${s.defenseGood}`] : []),
    ...RAW[d](s),
  ]
  const notes = { ...draftNotes(rated, team), ...player.notes }
  const name = player.name || '未命名'
  // 所有比賽時以這位球員實際出賽的場次為準
  const basis = history
    ? `${history.length} 場，上場 ${rated.sets} 局`
    : player.sets === undefined ? view.basis : `${view.basis}，上場 ${rated.sets} 局`
  const notesRef = useRef<HTMLDivElement>(null)

  // 評語較長時逐級縮小字級，避免超出卡片
  const fit = () => {
    const el = notesRef.current
    if (!el) return
    let size = 15
    el.style.fontSize = `${size}px`
    while (el.scrollHeight > el.clientHeight && size > 10) {
      size -= 0.5
      el.style.fontSize = `${size}px`
    }
    onOverflow?.(el.scrollHeight > el.clientHeight)
  }
  useLayoutEffect(fit)

  const idle = noTouch.filter((d) => !weightless.includes(d))
  const remarks = [
    weightless.length > 0 &&
      `${DIMENSIONS.filter((d) => weightless.includes(d.key)).map((d) => d.label).join('、')}（依位置）`,
    idle.length > 0 && `${DIMENSIONS.filter((d) => idle.includes(d.key)).map((d) => d.label).join('、')}（無紀錄）`,
    excluded.includes('set') && !weightless.includes('set') && '舉球（未舉球）',
  ].filter(Boolean)

  return (
    <article
      className="flex flex-col overflow-hidden bg-[#F1F5F9] text-[#0F172A]"
      style={{ width: CARD_W, height: CARD_H }}
    >
      <header className="flex h-[96px] shrink-0 items-center justify-between border-b-4 border-[#2563EB] bg-[#0F172A] px-7">
        <div className="min-w-0 flex-1 pr-6">
          <h2 className="truncate text-[28px] leading-tight font-bold text-white">
            {view.team || '球隊'}｜個人六維能力分析卡
          </h2>
          <p className="mt-1 truncate text-[17px] text-[#CBD5E1]">
            背號 #{player.number || '－'} {name} ｜ {player.position} ｜ 統計基準（{basis}） ｜ {view.label}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-3 rounded-xl border-2 border-[#3B82F6] bg-[#1E3A8A] px-5 py-1.5 whitespace-nowrap">
          <span className="text-[16px] font-medium text-[#DBEAFE]">綜合評分</span>
          <span className="text-[44px] leading-none font-bold text-white">{overall}</span>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 gap-4 px-5 pt-4">
        <section className="flex w-[540px] shrink-0 flex-col rounded-xl border border-[#E2E8F0] bg-white px-4 py-3">
          <h3 className="text-[17px] font-bold">六維能力雷達圖</h3>
          <div className="min-h-0 flex-1 py-1">
            <RadarChart scores={scores} average={team.average} name={name} noTouch={noTouch} blank={blankDims(player)} few={few} />
          </div>
          <RadarLegend name={`#${player.number || '－'} ${name}`} few={few.length > 0} />
        </section>

        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <section className="shrink-0 rounded-xl border border-[#E2E8F0] bg-white px-5 py-3">
            <h3 className="mb-1 text-[17px] font-bold">
              記分表原始數據摘要
              {history && (
                <span className="ml-2 text-[13px] font-normal text-[#64748B]">
                  次數為 {history.length} 場合計，分數以每局平均計算
                </span>
              )}
            </h3>
            {DIMENSIONS.map((d) => (
              <div key={d.key} className="flex h-[27px] items-center text-[15px] whitespace-nowrap">
                <span className="w-[56px] font-semibold">{d.label}</span>
                {raw(d.key).map((t) => (
                  <span key={t} className="flex w-[112px] items-center text-[#475569]">
                    <span className="mr-3 text-[#CBD5E1]">｜</span>
                    {t}
                  </span>
                ))}
                {d.key === 'set' && !hasSet(player) && (
                  <span className="text-[13px] text-[#64748B]">{excluded.includes('set') ? '（未舉球，不計入綜合評分）' : '（未舉球，採基準分）'}</span>
                )}
                {few.includes(d.key) && (
                  <span className="ml-auto rounded bg-[#FEF3C7] px-1.5 text-[12px] font-semibold text-[#92400E]">
                    資料少
                  </span>
                )}
                <span className={`font-bold ${few.includes(d.key) ? 'ml-2' : 'ml-auto'}`}>
                  {noTouch.includes(d.key) ? '無紀錄' : `${scores[d.key]} 分`}
                </span>
              </div>
            ))}
            <div className="mt-2 border-t border-dashed border-[#94A3B8] pt-2">
              <div className="flex h-[32px] items-center rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 text-[14px] whitespace-nowrap text-[#991B1B]">
                <span className="font-bold">犯規失分</span>
                <span className="ml-1">｜犯規 {s.foul} 次（另計，不列入六角圖）</span>
                <span className="ml-auto font-bold">｜{s.foul} 次</span>
              </div>
            </div>
          </section>

          <section className="flex min-h-0 flex-1 flex-col rounded-xl border border-[#E2E8F0] bg-white px-5 py-3">
            <h3 className="mb-2 shrink-0 text-[17px] font-bold">教練判讀與訓練建議</h3>
            <div ref={notesRef} className="min-h-0 flex-1 overflow-hidden p-[3px] leading-[1.5]">
              {NOTE_ROWS.map((n) => (
                <div key={n.key} className="mb-2 flex items-start gap-3 last:mb-0">
                  <span
                    className={`shrink-0 rounded-md px-2 py-0.5 text-[13px] font-bold whitespace-nowrap ${n.tag}`}
                  >
                    {n.label}
                  </span>
                  <div className="min-w-0 flex-1 text-[#334155]">
                    <EditableText
                      value={notes[n.key]}
                      label={`${n.label}（可編輯）`}
                      onCommit={onNote && ((t) => onNote(n.key, t))}
                      onInput={fit}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>

      <footer className="flex h-[38px] shrink-0 items-center justify-between gap-4 px-6 text-[12px] whitespace-nowrap text-[#475569]">
        <span>
          ※ 括號內為與全隊平均分之差距；六角雷達圖數值已標準化為 0–100 分制，犯規失分另列於摘要表下方。
        </span>
        <span className="font-semibold">{remarks.length > 0 && `綜合評分不計入：${remarks.join('、')}`}</span>
      </footer>
    </article>
  )
}
