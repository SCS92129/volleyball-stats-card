import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS, dimScores, hasRecord, overallScore, rateTeam, summarize } from './scoring'
import { decodeCsv, parseCsv, templateCsv, toCsv } from './csv'
import { draftNotes } from './insights'
import { cardFilename, uniqueName } from './export'
import { sampleState } from './sample'
import { KEY, loadStore, mergeBackup, nextGame, parseBackup, removeGame, sanitize, toBackup } from './storage'
import { buildView, enoughData, nameConflicts, newestFirst, rateSeason } from './season'
import { LAYOUTS, countIgnored, countTally, detectLayout, isBent, outlineToStroke } from './tally'
import type { SetTable, Stroke } from './tally'
import { mergeSheets, parseSheets, toBase64 } from './sheetStore'
import { cleanCondition, conditionHint, conditionText } from './condition'
import { digest, lastBackup, markBackedUp, markChanged, markRestored, pendingBackup } from './backup'
import { careerCsv } from './career'
import { canMerge, emptyRoster, identify, repeatedNames, rosterList } from './roster'
import { groupBySemester, semesterOf } from './semester'
import { boxScore, isFew, percent, rankBy } from './boxscore'
import { emptyStats } from './types'
import type { Game, PlayerData, Stats, Store } from './types'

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
    expect(overallScore(p, DEFAULT_SETTINGS)).toBe(76) // (87 + 67×2 + 81×2 + 76×1.5 + 75) / 7.5 = 76.27，大砲不計舉球
  })
  it('限制在 20–100，發球顆數最多加 10', () => {
    expect(dimScores(make({ attackPoint: 50, receiveError: 50, setBad: 5 }), DEFAULT_SETTINGS)).toMatchObject({
      attack: 100, receive: 20, set: 20,
    })
    expect(dimScores(make({ serveCount: 100 }), DEFAULT_SETTINGS).serve).toBe(80)
  })
  it('未舉球顯示 60，預設不計入綜合評分，可由開關改為計入', () => {
    const p = make({}, '輔舉')
    expect(dimScores(p, DEFAULT_SETTINGS).set).toBe(60)
    expect(overallScore(p, DEFAULT_SETTINGS)).toBe(77) // 502.5 / 6.5 = 77.3
    expect(overallScore(p, { ...DEFAULT_SETTINGS, excludeUnset: false })).toBe(75) // 562.5 / 7.5
  })
  it('自由球員只計接發、防守與舉球', () => {
    const p = make({ serveError: 6, blockError: 6 }, '自由')
    expect(overallScore(p, DEFAULT_SETTINGS)).toBe(95)
  })
  it('犯規不影響分數；權重全 0 不會出錯', () => {
    expect(overallScore(make({ foul: 20 }), DEFAULT_SETTINGS)).toBe(80) // 597.5 / 7.5
    const zero = { serve: 0, attack: 0, receive: 0, defense: 0, block: 0, set: 0 }
    expect(overallScore(make({}), { ...DEFAULT_SETTINGS, weights: { ...DEFAULT_SETTINGS.weights, 大砲: zero } })).toBe(75) // 450 / 6
  })
  it('同樣的數據，不同位置依權重有不同的綜合評分', () => {
    const stats = { blockPoint: 4, receiveGood: 2, receiveError: 8, defenseGood: 5, defenseError: 5 }
    // 攔網 97、接發 20、防守 50、發球 70、攻擊 65
    expect(overallScore(make(stats, '攔中'), DEFAULT_SETTINGS)).toBe(74) // (70 + 97.5 + 10 + 25 + 242.5) / 6 = 74.17
    expect(overallScore(make(stats, '大砲'), DEFAULT_SETTINGS)).toBe(55) // (70 + 130 + 40 + 75 + 97) / 7.5 = 54.9
  })
  it('發球、攻擊、攔網以每局平均計算：一局的替補與三局的先發同效率同分', () => {
    const sub = { serveCount: 3, servePoint: 1, attackPoint: 4, attackError: 1, blockPoint: 1 }
    const full = Object.fromEntries(Object.entries(sub).map(([k, n]) => [k, n * 3]))
    const team = rateTeam(
      [sub, full].map((x, i) => ({ ...make(x), sets: i ? undefined : 1, id: `${i}`, starter: true, notes: {} })),
      DEFAULT_SETTINGS,
      3,
    ).rated
    expect(team[0].scores).toEqual(team[1].scores)
    expect(team.map((t) => t.sets)).toEqual([1, 3])
    expect(team.map((t) => t.few)).toEqual([['serve', 'attack', 'block'], []])
  })
  it('有攻擊次數時以效率計分，與上場局數無關；沒記次數的比賽沿用舊公式', () => {
    const team = (...stats: Partial<Stats>[]) =>
      rateTeam(stats.map((x, i) => ({ ...make(x), sets: 1, id: `${i}`, starter: true, notes: {} })), DEFAULT_SETTINGS, 3).rated
    const [a, b, idle, few] = team(
      { attackCount: 10, attackPoint: 5, attackError: 2 },
      { attackCount: 30, attackPoint: 5, attackError: 2 },
      { foul: 1 },
      { attackCount: 2, attackPoint: 3 }, // 漏記次數，至少以 3 次計
    )
    expect([a.scores.attack, b.scores.attack, few.scores.attack]).toEqual([80, 60, 100])
    expect([a.few, few.few]).toEqual([[], ['attack']])
    expect(idle.noTouch).toEqual(['attack'])
    expect(idle.excluded).toContain('attack')
    expect(Object.values(draftNotes(a, summarize([a, b, idle]))).join()).toContain('攻擊 10 次，得 5 失 2')
    const [old] = team({ attackPoint: 5, attackError: 2 })
    expect(old.scores.attack).toBe(89) // 65 + (20 - 12) × 3
    expect(old.tracked.attack).toBe(false)
  })
  it('舊的共用權重轉成各位置權重，保留調整過的輕重；之後照使用者設定', () => {
    const load = (settings: object) => sanitize({ players: [], settings }).settings
    expect(load({}).weights).toEqual(DEFAULT_SETTINGS.weights)
    const old = load({ rev: 2, weight: { serve: 2, attack: 1, receive: 1, defense: 1, block: 1, set: 1 } })
    expect(old.weights.大砲).toMatchObject({ serve: 2, attack: 2, set: 0 })
    expect(old.weights.自由.serve).toBe(0)
    const mine = { ...old, weights: { ...old.weights, 大砲: { ...old.weights.大砲, attack: 0.3 } } }
    expect(load(mine)).toEqual(mine)
  })
})

describe('接發與防守到位率', () => {
  const S = DEFAULT_SETTINGS
  const people = (...stats: Partial<Stats>[]) =>
    stats.map((s, i) => ({ ...make(s), number: String(i + 1), id: `p${i}`, starter: true, notes: {} }))
  const day = (date: string, ...stats: Partial<Stats>[]): Game => ({
    id: date, match: { team: 'A', opponent: 'B', date, sets: 1 }, players: people(...stats),
  })
  const season = (...games: Game[]) =>
    rateSeason({ games, currentId: games[0].id, settings: S, season: { notes: {}, starters: null }, roster: emptyRoster() })

  it('依比率計分，隊友有記到位時全隊都用新公式', () => {
    const { rated } = rateTeam(people({ receiveGood: 27, receiveError: 3 }, { receiveError: 3 }, { receiveOff: 4 }), S)
    expect(rated.map((r) => r.scores.receive)).toEqual([90, 20, 50])
    expect(rated.map((r) => r.scores.defense)).toEqual([95, 95, 95]) // 防守沒有到位紀錄，沿用舊公式
  })
  it('未到位折算可調整', () => {
    const p = make({ defenseGood: 2, defenseOff: 2 })
    expect(dimScores(p, S).defense).toBe(75)
    expect(dimScores(p, { ...S, offCredit: 0 }).defense).toBe(50)
  })
  it('有記到位但沒有觸球：不計入綜合評分與全隊平均', () => {
    const team = rateTeam(people({ receiveGood: 9, receiveError: 1 }, { attackPoint: 5 }), S)
    const idle = team.rated[1]
    expect(idle.noTouch).toEqual(['receive'])
    expect(idle.overall).toBe(81) // (70 + 85×2 + 95×1.5 + 65) / 5.5 = 81.36
    expect(team.average.receive).toBe(90)
    expect(Object.values(draftNotes(idle, team)).join()).not.toContain('接發')
  })
  it('所有項目都不列入時仍有分數與評語', () => {
    const [libero, mate] = people({ foul: 1 }, { receiveGood: 1, defenseGood: 1 })
    const { rated } = rateTeam([{ ...libero, position: '自由' }, mate], { ...S, excludeUnset: true })
    expect(rated[0].overall).toBeGreaterThan(0)
    expect(draftNotes(rated[0], summarize(rated)).strength).toContain('尚無紀錄')
  })
  it('所有比賽：新場次合併比率，與舊場次依場數平均，沒觸球的場次不算', () => {
    const team = season(
      day('2026-01-01', { receiveError: 2 }), // 舊公式 79
      day('2026-01-02', { receiveGood: 9, receiveError: 1 }),
      day('2026-01-03', { receiveGood: 1, receiveError: 1 }), // 合併 10 / 12 = 83.3
      day('2026-01-04', { attackPoint: 1 }, { receiveGood: 1 }),
    )
    expect(team.rated[0].scores.receive).toBe(82) // (83 × 2 + 79) / 3 = 81.67
    expect(team.rated[0].noTouch).toEqual([])
  })
  it('接發、防守、舉球 1–4 次標示資料少，不影響分數；沒有到位紀錄的場次不標示', () => {
    const few = (s: Partial<Stats>) => rateTeam(people(s), S).rated[0].few
    expect(few({ receiveGood: 1, receiveOff: 2, receiveError: 1, defenseGood: 5, setGood: 4 })).toEqual(['receive', 'set'])
    expect(few({ receiveGood: 4, receiveError: 1, setGood: 3, setBad: 2 })).toEqual([])
    expect(few({ receiveError: 1, defenseOff: 2 })).toEqual([])
    const one = rateTeam(people({ receiveGood: 1 }), S).rated[0]
    expect(one.scores.receive).toBe(100)
    expect(draftNotes(one, summarize([one])).weakness).toContain('接發的資料還少，先不判讀')
  })
  it('所有比賽合計達 5 次就不再標示；舊場次的失誤不算入次數', () => {
    const a = day('2026-01-01', { receiveGood: 3, defenseGood: 2, setGood: 1 })
    const b = day('2026-01-02', { receiveGood: 2, defenseGood: 1, setGood: 1 })
    const old = day('2026-01-03', { receiveError: 9, defenseError: 9 })
    const [r] = season(a, b, old).rated
    expect(r.few).toEqual(['defense', 'set'])
    expect(r.history!.map((h) => h.few)).toEqual([[], ['receive', 'defense', 'set'], ['receive', 'defense', 'set']])
  })
  it('舊設定轉為不計入未舉球者一次，之後保留使用者的選擇', () => {
    const load = (settings: object) => sanitize({ players: [], settings }).settings
    const migrated = load({ excludeUnset: false, offCredit: 40 })
    expect(migrated).toMatchObject({ excludeUnset: true, offCredit: 40 })
    expect(load({ ...migrated, excludeUnset: false }).excludeUnset).toBe(false)
  })
  it('所有比賽都沒有觸球時標示無紀錄', () => {
    const team = season(day('2026-01-01', { attackPoint: 1 }, { receiveGood: 4 }))
    expect(team.rated[0].noTouch).toEqual(['receive'])
    expect(team.average.receive).toBe(100)
  })
  it('舊資料與舊 CSV 沒有到位欄仍可讀，分數不變', () => {
    const old = { number: '1', name: 'A', position: '大砲', stats: { receiveError: 1, receiveOff: 2 } }
    const { players, settings } = sanitize({ players: [old], settings: {} })
    expect(settings.offCredit).toBe(50)
    expect(rateTeam(players, settings).rated[0].scores.receive).toBe(81)
    const csv = '背號,姓名,位置,發球顆數,發球得分,發球失分,攻擊得分,攻擊失分,接發失分,接發未到位,防守失分,防守未到位,攔網得分,攔網失分,舉球到位,舉球沒到位,犯規失分\n1,A,大砲,0,0,0,0,0,1,2,0,0,0,0,0,0,0'
    const r = parseCsv(csv)
    expect(r.errors).toEqual([])
    expect(r.players[0].stats).toMatchObject({ receiveError: 1, receiveGood: 0 })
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
  it('上場局數：一局一列時依有紀錄的列數，也可直接填寫', () => {
    expect(parseCsv(templateCsv()).players.map((p) => p.sets)).toEqual([2, 1])
    const one = toCsv([make({ foul: 3 })])
    expect(parseCsv(one).players[0].sets).toBeUndefined()
    const filled = { ...make({ foul: 3 }), sets: 2 }
    expect(parseCsv(toCsv([filled])).players).toEqual([filled])
    expect(parseCsv(one.replace('大砲,,', '大砲,x,')).errors[0]).toContain('上場局數')
  })
  it('拒絕錯誤數值與缺欄位', () => {
    expect(parseCsv(templateCsv().replace('舉球,,5', '舉球,,-5')).errors[0]).toContain('發球顆數')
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
    const team = rateTeam(players, settings)
    const attacker = team.rated.find((r) => r.player.number === '5')!
    expect(Object.values(draftNotes(attacker, team)).join()).not.toContain('舉球（')
  })
  it('評語和全隊平均比較，差 5 分以上才列入，資料少與無人可比的不下結論', () => {
    const people = [
      { attackCount: 40, attackPoint: 20, attackError: 4, receiveGood: 10, receiveError: 10, setGood: 18, setBad: 2 },
      { attackCount: 40, attackPoint: 8, attackError: 4, receiveGood: 19, receiveError: 1 },
      { attackCount: 40, attackPoint: 14, attackError: 4, receiveGood: 15, receiveError: 5, blockPoint: 1 },
    ].map((x, i) => ({ ...make(x, '輔舉'), id: `${i}`, number: `${i}`, starter: true, notes: {} }))
    // 攻擊 90、60、75（平均 75）；接發 50、95、75（平均 73）；只有一人舉球 90
    const team = rateTeam(people, DEFAULT_SETTINGS)
    expect(team.average).toMatchObject({ attack: 75, receive: 73, set: 90, block: 73 })
    const [a, b, c] = team.rated.map((r) => draftNotes(r, team))
    expect(a.strength).toContain('攻擊 90 分，比全隊平均高 15 分')
    expect(a.strength).toContain('舉球 90 分（舉球到位 18、沒到位 2），隊上沒有其他人的紀錄可比較')
    expect(a.weakness).toContain('接發 50 分，比全隊平均低 23 分')
    expect(a.training).toContain('接發')
    expect(b.weakness).toContain('攻擊 60 分，比全隊平均低 15 分')
    expect(c.strength).toContain('沒有明顯高於全隊平均的項目')
    expect(c.weakness).toContain('沒有明顯低於全隊平均的項目')
    expect(Object.values(b).join()).not.toContain('攔網')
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

describe('比賽紀錄', () => {
  const mem = new Map<string, string>()
  beforeEach(() => {
    mem.clear()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
    })
    vi.stubGlobal('window', new EventTarget())
  })
  it('備份提醒：只算有數據又沒備份的比賽，改過就再提醒', () => {
    const s = loadStore()
    expect(pendingBackup(s)).toEqual({ games: 0, season: false }) // 內建範例
    s.games[0].players[0].stats.foul++
    s.games.push(nextGame(s.games[0])) // 還沒有數據
    expect(pendingBackup(s).games).toBe(1)
    expect(lastBackup()).toBeUndefined()
    markBackedUp(s)
    expect(pendingBackup(s).games).toBe(0)
    expect(lastBackup()).toBeTruthy()
    // 重新載入後鍵的順序不同，沒改過就不提醒
    expect(pendingBackup(parseBackup(toBackup(s))!).games).toBe(0)
    markChanged(s.games[0].id) // 新增記分表原檔
    expect(pendingBackup(s).games).toBe(1)
    markRestored(s.games)
    expect(pendingBackup(s).games).toBe(0)
    s.games[1].players[0].stats.setGood = 1
    s.season.notes = { k: { strength: '整季' } }
    expect(pendingBackup(s)).toEqual({ games: 1, season: true })
    markBackedUp(s)
    expect(pendingBackup(removeGame(s, s.games[1].id))).toEqual({ games: 0, season: false })
    expect(digest({ a: 1, b: { c: 0 } })).toBe(digest({ b: {}, a: 1, d: undefined }))
    expect(digest({ a: 1 })).not.toBe(digest({ a: 2 }))
  })
  it('依日期分學期，上下學期屬於同一學年度', () => {
    const label = (d: string) => semesterOf(d).label
    expect(['2026-09-01', '2026-12-31', '2027-02-01', '2027-06-30'].map(label)).toEqual([
      '115 學年度 上學期', '115 學年度 上學期', '115 學年度 下學期', '115 學年度 下學期',
    ])
    expect(['2027-01-10', '2027-07-01', '2027-08-31', '2027-09-01'].map(label)).toEqual([
      '115 學年度 寒假', '115 學年度 暑假', '115 學年度 暑假', '116 學年度 上學期',
    ])
    expect(semesterOf('2026-02-28')).toMatchObject({ label: '114 學年度 下學期', period: '2026 年 2～6 月' })
    expect(label('')).toBe('未填日期')
    const groups = groupBySemester(['2026-12-20', '2026-10-01', '2026-03-01', ''], (d) => d)
    expect(groups.map((g) => [g.semester.key, g.items.length])).toEqual([['115-上學期', 2], ['114-下學期', 1], ['none', 1]])
  })
  it('舊版單場資料會轉成第一場，且原資料保留', () => {
    const old = sampleState()
    old.match.opponent = '舊對手'
    old.players[0].notes = { strength: '舊評語' }
    old.settings.base.serve = 80
    const text = JSON.stringify(old)
    mem.set('volleyball-stats-card:v1', text)
    const store = loadStore()
    expect(store.games).toHaveLength(1)
    expect(store.games[0]).toMatchObject({ match: old.match, players: old.players })
    expect(store.settings).toEqual(old.settings)
    expect(mem.get('volleyball-stats-card:v1')).toBe(text)
  })
  it('損毀的紀錄會另外留存', () => {
    mem.set(KEY, '{壞掉')
    expect(loadStore().games).toHaveLength(1)
    expect(mem.get(`${KEY}:damaged`)).toBe('{壞掉')
  })
  it('新比賽沿用名單、數據歸零，不影響原比賽', () => {
    const game = loadStore().games[0]
    const before = structuredClone(game)
    const next = nextGame(game)
    expect(next.id).not.toBe(game.id)
    expect(next.players.map((p) => p.name)).toEqual(game.players.map((p) => p.name))
    expect(next.players.every((p) => Object.values(p.stats).every((n) => n === 0))).toBe(true)
    expect(game).toEqual(before)
  })
  it('備份可完整還原，重複還原不會產生重複比賽', () => {
    const store = loadStore()
    store.games[0].players[0].notes = { strength: '評語' }
    const backup = parseBackup(toBackup(store))!
    expect(backup).toEqual(store)
    const other = loadStore()
    const merged = mergeBackup(other, backup)
    expect(merged.games).toHaveLength(2)
    expect(mergeBackup(merged, backup)).toEqual(merged)
    expect(parseBackup('{"games":[]}')).toBeNull()
  })
  it('刪除目前比賽會切到其他場；刪到最後仍有一場空白', () => {
    const store = loadStore()
    const next = nextGame(store.games[0])
    const two = { ...store, games: [...store.games, next], currentId: next.id }
    const one = removeGame(two, next.id)
    expect(one.currentId).toBe(store.games[0].id)
    const blank = removeGame(one, one.currentId)
    expect(blank.games).toHaveLength(1)
    expect(blank.currentId).toBe(blank.games[0].id)
    expect(blank.games[0].players[0].stats.serveCount).toBe(0)
  })
})

describe('所有比賽', () => {
  const game = (date: string, stats: Partial<Stats>, name = '測試'): Game => ({
    id: date,
    match: { team: 'A', opponent: 'B', date, sets: 2 },
    players: [{ ...make(stats), name, id: date, starter: true, notes: {} }],
  })
  const store = (...games: Game[]): Store => ({
    games,
    currentId: games[0].id,
    settings: DEFAULT_SETTINGS,
    season: { notes: {}, starters: null },
    roster: emptyRoster(),
  })

  it('能力分數以每局平均計算，不會因場次累積頂到 100', () => {
    const games = Array.from({ length: 10 }, (_, i) => game(`2026-01-${10 + i}`, { attackPoint: 5, attackError: 2 }))
    const [r] = rateSeason(store(...games)).rated
    expect(r.scores.attack).toBe(77) // 每場 2 局：65 + (20 - 12) × 3 / 2
    expect(r.player.stats.attackPoint).toBe(50)
    expect(r.history).toHaveLength(10)
  })
  it('舉球用全部場次的到位率，沒舉球的場次不影響', () => {
    const [r] = rateSeason(
      store(
        game('2026-01-01', { setGood: 9, setBad: 1 }),
        game('2026-01-02', { setGood: 1, setBad: 1 }),
        game('2026-01-03', { attackPoint: 1 }),
      ),
    ).rated
    expect(r.scores.set).toBe(83) // 10 / 12
  })
  it('整列為 0 視為未出賽，不拉高平均也不計場次', () => {
    const s = store(game('2026-01-01', { receiveError: 2 }), game('2026-01-02', {}))
    const view = buildView(s, 'all')
    expect(view.rating.rated[0].history).toHaveLength(1)
    expect(view.rating.rated[0].scores.receive).toBe(79)
    expect(view.basis).toBe('1 場，共 2 局')
    expect(rateTeam(s.games[1].players, DEFAULT_SETTINGS).rated).toHaveLength(0)
  })
  it('只有一場時，所有比賽與單場分數相同', () => {
    const { players, match, settings } = sampleState()
    const s: Store = { ...store({ id: 'g', match, players }), settings }
    const pick = (scope: 'game' | 'all') =>
      buildView(s, scope).rating.rated.map((r) => [r.player.number, r.scores, r.overall])
    expect(pick('all')).toEqual(pick('game'))
  })
  it('所有比賽依上場局數加權，超過 3 場才另算近況', () => {
    const at = (day: number, stats: Partial<Stats>, sets?: number): Game => {
      const g = game(`2026-01-0${day}`, stats)
      return { ...g, players: g.players.map((p) => ({ ...p, sets })) }
    }
    const three = [at(1, { attackPoint: 2 }), at(2, { attackPoint: 1 }, 1), at(3, { attackPoint: 2 })]
    const [r] = rateSeason(store(...three)).rated
    expect([r.sets, r.scores.attack]).toEqual([5, 77]) // 5 分 / 5 局 × 3 × 4
    expect(r.history!.map((h) => h.sets)).toEqual([2, 1, 2])
    expect(r.recent).toBeUndefined()
    expect(enoughData(r)).toBe(true)
    const [s] = rateSeason(store(at(4, { attackPoint: 8 }), ...three)).rated
    expect(s.recent!.history!.map((h) => h.game.match.date)).toEqual(['2026-01-04', '2026-01-03', '2026-01-02'])
    expect(s.recent!.scores.attack).toBe(91) // 11 分 / 5 局 × 3 × 4 = 26.4
    expect(enoughData(rateSeason(store(three[0], three[1])).rated[0])).toBe(false)
  })
  it('攻擊：有記次數的場次合併計算效率，再與舊場次依場數平均', () => {
    const [r] = rateSeason(
      store(
        game('2026-01-01', { attackPoint: 2 }), // 65 + 8 × 1.5 = 77
        game('2026-01-02', { attackCount: 10, attackPoint: 5, attackError: 2 }),
        game('2026-01-03', { attackCount: 30, attackPoint: 5, attackError: 2 }), // 合併 6 / 40 = 15% → 65
      ),
    ).rated
    expect(r.scores.attack).toBe(69) // (65 × 2 + 77) / 3
  })
  it('團隊數據：得分與失誤合計，比率只計有記總次數的場次', () => {
    const a = game('2026-01-01', {
      attackCount: 20, attackPoint: 10, attackError: 4, blockPoint: 2, servePoint: 3, serveError: 1,
      receiveGood: 6, receiveOff: 2, receiveError: 2, setBad: 5, foul: 1,
    })
    a.players.push({ ...a.players[0], id: 'x', number: '2', name: '隊友', sets: 1, stats: { ...emptyStats(), attackCount: 5, attackPoint: 1 } })
    const old = game('2026-01-02', { attackPoint: 8, receiveError: 9 }) // 沒記次數，只計得分與失誤
    const one = boxScore([a])
    expect(one.players[0]).toMatchObject({ points: 15, errorTotal: 8, sets: 2, attackRate: { hit: 10, of: 20 }, attackEfficiency: { hit: 6, of: 20 }, receiveRate: { hit: 6, of: 10 } })
    expect(one.players[1]).toMatchObject({ points: 1, sets: 1, receiveRate: null })
    expect(one.team).toMatchObject({ points: 16, attack: 11, block: 2, serve: 3, sets: 2, attackRate: { hit: 11, of: 25 } })
    const both = boxScore([old, a, game('2026-01-03', {})])
    expect(both.team).toMatchObject({ points: 24, errorTotal: 17, games: 2, sets: 4, attackRate: { hit: 11, of: 25 }, receiveRate: { hit: 6, of: 10 } })
    expect(both.players).toHaveLength(2)
    expect(boxScore([old]).team.attackRate).toBeNull()
    expect([percent(null), percent({ hit: 11, of: 30 }), percent({ hit: -1, of: 5 })]).toEqual(['－', '37%', '-20%'])
  })
  it('比率排名：不到 20 次的排在足夠的後面，沒有紀錄的不給名次', () => {
    const g = game('2026-01-01', {})
    const add = (name: string, attackCount: number, attackPoint: number) => ({
      ...g.players[0], id: name, name, stats: { ...emptyStats(), attackCount, attackPoint, foul: 1 },
    })
    g.players = [add('一球', 1, 1), add('甲', 20, 6), add('乙', 40, 20), add('丙', 19, 9), add('無', 0, 0)]
    const { players } = boxScore([g])
    expect(rankBy(players, (l) => l.attackRate).map((x) => [x.line.name, x.rank])).toEqual([
      ['乙', 1], ['甲', 2], ['一球', 3], ['丙', 4], ['無', null],
    ])
    expect(players.map((l) => isFew(l.attackRate))).toEqual([true, false, false, true, false])
    // 發球失誤率越低越前面；沒發過球的不給名次
    const h = game('2026-01-02', {})
    const serve = (name: string, serveCount: number, serveError: number) => ({
      ...h.players[0], id: name, name, stats: { ...emptyStats(), serveCount, serveError, foul: 1 },
    })
    h.players = [serve('穩', 20, 1), serve('險', 20, 5), serve('少', 3, 0), serve('漏記', 0, 2), serve('無', 0, 0)]
    const lines = boxScore([h]).players
    expect(lines[3].serveErrorRate).toEqual({ hit: 2, of: 2 })
    expect(rankBy(lines, (l) => l.serveErrorRate, true).map((x) => [x.line.name, x.rank])).toEqual([
      ['穩', 1], ['險', 2], ['少', 3], ['漏記', 4], ['無', null],
    ])
    expect(rankBy(players, (l) => l.errorTotal).map((x) => x.rank)).toEqual([1, 1, 1, 1, 1])
  })
  describe('球員名單', () => {
    // 王小美換過背號；學妹接了 #12；小美是王小美的另一種寫法
    const p = (number: string, name: string, stats: Partial<Stats> = { foul: 1 }) => ({
      ...game('x', stats).players[0], id: `${number}${name}`, number, name,
    })
    const day = (date: string, ...players: Game['players']): Game => ({ ...game(date, {}), players })
    const make3 = () =>
      store(
        day('2026-03-01', p('12', '小美'), p('5', '學姊', { attackPoint: 9 })),
        day('2026-05-01', p('12', '王小美', { attackPoint: 2 }), p('5', '學姊')),
        day('2026-10-01', p('7', '王小美', { attackPoint: 4 }), p('12', '學妹')),
      )
    const keys = (s: Store) => Object.fromEntries(rosterList(newestFirst(s.games), s.roster, hasRecord).map((r) => [r.name, r]))

    it('換背號仍是同一人，接用舊背號的學妹不會混在一起', () => {
      const s = make3()
      const list = keys(s)
      expect(list['王小美']).toMatchObject({ number: '7', oldNumbers: ['12'] })
      expect(list['王小美'].games).toHaveLength(2)
      expect(list['學妹'].games).toHaveLength(1)
      const r = rateSeason(s).rated.find((x) => x.player.name === '王小美')!
      expect([r.player.number, r.player.stats.attackPoint, r.history!.length]).toEqual(['7', 6, 2])
    })
    it('畢業後不列入所有比賽與新名單，單場不變；可改回或包含', () => {
      const s = make3()
      const before = buildView(s, 'all').rating.rated.length
      s.roster.graduated = [keys(s)['學姊'].key]
      const names = (v: ReturnType<typeof buildView>) => v.rating.rated.map((r) => r.player.name)
      expect(names(buildView(s, 'all'))).not.toContain('學姊')
      expect(names(buildView(s, 'all', true))).toHaveLength(before)
      const stats = (v: ReturnType<typeof buildView>) => boxScore(v.games, v.identity, v.includes).team.attack
      expect([stats(buildView(s, 'all')), stats(buildView(s, 'all', true))]).toEqual([6, 15])
      expect(names(buildView({ ...s, currentId: '2026-03-01' }, 'game'))).toContain('學姊')
      // 從舊比賽開新比賽：畢業生不帶入，背號用最近的
      const next = nextGame(s.games[1], rosterList(newestFirst(s.games), s.roster, hasRecord), identify(s.games, s.roster))
      expect(next.players.map((x) => [x.number, x.name])).toEqual([['7', '王小美']])
      expect(parseBackup(toBackup(s))).toEqual(s)
    })
    it('合併不同寫法，可再分開；同一場出現的兩人不能合併', () => {
      const s = make3()
      const list = keys(s)
      expect(canMerge(list['小美'], list['王小美'])).toBe(true)
      expect(canMerge(list['學妹'], list['王小美'])).toBe(false)
      s.roster.merged = { [list['小美'].key]: list['王小美'].key }
      const one = keys(s)['王小美']
      expect(one.games).toHaveLength(3)
      expect(one.aliases.map((a) => a.label)).toEqual(['#12 小美'])
      expect(rateSeason(s).rated.map((r) => r.player.name).sort()).toEqual(['學妹', '學姊', '王小美'].sort())
      s.roster.merged = { a: 'b', b: 'a' } // 循環不會卡住
      expect(keys(s)['小美'].games).toHaveLength(1)
    })
    it('同一場同名同姓改用背號分辨；沒有姓名時用背號', () => {
      const s = store(day('2026-01-01', p('1', '陳'), p('2', '陳'), p('3', '')), day('2026-01-02', p('1', '陳'), p('3', '')))
      expect([...repeatedNames(s.games)]).toEqual(['陳'])
      expect(rosterList(newestFirst(s.games), s.roster, hasRecord).map((r) => [r.number, r.games.length])).toEqual([['1', 2], ['2', 1], ['3', 2]])
    })
    it('舊版以背號＋姓名保存的評語與先發會轉換；還原備份不蓋掉這台的標記', () => {
      const s = make3()
      const raw = { ...s, roster: undefined, season: { notes: { '12\u0000王小美': { strength: '好' } }, starters: ['12\u0000王小美', '7\u0000王小美'] } }
      const read = parseBackup(JSON.stringify({ app: 'volleyball-stats-card', ...raw }))!
      const key = keys(s)['王小美'].key
      expect(read.season).toEqual({ notes: { [key]: { strength: '好' } }, starters: [key] })
      expect(rateSeason(read).rated.find((r) => r.player.name === '王小美')!.player.notes).toEqual({ strength: '好' })
      const old = make3()
      old.roster.graduated = [key]
      expect(mergeBackup(s, old).roster.graduated).toEqual([])
      expect(mergeBackup(store(day('2025-01-01', p('9', '別人'))), old).roster.graduated).toEqual([key])
    })
    it('生涯紀錄由舊到新，不含當天狀態', () => {
      const s = make3()
      s.games[2].players[0].condition = { level: 'bad', parts: ['arm'] }
      const v = buildView(s, 'all', true)
      const r = v.rating.rated.find((x) => x.player.name === '王小美')!
      const lines = careerCsv(r, keys(s)['王小美'].key, v.identity).trim().split('\r\n')
      expect(lines).toHaveLength(3)
      expect(lines[1]).toContain('2026-05-01,B,114 學年度 下學期,12')
      expect(lines[2]).toContain('2026-10-01,B,115 學年度 上學期,7')
      expect(lines.join()).not.toMatch(/不舒服|狀態/)
    })
  })
  it('上場局數隨備份保存，開新比賽清空，不超過該場局數', () => {
    const s = store(game('2026-01-01', { foul: 1 }))
    s.games[0].players[0].sets = 1
    expect(parseBackup(toBackup(s))).toEqual(s)
    expect(nextGame(s.games[0]).players[0]).not.toHaveProperty('sets')
    s.games[0].players[0].sets = 9
    expect(rateSeason(s).rated[0].sets).toBe(2)
  })
  it('當天狀態不影響分數，另外算出只計狀態正常場次的平均', () => {
    const well = game('2026-01-01', { attackPoint: 5, receiveGood: 9, receiveError: 1 })
    const sick = game('2026-01-02', { attackError: 5, receiveGood: 1, receiveError: 1 })
    const [plain] = rateSeason(store(well, sick)).rated
    expect(plain.normal).toBeUndefined()
    const mark = (g: Game): Game => ({
      ...g, players: g.players.map((p) => ({ ...p, condition: { level: 'mild', parts: ['arm'] } })),
    })
    const [r] = rateSeason(store(well, mark(sick))).rated
    expect([r.scores, r.overall]).toEqual([plain.scores, plain.overall])
    const [only] = rateSeason(store(well)).rated
    expect([r.normal!.scores, r.normal!.overall, r.normal!.history!.length]).toEqual([only.scores, only.overall, 1])
    expect(r.history!.map((h) => h.condition?.level)).toEqual(['mild', undefined])
    expect(rateSeason(store(mark(sick))).rated[0].normal).toBeNull()
    expect(rateTeam(mark(sick).players, DEFAULT_SETTINGS).rated[0].overall).toBe(
      rateTeam(sick.players, DEFAULT_SETTINGS).rated[0].overall,
    )
  })
  it('當天狀態隨備份保存、開新比賽清空、不寫入 CSV 與自動評語', () => {
    const s = store(game('2026-01-01', { foul: 1 }))
    s.games[0].players[0].condition = { level: 'bad', parts: ['leg', 'other'] }
    expect(parseBackup(toBackup(s))).toEqual(s)
    expect(nextGame(s.games[0]).players[0]).not.toHaveProperty('condition')
    expect(toCsv(s.games[0].players)).not.toMatch(/不舒服|狀態/)
    expect(Object.values(draftNotes(buildView(s, 'game').rating.rated[0], buildView(s, 'game').rating)).join()).not.toMatch(/不舒服|狀態/)
    expect(cleanCondition({ level: 'x' })).toBeUndefined()
    expect(cleanCondition({ level: 'mild', parts: ['arm', 'zzz'] })).toEqual({ level: 'mild', parts: ['arm'] })
  })
  it('不適部位對應可能受影響的項目', () => {
    const c = (parts: ('head' | 'arm' | 'belly' | 'back' | 'other')[]) => ({ condition: { level: 'mild' as const, parts } })
    expect(conditionText(c(['arm', 'back']).condition)).toBe('有點不舒服（手、腰背）')
    expect(conditionHint(c(['arm']), ['serve', 'block'])).toContain('攻擊、舉球可能受影響')
    expect(conditionHint(c(['head']), [])).toContain('接發、防守、舉球可能受影響')
    expect(conditionHint(c(['belly']), [])).toContain('發球、攻擊、防守、攔網可能受影響')
    expect(cleanCondition({ level: 'mild', parts: ['belly', 'head'] })!.parts).toEqual(['head', 'belly'])
    expect(conditionHint(c(['other']), [])).not.toContain('可能受影響')
    expect(conditionHint({}, [])).toBe('')
  })
  it('同背號不同姓名會提醒', () => {
    const { rated } = rateSeason(
      store(game('2026-01-01', { foul: 1 }, '王小美'), game('2026-01-02', { foul: 1 }, '王曉美')),
    )
    expect(rated).toHaveLength(2)
    expect(nameConflicts(rated)).toHaveLength(1)
  })
  it('所有比賽的評語會隨備份保存；沒有此欄位的舊備份仍可讀', () => {
    const s = store(game('2026-01-01', { foul: 1 }))
    s.season = { notes: { k: { strength: '整季評語' } }, starters: ['k'] }
    expect(parseBackup(toBackup(s))).toEqual(s)
    const { season: _, ...old } = s
    const restored = parseBackup(JSON.stringify({ app: 'volleyball-stats-card', ...old }))!
    expect(restored.season).toEqual({ notes: {}, starters: null })
    expect(mergeBackup(s, restored).season).toEqual(s.season)
  })
})

describe('手寫記分表', () => {
  const COLS = LAYOUTS.v2.cols
  const table: SetTable = { set: 1, page: 1, titleY: 515.2, scale: 1, layout: LAYOUTS.v2 }
  // 第 row 列、第 col 欄（0 為背號）中央附近寫 n 劃
  const marks = (row: number, col: number, n: number, k = 1): Stroke[] =>
    Array.from({ length: n }, (_, i) => {
      const x = ((COLS[col] + COLS[col + 1]) / 2 - 5) * k
      const y = (486.2 - row * 17.4 - 5 - i) * k
      return [[x, y], [x + 10 * k, y + 0.5 * k]]
    })

  it('依位置計算每格筆畫數，表格外的筆跡不計', () => {
    const rows = countTally(
      [...marks(0, 0, 2), ...marks(0, 1, 5), ...marks(0, 14, 1), ...marks(9, 6, 7), ...marks(12, 3, 4), [[750, 480], [760, 480]]],
      table,
    )
    expect(rows.map((r) => r.row)).toEqual([0, 9])
    expect(rows[0].counts).toEqual([5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1])
    expect(rows[1].counts[5]).toBe(7)
    expect(rows.flatMap((r) => r.suspect)).not.toContain(true)
  })
  it.each(['v3', 'v4'] as const)('%s 每一欄對應到正確的數據', (v) => {
    const { cols, fields } = LAYOUTS[v]
    expect(cols).toHaveLength(fields.length + 2)
    expect(LAYOUTS.v2.cols).toHaveLength(LAYOUTS.v2.fields.length + 2)
    const strokes = fields.flatMap((_, i): Stroke[] =>
      Array.from({ length: i + 1 }, () => [[cols[i + 1] + 8, 478], [cols[i + 1] + 18, 478]]),
    )
    const [row] = countTally(strokes, { ...table, layout: LAYOUTS[v] })
    expect(row.counts).toEqual(fields.map((_, i) => i + 1))
    expect(new Set(fields).size).toBe(16)
    expect(fields.slice(5, 11)).toEqual(
      v === 'v3'
        ? ['receiveError', 'receiveOff', 'receiveGood', 'defenseError', 'defenseOff', 'defenseGood']
        : ['receiveGood', 'receiveError', 'receiveOff', 'defenseGood', 'defenseError', 'defenseOff'],
    )
  })
  it('三種新表的欄位合起來完整、不重疊，每欄對應正確', () => {
    const { all, a, b } = LAYOUTS
    for (const layout of [all, a, b]) {
      const { cols, fields } = layout
      expect(cols).toHaveLength(fields.length + 2)
      const strokes = fields.flatMap((_, i): Stroke[] =>
        Array.from({ length: i + 1 }, () => [[cols[i + 1] + 8, 478], [cols[i + 1] + 18, 478]]),
      )
      expect(countTally(strokes, { ...table, layout })[0].counts).toEqual(fields.map((_, i) => i + 1))
    }
    expect([...a.fields, ...b.fields].sort()).toEqual([...all.fields].sort())
    expect(a.fields).toEqual([
      'serveCount', 'servePoint', 'serveError', 'attackCount', 'attackPoint', 'attackError', 'blockPoint', 'blockError', 'foul',
    ])
    expect(LAYOUTS.v4.fields).not.toContain('attackCount')
  })
  it('依表頭分辨整合版、A、B；定稿前的草稿不硬讀', () => {
    const at = (text: string, x: number) => {
      const xs = Array.from(text, () => 0)
      xs[text.indexOf('攻擊次數')] = x
      return xs
    }
    const all = '顆數 攻擊次數 得分 接發 到位 未到位 防守 到位 未到位 舉球 到位 沒到位'
    expect(detectLayout(all, at(all, 184))).toBe(LAYOUTS.all)
    expect(detectLayout(all, at(all, 257))).toBeNull()
    const a = '顆數 攻擊次數 得分 失分 攔網'
    expect(detectLayout(a, at(a, 320))).toBe(LAYOUTS.a)
    expect(detectLayout(a, at(a, 480))).toBeNull()
    expect(detectLayout('顆數 得分 失分 未得分 攔網', [])).toBeNull()
    const b = '接發 到位 失分 未到位 防守 到位 失分 未到位 舉球 到位 沒到位 主要攻擊落點與發球特性'
    expect(detectLayout(b, [])).toBe(LAYOUTS.b)
  })
  it('依表頭分辨 v2 與新版', () => {
    const v2 = '顆數 接發 防守 失分 未到位 失分 未到位 到位 沒到位'
    expect(detectLayout(v2 + v2, [])).toBe(LAYOUTS.v2)
    expect(detectLayout('', [])).toBe(LAYOUTS.v2)
    // 文字先後相同，只有「未到位」印的位置不同
    const text = '顆數 接發 失分 未到位 到位 防守 失分 未 到位 到位 舉球 到位 沒到位'
    const at = (receive: number, defense: number) => {
      const xs = Array.from(text, () => 0)
      xs[text.indexOf('未')] = receive
      xs[text.lastIndexOf('未')] = defense
      return xs
    }
    expect(detectLayout(text, at(309, 444))).toBe(LAYOUTS.v3)
    expect(detectLayout(text, at(364, 499))).toBe(LAYOUTS.v4)
    expect(detectLayout(text + text, [...at(309, 444), ...at(309, 444)])).toBe(LAYOUTS.v3)
  })
  it('整頁縮放後仍能對齊', () => {
    const k = 0.7
    expect(countTally(marks(3, 12, 4, k), { ...table, titleY: 515.2 * k, scale: k })[0]).toMatchObject({ row: 3 })
    expect(countTally(marks(3, 12, 4, k), { ...table, titleY: 515.2 * k, scale: k })[0].counts[11]).toBe(4)
  })
  it('連筆與跨格的筆畫會標示待核對', () => {
    const zigzag: Stroke = [[85, 480], [95, 480], [85, 474], [95, 474]]
    expect(isBent(zigzag)).toBe(true)
    expect(countTally([zigzag], table)[0].suspect[0]).toBe(true)
    expect(countTally([[[100, 478], [116, 478]]], table)[0].suspect[0]).toBe(true)
  })
  it('誤觸的小點不計；單獨的小點另外提醒', () => {
    const line: Stroke = [[85, 480], [85, 474]]
    const count = (dot: Stroke, k = 1) => {
      const strokes = [line, dot].map((s) => s.map(([x, y]): [number, number] => [x * k, y * k]))
      const [r] = countTally(strokes, { ...table, titleY: 515.2 * k, scale: k })
      return [r.counts[0], r.suspect[0]]
    }
    expect(count([[85.2, 480.1], [85, 480.4]])).toEqual([1, false])
    expect(count([[85.4, 477], [85.4, 477.2]])).toEqual([1, false]) // 貼在筆畫中段
    expect(count([[85.2, 480.1], [85, 480.4]], 0.5)).toEqual([1, false])
    expect(count([[95, 477], [95, 477.3]])).toEqual([1, false])
    expect(countIgnored([line, [[85.2, 480.1], [85, 480.4]], [[95, 477], [95, 477.3]]], table)).toEqual({ dots: 1, scribbles: 0 })
    expect(count([[85.5, 477], [88.5, 477]])).toEqual([2, false]) // 正常的短筆畫
  })
  it('跨越數列的塗鴉不計入，並回報數量', () => {
    const scribbles: Stroke[] = [[[300, 480], [320, 400]], [[250, 440], [380, 441]]]
    expect(countTally([...marks(2, 3, 4), ...scribbles], table)).toMatchObject([{ row: 2, counts: { 2: 4 } }])
    expect(countIgnored([...marks(2, 3, 4), ...scribbles, [[750, 480], [760, 380]]], table)).toEqual({ dots: 0, scribbles: 2 })
  })
  it('存成填色外框的筆跡可還原成一劃', () => {
    const box = (x: number, y: number, w: number, h: number): Stroke => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]
    // 由許多小段連成的橫劃：一條外框路徑只算一筆，不會被當成連筆
    const chain = outlineToStroke(Array.from({ length: 8 }, (_, i) => box(80 + i * 2, 478, 4, 2)))
    expect([chain[0][0], chain[chain.length - 1][0]]).toEqual([80, 98]) // 頭尾不被截短
    expect(isBent(chain)).toBe(false)
    expect(countTally([chain], table)[0].counts[0]).toBe(1)
    const [a, b] = outlineToStroke([box(80, 478, 12, 2)]) // 只有一段的快速短劃，扣掉筆寬
    expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeCloseTo(10.2, 0)
    const dot = outlineToStroke([box(80, 478, 1.4, 1.4)])
    expect(countTally([dot], table)).toEqual([])
  })
  it('備份含原檔，還原後位元組相同', () => {
    const data = Uint8Array.from({ length: 70000 }, (_, i) => i % 256).buffer
    const store = loadStore()
    const text = toBackup(store, { g: { name: 'a.pdf', type: 'application/pdf', base64: toBase64(data) } })
    expect(parseBackup(text)).toEqual(store)
    const a = { name: 'a.pdf', type: 'application/pdf', data }
    expect(parseSheets(text)).toEqual([['g', [a]]]) // 較早的備份每場一份
    const b = { name: 'b.pdf', type: 'application/pdf', data: new Uint8Array([1, 2]).buffer }
    const both = [a, b].map((x) => ({ name: x.name, type: x.type, base64: toBase64(x.data) }))
    expect(parseSheets(toBackup(store, { g: both }))).toEqual([['g', [a, b]]])
    expect(mergeSheets([a], [b, { ...a, name: '改名.pdf' }])).toEqual([a, b]) // 內容相同不重複，其餘保留
    expect(mergeSheets([a], [{ ...b, name: 'a.pdf' }])).toHaveLength(2) // 同名但內容不同也要保留
    expect(parseSheets(toBackup(store))).toEqual([])
    expect(parseSheets('{"sheets":{"g":{"type":"text/html","base64":""}}}')).toEqual([])
  })
})
