// UPI descriptions carry the payee's bank and UPI handle, e.g.
//   UPI/P2M/<ref>/Acme Store /AcmeSt/AIRTEL PAYMENTS BANK      (Axis)
//   UPI/ACME/acme123.rz/ACME Order/AIRTEL PAY/<ref>/…          (ICICI)
//   UPI/P2M/<ref>/Some Shop /Order/NSDL PAYMENTS BANK L
//   SHOPNAME UPI/SHOPNAME/XXabcd@mairtel/…
// A shop that banks with Airtel Payments Bank is not a phone bill, and one that
// banks with NSDL Payments Bank is not an investment. Rules are matched against
// the description with the payments-bank segments after the payee (and the
// @mairtel handle) removed. Airtel/NSDL as the payee itself is kept
// ("UPI/P2M/<ref>/Airtel Bill Payments /…").
// Payee position: Axis "UPI/P2M/<ref>/<payee>/…" → 3; ICICI "UPI/<payee>/…" → 1.
// See docs/categorization.md.
import { getPersonalConfig } from '@/lib/personalConfig'

export { CATEGORIES, ESSENTIAL_CATEGORIES } from '@/lib/categories'

const PAYMENTS_BANK_SEGMENT = /^(airtel|nsdl)\s*pay(m(e(n(ts?)?)?)?)?(\s*b(ank)?)?(\s*l(td|imited)?)?$/i

export function withoutPaymentRail(description: string): string {
  const parts = description.replace(/@mairtel\b/gi, '').split('/')
  if (!/upi/i.test(parts[0] ?? '')) return parts.join('/')
  const payeeIdx = /^p2[am]$/i.test(parts[1] ?? '') ? 3 : 1
  return parts.filter((p, i) => i <= payeeIdx || !PAYMENTS_BANK_SEGMENT.test(p.trim())).join('/')
}

// Household-specific patterns (people we pay, local shops, our holdings…) are
// NOT in this file — the repo is public. They live in config/personal.local.json
// (gitignored) under categoryPatterns.<rule id> and are OR-ed into the rule
// with that id below. See config/personal.example.json and src/lib/personalConfig.ts.
function withPersonal(id: string, base: RegExp): RegExp {
  const extra = getPersonalConfig().categoryPatterns?.[id]
  if (!extra?.length) return base
  return new RegExp(`${base.source}|${extra.join('|')}`, base.flags)
}

const RULES: [RegExp, string][] = [
  // Transfers/payments — exclude from spend (check first)
  [
    withPersonal('transfer', /\bcc billpay\b|\bcredit card payment\b|\bcard payment\b|\bbill pay\b|\bbillpay\b|\bpayment to credit card\b|\bpayment on cred\b|\bpaid on cred\b|\bvia cred\b|\bcard bill\b|\bstatement payment\b|\bauto debit\b|\bstanding instruction\b|\bach debit\b|\bmandate\b|\bemi\b|\btransfer\b|cc bill payment|gokiwi|kiwi credit card repayment|axis bank limited|fcpgaxisbankbs|\.bdp\b|\bdtax\b|\bself\b|icici bank credit ca|funding a\/c/i),
    'Transfer',
  ],
  [/reward\s*360/i, 'Shopping'],
  [/cashback|refund/i, 'Rewards'],
  [
    withPersonal('investments', /zerodh|mutual fund(s)?|mf\b|liquidbees?|goldbees?|niftybees?|sensexbees?|etf\b|demat|broking|shares?|stocks?|equity|groww|indmoney|kfintech|cams?|nsdl|cdsl|nps\b|\bsip\b|trf to fd|fixed deposit|bse limite/i),
    'Investments',
  ],

  // Food & Dining
  [withPersonal('food', /swiggy|zomato|eternal limited|hardcastle|taco bell|restaurant|cafe|bakery|udupi|dine|eatery|food|coffee|hatti kaapi|domino|\bsubway\b/i), 'Food & Dining'],

  // Groceries
  [withPersonal('groceries', /blinkit|amazon pay.*grocery|grocery|grocer|supermarket|hypermart|provision store|provision stor|vegetables|milkbasket|bigbasket|big basket|avenue supermarts|moreretail|more retail|ptmreliance retail/i), 'Groceries'],

  // Shopping
  [withPersonal('shopping', /the souled store|amazon pay|flipkart|myntra|ajio|biba fashion|hues.?studio|home town|nykaa|nyka|dart frog|life style|\bi shop\b|tata cliq|w for women|amazon shopping/i), 'Shopping'],

  // Transport / rides
  [/\buber\b|\bola\b|\brapido\b|\bcab\b|\btaxi\b|\bmetro\b|\bbmtc\b|\bbmrcl\b|\bapsrtc\b|bangalore metropolita/i, 'Travel'],

  // Travel
  [/easytrip|easy trip|makemytrip|irctc|goibibo|flight|hotel|booking\.com|cleartrip|ixigo/i, 'Travel'],

  // Utilities
  [withPersonal('utilities', /airtel|jio\b|bsnl|vodafone|electricity|apepdcl|apspdcl|bescom|ptm.*pdcl|convergence|broadband|internet|wifi|mobile recharge|recharge/i), 'Utilities'],

  // Housing
  [withPersonal('housing', /nobroker|rent|housing|maintenance|society/i), 'Housing'],

  // Fuel
  [/petrol|fuel|\bhp\b|bharat petroleum|indian oil|service station/i, 'Fuel'],

  // Health & Medical
  [withPersonal('health', /iciciprudent|iciciprulife|iciciprulif|icicipruautopa|pharmacy|medical|hospital|clinic|apollo|diagnostic|\blab\b/i), 'Health'],

  // Education
  [withPersonal('education', /udemy|coursera|byju|unacademy|school|college|tuition|course|class|prepladder/i), 'Education'],

  // Entertainment
  [/netflix|spotify|prime video|hotstar|zee5|subscription/i, 'Entertainment'],

  // Subscriptions (non-entertainment recurring digital services)
  [/upa_google|amazon india cybs|tickertapepro|smallcase ?publi|amazon prime membership|audible/i, 'Subscriptions'],

  // Government / Passport
  [/passport|seva|government|govt/i, 'Government'],

  // UPI catch-all — must be last so all specific categories above take precedence
  [/^upi\//i, 'UPI'],
]

export function categorize(description: string): string {
  const text = withoutPaymentRail(description)
  for (const [pattern, category] of RULES) {
    if (pattern.test(text)) return category
  }
  return 'Other'
}

