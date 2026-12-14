import { categorize } from '@/lib/categorize'

export interface IshopOrder {
  date: string // YYYY-MM-DD
  amount: number
  alias: string
  category: string
}

function decodeEntities(html: string): string {
  return html
    .replace(/&#8377;/g, '₹')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
}

function flatten(html: string): string {
  return decodeEntities(html)
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .split('\n').map(l => l.trim()).filter(Boolean).join('\n')
}

const MONTHS_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function parseOrderDate(flat: string): string | null {
  const m = flat.match(/(?:Order Date|Booking\s*\n?\s*Date)\s*\n?\s*(\d{1,2})\s+(\w+)\s+(\d{4})/i)
  if (!m) return null
  const day = parseInt(m[1])
  const monthIdx = MONTHS_ABBR.findIndex(mo => m[2].toLowerCase().startsWith(mo.toLowerCase()))
  if (monthIdx < 0) return null
  const year = parseInt(m[3])
  return `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function parseAmount(label: string, flat: string): number | null {
  const re = new RegExp(`${label}\\s*\\n?\\s*₹\\s*\\n?\\s*([\\d,]+(?:\\.\\d+)?)`, 'i')
  const m = flat.match(re)
  if (!m) return null
  return parseFloat(m[1].replace(/,/g, ''))
}

function stripVoucherSuffix(name: string): string {
  return name
    .replace(/\s*INR\s*[\d,.]+\s*$/i, '')
    .replace(/e-vouicher/i, 'E-Voucher') // normalize the sender's own typo
    .trim()
}

interface VoucherItem { name: string; count: number; amount: number }

// Per-voucher-unit fields inside the table — not all items follow the common
// "<Brand> E-Voucher INR <amount>" naming (e.g. "Amazon Prime Membership - 12
// Months" doesn't), so item names are detected structurally: any line that
// isn't one of these fields/headers, between one "Voucher Code" block and the
// next, is the name of the item those blocks belong to.
const FIELD_LABEL = /^(Voucher Code|Pin|Denomination|Date of Expiry)\s*:?\s*(.*)$/i
const HEADER_JUNK = new Set(['Description', 'Voucher Details', 'E-Voucher T&Cs'])

function parseVoucherItems(flat: string): VoucherItem[] {
  // "SHOPPING VOUCHER(S) PURCHASED" / "Shopping Voucher(s) Purchased" header starts the item table.
  const headerMatch = flat.match(/shopping voucher\(s\) purchased/i)
  if (!headerMatch) return []
  const tableText = flat.slice(headerMatch.index! + headerMatch[0].length)
  const endMatch = tableText.match(/terms and conditions/i)
  const section = endMatch ? tableText.slice(0, endMatch.index) : tableText

  const lines = section.split('\n').map(l => l.trim()).filter(Boolean)
  const units: { name: string | null; denomination: number }[] = []
  let currentName: string | null = null
  let currentUnit: { name: string | null; denomination: number } | null = null
  let pendingField: string | null = null

  for (const line of lines) {
    if (pendingField) {
      if (pendingField === 'Denomination' && currentUnit) {
        currentUnit.denomination = parseFloat(line.replace(/[^\d.]/g, '')) || 0
      }
      pendingField = null
      continue
    }
    const m = line.match(FIELD_LABEL)
    if (m) {
      const [, label, inline] = m
      if (/^Voucher Code$/i.test(label)) {
        currentUnit = { name: currentName, denomination: 0 }
        units.push(currentUnit)
      }
      if (inline.trim()) {
        if (/^Denomination$/i.test(label) && currentUnit) {
          currentUnit.denomination = parseFloat(inline.replace(/[^\d.]/g, '')) || 0
        }
      } else {
        pendingField = label
      }
      continue
    }
    if (/^click here$/i.test(line) || HEADER_JUNK.has(line)) continue
    currentName = stripVoucherSuffix(line)
  }

  const merged = new Map<string, VoucherItem>()
  for (const u of units) {
    if (!u.name) continue
    const prev = merged.get(u.name) ?? { name: u.name, count: 0, amount: 0 }
    prev.count += 1
    prev.amount += u.denomination
    merged.set(u.name, prev)
  }
  return Array.from(merged.values())
}

function aliasForItems(items: VoucherItem[]): string {
  return items.map(i => i.count > 1 ? `${i.name} x${i.count}` : i.name).join(' + ')
}

// When one order bundles multiple vouchers across categories, the category of
// the highest rupee-value item decides the whole transaction's category.
function dominantCategory(items: VoucherItem[]): string {
  let best = items[0]
  for (const item of items) if (item.amount > best.amount) best = item
  return categorize(best.name)
}

function parseVoucherEmail(flat: string): IshopOrder | null {
  const date = parseOrderDate(flat)
  const amount = parseAmount('Paid by Cash', flat) ?? parseAmount('Amount Paid', flat)
  if (!date || amount == null) return null

  const items = parseVoucherItems(flat)
  if (items.length === 0) return { date, amount, alias: 'iShop Voucher', category: 'Shopping' }

  const denomMatches = flat.match(/Denomination:\s*([\d,.]+)/gi) ?? []
  const denoms = denomMatches.map(m => parseFloat(m.replace(/[^\d.]/g, '')))
  const itemsWithAmount = items.map((item, i) => ({ ...item, amount: (denoms[i] ?? 0) * item.count }))

  return {
    date,
    amount,
    alias: aliasForItems(items),
    category: dominantCategory(itemsWithAmount),
  }
}

function parseFlightEmail(flat: string): IshopOrder | null {
  const date = parseOrderDate(flat)
  const amount = parseAmount('Amount Paid', flat)
  if (!date || amount == null) return null

  const sector = flat.match(/Sector\s*-\s*1\s*\n([^\n]+)\n([A-Z]{3})\n([A-Z]{3})/i)
  const alias = sector ? `${sector[1].trim()} Flight ${sector[2]}→${sector[3]}` : 'iShop Flight Booking'
  return { date, amount, alias, category: 'Travel' }
}

function parseHotelEmail(flat: string): IshopOrder | null {
  const date = parseOrderDate(flat)
  const amount = parseAmount('Amount Paid', flat)
  if (!date || amount == null) return null

  const lines = flat.split('\n')
  const amountIdx = lines.findIndex(l => /^Amount Paid$/i.test(l))
  let hotelName: string | null = null
  if (amountIdx >= 0) {
    for (let i = amountIdx + 1; i < lines.length && i < amountIdx + 5; i++) {
      if (/^₹/.test(lines[i])) continue
      hotelName = lines[i]
      break
    }
  }
  return { date, amount, alias: hotelName ?? 'iShop Hotel Booking', category: 'Travel' }
}

function parseBusEmail(flat: string): IshopOrder | null {
  const date = parseOrderDate(flat)
  const amount = parseAmount('Amount\\s*\\n?\\s*Paid', flat)
  if (!date || amount == null) return null

  const operatorMatch = flat.match(/Bus\s*\n?Service\s*\n?([^\n]+)/i)
  const routeMatch = flat.match(/([A-Za-z][A-Za-z ]+)\n([A-Za-z][A-Za-z ]+)\n(?:Tue|Wed|Thu|Fri|Sat|Sun|Mon)\s/i)
  const operator = operatorMatch?.[1]?.trim()
  const alias = operator && routeMatch
    ? `${operator} Bus ${routeMatch[1].trim()}→${routeMatch[2].trim()}`
    : operator
      ? `${operator} Bus Booking`
      : 'iShop Bus Booking'
  return { date, amount, alias, category: 'Travel' }
}

export function parseIshopEmail(subject: string, html: string): IshopOrder | null {
  const flat = flatten(html)
  if (/flight booking/i.test(subject)) return parseFlightEmail(flat)
  if (/hotel booking/i.test(subject)) return parseHotelEmail(flat)
  if (/bus booking/i.test(subject)) return parseBusEmail(flat)
  if (/shopping voucher booking/i.test(subject)) return parseVoucherEmail(flat)
  return null
}
