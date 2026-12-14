// Bank/UPI reference numbers and masked handles change every statement, so grouping
// on the raw description would never match the same payee twice. Strip boilerplate
// and take the first couple of stable name tokens instead.
const STOPWORDS = new Set([
  'upi', 'payment', 'pay', 'via', 'fr', 'from', 'request', 'p2m', 'ltd', 'pvt',
  'private', 'limited', 'bank', 'banking', 'net', 'min', 'ibl', 'rbl', 'rba', 'apl',
  'hdfc', 'icici', 'axis', 'union', 'yes', 'sbi', 'kotak', 'idfc',
])

// Groups transactions from the same payee across statements, independent of
// changing reference numbers/masked handles/category. Used both to detect
// recurring expenses and to key manually-set payee aliases.
export function recurringKey(description: string): string {
  const words = description
    .toLowerCase()
    .match(/[a-z]{3,}/g) ?? []
  const significant = words.filter(w => !STOPWORDS.has(w))
  return significant.slice(0, 2).join(' ')
}

// UPI descriptions are "<name> UPI/<short>/<vpa>/Payment fr/<bank>/<ref>/<rrn>" or,
// when there's no display name, "UPI/<a>/<b>/<c>/...". Keep only the stable,
// human-meaningful part instead of the full reference-number-laden string.
export function formatDescription(description: string): string {
  const match = description.match(/^(.*?)\s*UPI\/(.*)$/i)
  if (!match) return description
  const [, prefix, rest] = match
  if (prefix.trim()) return prefix.trim()
  const segments = rest.split('/').map(s => s.trim()).filter(Boolean)
  return segments.slice(0, 3).join('/')
}

export function aliasKey(recKey: string, cardHolder: string): string {
  return `${recKey}|${cardHolder}`
}
