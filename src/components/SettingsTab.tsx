import { useState } from 'react'
import { DIMENSIONS, POSITIONS } from '../lib/types'
import type { AppState, Dim, Position, Settings } from '../lib/types'
import { DEFAULT_SETTINGS, PAR_EFFICIENCY, REF_SETS } from '../lib/scoring'
import type { View } from '../lib/season'

const FORMULA: Record<Dim, string> = {
  serve: '＋ 得分 × 6 － 失分 × 8 ＋ 顆數 × 0.5（最多加 10）',
  attack: '＋ 得分 × 4 － 失分 × 6',
  receive: '',
  defense: '',
  block: '＋ 得分 × 8 － 失分 × 6',
  set: '（僅用於未舉球者；有舉球者為 到位 ÷ 總次數 × 100）',
}

interface Props {
  settings: Settings
  view: View
  setState: (f: (s: AppState) => AppState) => void
}

export default function SettingsTab({ settings, view, setState }: Props) {
  const patch = (f: (s: Settings) => Settings) => setState((s) => ({ ...s, settings: f(s.settings) }))
  const [position, setPosition] = useState<Position>('大砲')
  const slider = (kind: 'base' | 'weight', dim: Dim, label: string, min: number, max: number, step: number) => (
    <label className="flex items-center gap-3 text-sm">
      <span className="w-16 shrink-0 text-slate-600">{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={kind === 'weight' ? settings.weights[position][dim] : settings.base[dim]}
        className="min-w-0 flex-1 accent-blue-600"
        onChange={(e) => {
          const value = Number(e.target.value)
          patch((s) =>
            kind === 'weight'
              ? { ...s, weights: { ...s.weights, [position]: { ...s.weights[position], [dim]: value } } }
              : { ...s, base: { ...s.base, [dim]: value } },
          )
        }}
      />
      <output className="w-10 text-right font-bold tabular-nums">
        {kind === 'weight' ? settings.weights[position][dim].toFixed(1) : settings.base[dim]}
      </output>
    </label>
  )
  const toggle = (key: 'excludeUnset', title: string, hint: string) => (
    <label className="flex items-start gap-3">
      <input
        type="checkbox"
        className="mt-1 size-4 accent-blue-600"
        checked={settings[key]}
        onChange={(e) => {
          const { checked } = e.target
          patch((s) => ({ ...s, [key]: checked }))
        }}
      />
      <span>
        <span className="block font-medium">{title}</span>
        <span className="block text-sm text-slate-600">{hint}</span>
      </span>
    </label>
  )

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_280px]">
      <div className="space-y-5">
        <section className="panel">
          <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
            <div>
              <h2 className="text-lg font-bold">六維權重與基準分</h2>
              <p className="text-sm text-slate-600">
                權重依位置分開設定，只影響綜合評分，0 代表不計入；基準分所有位置共用，會改變該項能力分數。
              </p>
              <p className="text-sm text-slate-600">
                發球、攔網，以及沒有攻擊次數的攻擊，會先換算成每局平均 × {REF_SETS} 局，再套用下列公式。
              </p>
            </div>
            <button className="btn" onClick={() => patch(() => structuredClone(DEFAULT_SETTINGS))}>
              恢復預設值
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 px-4 py-3 sm:px-5" role="group" aria-label="設定權重的位置">
            <span className="text-sm text-slate-600">調整哪個位置的權重</span>
            {POSITIONS.map((p) => (
              <button
                key={p}
                aria-pressed={p === position}
                className={`rounded-full border px-3 py-1.5 text-sm ${
                  p === position ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-white text-slate-700'
                }`}
                onClick={() => setPosition(p)}
              >
                {p}
              </button>
            ))}
          </div>
          {DIMENSIONS.map((d) => (
            <fieldset key={d.key} className="border-t border-slate-200 px-4 py-4 sm:px-5">
              <legend className="sr-only">{d.label}</legend>
              <p className="mb-2">
                <span className="mr-3 font-bold">{d.label}</span>
                <span className="text-sm text-slate-600">
                  {d.key === 'receive' || d.key === 'defense'
                    ? `（到位 × 100 ＋ 未到位 × ${settings.offCredit}）÷ 總次數；沒有到位紀錄的比賽：${settings.base[d.key]} － 失分 × 8 － 未到位 × 3`
                    : d.key === 'attack'
                      ? `${settings.base.attack - PAR_EFFICIENCY} ＋（得分 － 失分）÷ 攻擊次數 × 100；沒有攻擊次數的比賽：${settings.base.attack} ${FORMULA.attack}`
                      : `${settings.base[d.key]} ${FORMULA[d.key]}`}
                </span>
              </p>
              <div className="grid gap-x-8 gap-y-2 sm:grid-cols-2">
                {slider('weight', d.key, `${position}權重`, 0, 3, 0.1)}
                {slider('base', d.key, '基準分', 20, 100, 1)}
              </div>
            </fieldset>
          ))}
        </section>
        <section className="panel space-y-4 p-4 sm:p-5">
          <h2 className="text-lg font-bold">綜合評分規則</h2>
          {toggle(
            'excludeUnset',
            '未舉球者不計入舉球',
            `關閉時，沒有舉球紀錄的球員以基準分 ${settings.base.set} 計入綜合評分。`,
          )}
          <label className="block">
            <span className="block font-medium">接發、防守「未到位」折算</span>
            <span className="flex items-center gap-3 text-sm">
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={settings.offCredit}
                className="min-w-0 max-w-sm flex-1 accent-blue-600"
                onChange={(e) => {
                  const offCredit = Number(e.target.value)
                  patch((s) => ({ ...s, offCredit }))
                }}
              />
              <output className="w-10 text-right font-bold tabular-nums">{settings.offCredit}</output>
            </span>
            <span className="block text-sm text-slate-600">
              到位算 100 分、失分算 0 分。有記攻擊次數或到位的比賽中，該項完全沒有紀錄的球員顯示「無紀錄」，該項不計入綜合評分與全隊平均。
            </span>
          </label>
          <p className="text-sm text-slate-600">各項分數限制在 20–100；犯規失分不列入任何分數。</p>
        </section>
      </div>
      <aside className="panel h-fit p-4 sm:p-5 lg:sticky lg:top-24">
        <h2 className="font-bold">綜合評分即時預覽</h2>
        <p className="mb-2 text-sm text-slate-600">{view.label}</p>
        {[...view.rating.rated]
          .sort((a, b) => b.overall - a.overall)
          .map((r) => (
            <div key={r.player.id} className="flex justify-between border-t border-slate-200 py-2 text-sm">
              <span>
                #{r.player.number || '－'} {r.player.name || '未命名'}
              </span>
              <span className="font-bold tabular-nums">{r.overall}</span>
            </div>
          ))}
      </aside>
    </div>
  )
}
