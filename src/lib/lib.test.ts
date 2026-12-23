import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, dimScores, overallScore, rateTeam } from './scoring'
import { decodeCsv, parseCsv, templateCsv, toCsv } from './csv'
import { draftNotes } from './insights'
import { cardFilename, uniqueName } from './export'
import { sampleState } from './sample'
import { sanitize } from './storage'
import { emptyStats } from './types'
import type { PlayerData, Stats } from './types'

const make = (stats: Partial<Stats>, position: PlayerData['position'] = '大砲'): PlayerData => ({
  number: '1',
  name: '測試',
  position,
  stats: { ...emptyStats(), ...stats },
})

describe('計分', () => {
  it('依規格公式換算', () => {
    const p = make({
      serveCount: 14, servePoint: 3, serveError: 1, attackPoint: 2, attackError: 1,
      receiveError: 1, receiveOff: 2, defenseError: 2, defenseOff: 1,
      blockPoint: 2, blockError: 1, setGood: 12, setBad: 2, foul: 9,
    })
    const s = dimScores(p, DEFAULT_SETTINGS)
    expect(s).toEqual({ serve: 87, attack: 67, receive: 81, defense: 76, block: 75, set: 86 })
    expect(overallScore(p, DEFAULT_SETTINGS)).toBe(79) // 472 / 6 = 78.67
  })
  it('限制在 20–100，發球顆數最多加 10', () => {
    expect(dimScores(make({ attackPoint: 50, receiveError: 50, setBad: 5 }), DEFAULT_SETTINGS)).toMatchObject({
      attack: 100, receive: 20, set: 20,
    })
    expect(dimScores(make({ serveCount: 100 }), DEFAULT_SETTINGS).serve).toBe(80)
  })
  it('未舉球顯示 60，可由開關排除', () => {
    const p = make({})
    expect(dimScores(p, DEFAULT_SETTINGS).set).toBe(60)
    expect(overallScore(p, DEFAULT_SETTINGS)).toBe(75) // 450 / 6
    expect(overallScore(p, { ...DEFAULT_SETTINGS, excludeUnset: true })).toBe(78) // 390 / 5
  })
  it('自由球員不計發球與攔網', () => {
    const p = make({ serveError: 6, blockError: 6 }, '自由')
    expect(overallScore(p, DEFAULT_SETTINGS)).toBe(79) // (65+95+95+60) / 4 = 78.75
  })
  it('犯規不影響分數；權重全 0 不會出錯', () => {
    expect(overallScore(make({ foul: 20 }), DEFAULT_SETTINGS)).toBe(75)
    const zero = { serve: 0, attack: 0, receive: 0, defense: 0, block: 0, set: 0 }
    expect(overallScore(make({}), { ...DEFAULT_SETTINGS, weight: zero })).toBe(75)
  })
})

describe('CSV', () => {
  it('範本含 BOM，可再匯入並加總同一球員', () => {
    const csv = templateCsv()
    expect(csv.charCodeAt(0)).toBe(0xfeff)
    const r = parseCsv(csv)
    expect(r.errors).toEqual([])
    expect(r).toMatchObject({ maxRows: 2, rowCount: 3 })
    expect(r.players).toHaveLength(2)
    expect(r.players[0].stats).toMatchObject({ serveCount: 9, setGood: 12, setBad: 2, foul: 1 })
  })
  it('匯出再匯入數據不變（含逗號與引號的姓名）', () => {
    const p = { ...make({ foul: 3 }), name: '王,"小"美' }
    expect(parseCsv(toCsv([p])).players).toEqual([p])
  })
  it('拒絕錯誤數值與缺欄位', () => {
    expect(parseCsv(templateCsv().replace('舉球,5', '舉球,-5')).errors[0]).toContain('發球顆數')
    expect(parseCsv('背號,姓名\n1,A').errors[0]).toContain('缺少欄位')
    expect(parseCsv('').errors).toHaveLength(1)
  })
  it('可讀 Big5（Excel 繁中版另存的 CSV）', () => {
    expect(decodeCsv(new Uint8Array([0xad, 0x49, 0xb8, 0xb9]).buffer)).toBe('背號')
  })
})

describe('其他', () => {
  it('沒有紀錄的項目不會被判讀為弱點', () => {
    const { players, settings } = sampleState()
    const attacker = rateTeam(players, settings).rated.find((r) => r.player.number === '5')!
    expect(Object.values(draftNotes(attacker)).join()).not.toContain('舉球（')
  })
  it('檔名安全且不重複', () => {
    const used = new Set<string>()
    const name = cardFilename({ number: '1', name: 'A/B' })
    expect(name).toBe('1_A_B_能力分析卡.png')
    expect([uniqueName(name, used), uniqueName(name, used)]).toEqual([name, '1_A_B_能力分析卡_2.png'])
  })
  it('損毀的儲存資料會回到可用狀態', () => {
    expect(sanitize(null).players).toHaveLength(6)
    expect(sanitize({ players: [{ stats: { foul: 'x' } }] }).players[0].stats.foul).toBe(0)
  })
})
