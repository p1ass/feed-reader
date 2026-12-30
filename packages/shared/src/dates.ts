const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')
const MONTH = `(${MONTHS.join('|')})[a-z]*\\.?`

const DATES: readonly {
  pattern: RegExp
  read: (m: string[]) => [year: string, month: number, day: string]
}[] = [
  {
    pattern: /\b(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/,
    read: ([, y = '', m = '', d = '']) => [y, Number(m), d],
  },
  {
    pattern: /\b(\d{4})\s*([-/.])\s*(\d{1,2})\s*\2\s*(\d{1,2})(?!\d)/,
    read: ([, y = '', , m = '', d = '']) => [y, Number(m), d],
  },
  {
    pattern: new RegExp(`\\b${MONTH}\\s+(\\d{1,2}),?\\s+(\\d{4})`, 'i'),
    read: ([, m = '', d = '', y = '']) => [y, monthOf(m), d],
  },
  {
    pattern: new RegExp(`\\b(\\d{1,2})\\s+${MONTH}\\s+(\\d{4})`, 'i'),
    read: ([, d = '', m = '', y = '']) => [y, monthOf(m), d],
  },
  // 文章の中の年月は公開時期とは限らないので、年月だけの表記のときに限る
  {
    pattern: new RegExp(`^${MONTH}\\s+(\\d{4})$`, 'i'),
    read: ([, m = '', y = '']) => [y, monthOf(m), '1'],
  },
  {
    pattern: /^(\d{4})\s*年\s*(\d{1,2})\s*月$/,
    read: ([, y = '', m = '']) => [y, Number(m), '1'],
  },
]

function monthOf(name: string) {
  return MONTHS.indexOf(name.toLowerCase()) + 1
}

export function parseDate(text: string): number | null {
  for (const { pattern, read } of DATES) {
    const match = text.match(pattern)
    if (!match) continue
    const [year, month, day] = read(match)
    return Date.UTC(Number(year), month - 1, Number(day))
  }
  return null
}

export function isOnlyDate(text: string): boolean {
  return DATES.some(
    ({ pattern }) =>
      pattern.test(text) && !/[\p{L}\p{N}]/u.test(text.replace(pattern, '')),
  )
}
