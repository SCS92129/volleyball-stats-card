import { DIMENSIONS } from './types'
import type { Dim, Notes, Stats } from './types'
import type { Rated } from './scoring'

const LABEL = Object.fromEntries(DIMENSIONS.map((d) => [d.key, d.label])) as Record<Dim, string>

/** 該項是否真的有場上紀錄；沒有紀錄的基準分不應被判讀為優勢或弱點 */
const RECORDED: Record<Dim, (s: Stats) => boolean> = {
  serve: (s) => s.serveCount + s.servePoint + s.serveError > 0,
  attack: (s) => s.attackCount + s.attackPoint + s.attackError > 0,
  // 只記失誤的場次，0 次代表零失誤；有記到位卻沒有觸球的情況由 noTouch 排除
  receive: () => true,
  defense: () => true,
  block: (s) => s.blockPoint + s.blockError > 0,
  set: (s) => s.setGood + s.setBad > 0,
}

const FACT: Record<Dim, (s: Stats) => string> = {
  serve: (s) => `發球 ${s.serveCount} 顆，得 ${s.servePoint} 失 ${s.serveError}`,
  attack: (s) => `攻擊${s.attackCount ? ` ${s.attackCount} 次，` : ''}得 ${s.attackPoint} 失 ${s.attackError}`,
  receive: (s) =>
    s.receiveGood
      ? `接發到位 ${s.receiveGood}、失分 ${s.receiveError}、未到位 ${s.receiveOff}`
      : s.receiveError + s.receiveOff ? `接發失分 ${s.receiveError}、未到位 ${s.receiveOff}` : '接發零失誤',
  defense: (s) =>
    s.defenseGood
      ? `防守到位 ${s.defenseGood}、失分 ${s.defenseError}、未到位 ${s.defenseOff}`
      : s.defenseError + s.defenseOff ? `防守失分 ${s.defenseError}、未到位 ${s.defenseOff}` : '防守零失誤',
  block: (s) => `攔網得 ${s.blockPoint} 失 ${s.blockError}`,
  set: (s) => `舉球到位 ${s.setGood}、沒到位 ${s.setBad}`,
}

const TRAINING: Record<Dim, string> = {
  serve: '每次練習發 20 顆指定區域發球，先求穩定過網，再加強落點與球速',
  attack: '加強助跑節奏與擊球點，搭配打手出界、吊球等處理球練習',
  receive: '進行多點移動接發，要求提早判斷落點、手臂平面對準舉球員',
  defense: '安排防守站位與重心訓練，以連續救球提升第一球到位率',
  block: '練習併步與交叉步移動，抓準起跳時機並確實手型壓腕',
  set: '加強移動到球下的腳步與出手穩定度，練習接發不到位時的調整舉球',
}

export function draftNotes({ player, scores, excluded, few }: Rated): Notes {
  const s = player.stats
  const ranked = DIMENSIONS.map((d) => d.key)
    .filter((d) => RECORDED[d](s) && !excluded.includes(d))
    .sort((a, b) => scores[b] - scores[a])
  if (!ranked.length || Object.values(s).every((n) => n === 0)) {
    return {
      strength: '本場尚無紀錄，待累積數據後判讀。',
      weakness: '本場尚無紀錄，待累積數據後判讀。',
      training: '維持基本動作訓練，並安排上場機會以累積數據。',
    }
  }
  const top = ranked.slice(0, Math.min(2, Math.ceil(ranked.length / 2)))
  const low = ranked.slice(top.length).slice(-2).reverse()
  const names = (ds: Dim[]) => ds.map((d) => `${LABEL[d]}（${scores[d]}${few.includes(d) ? '，資料少' : ''}）`).join('與')
  const facts = (ds: Dim[]) => ds.map((d) => FACT[d](s)).join('；')
  return {
    strength: `${names(top)}表現最佳：${facts(top)}，是隊上可以倚重的環節。`,
    weakness: !low.length ? '其他項目的紀錄還不足，待累積數據後判讀。' : `${names(low)}相對較弱：${facts(low)}，優先降低失誤並提升穩定度。`,
    training: !low.length ? '維持基本動作訓練，並安排上場機會以累積數據。' : `${low.map((d) => TRAINING[d]).join('；')}。`,
  }
}
