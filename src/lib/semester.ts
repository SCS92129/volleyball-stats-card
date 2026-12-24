export interface Semester {
  key: string
  label: string
  /** 涵蓋的年月，未填日期時為空 */
  period: string
}

/**
 * 依比賽日期（YYYY-MM-DD）分學期：9～12 月為上學期，隔年 2～6 月為同一學年度的下學期。
 * 學年度為民國年，例如 2026 年 9 月到 2027 年 8 月是 115 學年度。1 月與 7～8 月不屬於學期，列為寒、暑假。
 */
export function semesterOf(date: string): Semester {
  const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(date)
  if (!m) return { key: 'none', label: '未填日期', period: '' }
  const [year, month] = [Number(m[1]), Number(m[2])]
  const school = (month >= 9 ? year : year - 1) - 1911
  const [name, months] =
    month >= 9 ? ['上學期', '9～12 月'] : month === 1 ? ['寒假', '1 月'] : month <= 6 ? ['下學期', '2～6 月'] : ['暑假', '7～8 月']
  return { key: `${school}-${name}`, label: `${school} 學年度 ${name}`, period: `${year} 年 ${months}` }
}

/** 保持原本順序，把同一學期的放在一起 */
export function groupBySemester<T>(items: T[], date: (item: T) => string): { semester: Semester; items: T[] }[] {
  const groups = new Map<string, { semester: Semester; items: T[] }>()
  for (const item of items) {
    const semester = semesterOf(date(item))
    const group = groups.get(semester.key)
    if (group) group.items.push(item)
    else groups.set(semester.key, { semester, items: [item] })
  }
  return [...groups.values()]
}
