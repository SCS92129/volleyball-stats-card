import { DIMENSIONS } from './types'
import type { Dim, Notes, Stats } from './types'
import { hasData } from './scoring'
import type { Rated, TeamRating } from './scoring'
import { CLOSE } from './season'

const LABEL = Object.fromEntries(DIMENSIONS.map((d) => [d.key, d.label])) as Record<Dim, string>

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

/** 依與全隊平均的差距產生初稿：高出 CLOSE 分以上為優勢，低 CLOSE 分以上為加強重點 */
export function draftNotes(rated: Rated, team: TeamRating): Notes {
  const { player, scores, excluded, few } = rated
  const s = player.stats
  const known = DIMENSIONS.map((d) => d.key).filter((d) => hasData(rated, d) && !excluded.includes(d))
  if (!known.length || Object.values(s).every((n) => n === 0)) {
    return {
      strength: '本場尚無紀錄，待累積數據後判讀。',
      weakness: '本場尚無紀錄，待累積數據後判讀。',
      training: '維持基本動作訓練，並安排上場機會以累積數據。',
    }
  }
  const names = (ds: Dim[]) => ds.map((d) => LABEL[d]).join('、')
  const thin = known.filter((d) => few.includes(d))
  const solid = known.filter((d) => !few.includes(d))
  const hasPeer = (d: Dim) => team.rated.some((r) => r.player.id !== player.id && hasData(r, d))
  const alone = solid.filter((d) => !hasPeer(d))
  const gap = (d: Dim) => scores[d] - team.average[d]
  const compared = solid.filter(hasPeer).sort((a, b) => gap(b) - gap(a))
  const high = compared.filter((d) => gap(d) >= CLOSE).slice(0, 2)
  const low = compared.filter((d) => gap(d) <= -CLOSE).reverse().slice(0, 2)
  const list = (ds: Dim[]) =>
    ds.map((d) => `${LABEL[d]} ${scores[d]} 分，比全隊平均${gap(d) > 0 ? '高' : '低'} ${Math.abs(gap(d))} 分（${FACT[d](s)}）`).join('；')

  const strength = high.length
    ? `${list(high)}，是隊上相對突出的項目。`
    : compared.length
      ? '沒有明顯高於全隊平均的項目。'
      : ''
  const single = alone.length ? `${alone.map((d) => `${LABEL[d]} ${scores[d]} 分（${FACT[d](s)}）`).join('；')}，隊上沒有其他人的紀錄可比較。` : ''
  const weakness = low.length ? `${list(low)}，可優先加強。` : compared.length ? '沒有明顯低於全隊平均的項目。' : ''
  const pending = thin.length ? `${names(thin)}的資料還少，先不判讀。` : ''
  return {
    strength: strength + single || '資料還少，待累積數據後判讀。',
    weakness: weakness + pending || '沒有可和隊友比較的項目。',
    training: low.length
      ? `${low.map((d) => TRAINING[d]).join('；')}。`
      : compared.length
        ? '各項和全隊平均相近或更好，維持目前訓練，並依位置需求加強。'
        : '維持基本動作訓練，並安排上場機會以累積數據。',
  }
}
