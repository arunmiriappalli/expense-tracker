import { NextResponse } from 'next/server'
import { sql } from '@/lib/db/client'
import { getAccessToken, searchMessages, getMessage, downloadAttachment } from '@/lib/gmail'
import { extractTextFromPdf } from '@/lib/pdf'
import { parseStatement } from '@/lib/parsers'
import { upsertTransactions } from '@/lib/db/upsertTransactions'
import { resolveUberRides } from '@/lib/uber'
import { resolveShopOrders } from '@/lib/shopOrders'

type SyncAccount = 'self' | 'spouse'

type SenderRuleKey =
  | 'icici_bank'
  | 'icici_cc'
  | 'yes_cc'
  | 'axis_cc'
  | 'axis_bank'
  | 'union_bank'

interface SenderRule {
  key: SenderRuleKey
  account: SyncAccount
  senders: string[]
  passwords: string[]
}

const SENDER_RULES: SenderRule[] = [
  {
    key: 'icici_bank',
    account: 'self',
    senders: [
      'estatement@icicibank.com',
      'estatement@icici.bank.in',
    ],
    passwords: ['PDF_PASSWORD_ICICI_BANK', 'PDF_PASSWORD_ICICI_BANK_OLD'],
  },
  {
    key: 'icici_cc',
    account: 'self',
    senders: [
      'credit_cards@icicibank.com',
      'credit_cards@icici.bank.in',
    ],
    passwords: ['PDF_PASSWORD_ICICI_AMAZON_CC', 'PDF_PASSWORD_ICICI_CC'],
  },
  {
    key: 'yes_cc',
    account: 'self',
    senders: [
      'estatement@yesbank.in',
      'estatement@yes.bank.in',
    ],
    passwords: ['PDF_PASSWORD_YES_CC', 'PDF_PASSWORD_YES_CC_OLD', 'PDF_PASSWORD_YES_BANK'],
  },
  {
    key: 'axis_cc',
    account: 'self',
    senders: [
      'cc.statements@axisbank.com',
      'cc.statements@axis.bank.in',
    ],
    passwords: ['PDF_PASSWORD_AXIS_AIRTEL_CC', 'PDF_PASSWORD_AXIS_MYZONE_CC', 'PDF_PASSWORD_AXIS_CC'],
  },
  {
    key: 'axis_bank',
    account: 'spouse',
    senders: [
      'statements@axisbank.com',
      'statements@axis.bank.in',
    ],
    passwords: ['PDF_PASSWORD_AXIS_BANK', 'PDF_PASSWORD_AXIS_BANK_OLD'],
  },
  {
    key: 'union_bank',
    account: 'spouse',
    senders: [
      'noreplyunionbank@unionbankofindia.com',
      'noreplyunionbank@ubi.bank.in',
    ],
    passwords: ['PDF_PASSWORD_UNION_BANK'],
  },
]

function sanitizeSourceFileName(fileName: string | undefined, subject: string): string {
  const trimmed = fileName?.trim()
  if (trimmed) return trimmed
  const fallback = subject.trim().replace(/[<>:"/\\|?*\x00-\x1F]+/g, ' ')
  return fallback ? `${fallback}.pdf` : 'gmail_statement.pdf'
}

function uniquePasswords(values: Array<string | undefined>): string[] {
  const passwords: string[] = []
  const seen = new Set<string>()
  for (const value of values) {
    const password = value?.trim()
    if (!password || seen.has(password)) continue
    seen.add(password)
    passwords.push(password)
  }
  return passwords
}

function buildSenderClause(account: SyncAccount): string {
  const senders = SENDER_RULES.filter(rule => rule.account === account).flatMap(rule => rule.senders)
  if (senders.length === 0) return ''
  if (senders.length === 1) return `from:${senders[0]}`
  return `(${senders.map((sender) => `from:${sender}`).join(' OR ')})`
}

function resolveSenderRule(fromEmail: string, account?: SyncAccount): SenderRule | null {
  const from = fromEmail.toLowerCase()
  const rules = SENDER_RULES.filter(rule => !account || rule.account === account)
  return rules.find(rule => rule.senders.includes(from)) ?? null
}

function passwordLookupError(from: string, account: SyncAccount): string {
  return `[${account}] Password required but not configured for: ${from}`
}

function passwordMismatchError(subject: string, from: string, account: SyncAccount): string {
  return `[${account}] Wrong password for: "${subject}" (from: ${from})`
}

function extractionFailureError(subject: string, account: SyncAccount): string {
  return `[${account}] PDF extraction failed: "${subject}"`
}

function downloadFailureError(subject: string, account: SyncAccount): string {
  return `[${account}] Download failed: "${subject}"`
}

function parseFailureError(source: string, account: SyncAccount): string {
  return `[${account}] ${source} parsed but 0 transactions — will retry next sync`
}

function dbFailureError(source: string, account: SyncAccount, message: string): string {
  return `[${account}] DB error (${source}): ${message}`
}

function isAnnualIciciStatement(subject: string): boolean {
  return (
    /icici bank statement from .* to .*march 31, \d{4}/i.test(subject) ||
    /icici bank statement from .* to 31-03-\d{4}/i.test(subject) ||
    /annual statement/i.test(subject)
  )
}

function logProcessing(account: SyncAccount, subject: string, from: string, rule: SenderRule | null) {
  console.log(`[gmail:${account}] processing "${subject}" from ${from}${rule ? ` [${rule.key}]` : ''}`)
}

function logParsed(account: SyncAccount, source: string, count: number, rule: SenderRule | null) {
  console.log(`[gmail:${account}] parsed ${source} → ${count} transactions${rule ? ` [${rule.key}]` : ''}`)
}

function logFound(account: SyncAccount, count: number, afterStr: string) {
  console.log(`[gmail:${account}] found ${count} emails after ${afterStr}`)
}

function logSeen(account: SyncAccount, total: number, seen: number) {
  console.log(`[gmail:${account}] ${total} new (${seen} already seen)`)
}

function buildQuery(account: SyncAccount, afterStr: string): string {
  return [
    'has:attachment',
    'filename:pdf',
    buildSenderClause(account),
    '(subject:statement OR subject:"credit card" OR subject:"bank statement" OR subject:"account statement")',
    `after:${afterStr}`,
  ].filter(Boolean).join(' ')
}

function passwordsForMessage(fromEmail: string, account?: SyncAccount): string[] {
  const rule = resolveSenderRule(fromEmail, account)
  if (!rule) return []
  return uniquePasswords(rule.passwords.map(name => process.env[name]))
}

async function syncAccount(
  account: SyncAccount,
  refreshToken: string,
  results: { scanned: number; parsed: number; inserted: number; skipped: number; uberMatched: number; shopMatched: number; errors: string[] },
) {
  const accessToken = await getAccessToken(refreshToken)

  const lastSyncRows = await sql<{ value: string }[]>`
    SELECT value FROM settings WHERE key = ${'gmail_last_sync_at_' + account}
  `.catch(() => [] as { value: string }[])

  const lastSyncValue = lastSyncRows[0]?.value ?? null
  const afterDate = lastSyncValue
    ? new Date(new Date(lastSyncValue).setDate(new Date(lastSyncValue).getDate() - 7))
    : new Date('2024-01-01')

  const afterStr = [
    afterDate.getFullYear(),
    String(afterDate.getMonth() + 1).padStart(2, '0'),
    String(afterDate.getDate()).padStart(2, '0'),
  ].join('/')

  const query = buildQuery(account, afterStr)

  const messageRefs = await searchMessages(accessToken, query, 500)
  logFound(account, messageRefs.length, afterStr)
  results.scanned += messageRefs.length

  const allIds = messageRefs.map(r => r.id)
  let newRefs = messageRefs
  if (allIds.length > 0) {
    const seen = await sql<{ message_id: string }[]>`
      SELECT message_id FROM gmail_synced_messages WHERE message_id = ANY(${allIds})
    `.catch(() => [] as { message_id: string }[])
    const seenSet = new Set(seen.map(r => r.message_id))
    newRefs = messageRefs.filter(r => !seenSet.has(r.id))
  }

  logSeen(account, newRefs.length, messageRefs.length - newRefs.length)
  const seenIds: string[] = []

  for (const ref of newRefs) {
    let msg
    try {
      msg = await getMessage(accessToken, ref.id)
    } catch {
      continue
    }

    if (!msg || msg.pdfParts.length === 0) {
      seenIds.push(ref.id)
      results.skipped++
      continue
    }
    const rule = resolveSenderRule(msg.fromEmail, account)
    logProcessing(account, msg.subject, msg.from, rule)

    if (rule?.key === 'icici_bank' && isAnnualIciciStatement(msg.subject)) {
      console.log(`[gmail:${account}] skipping annual ICICI statement "${msg.subject}"`)
      seenIds.push(ref.id)
      continue
    }

    let shouldRetry = false

    for (const part of msg.pdfParts) {
      let attachmentBytes: Buffer
      try {
        attachmentBytes = await downloadAttachment(accessToken, ref.id, part)
      } catch {
        results.errors.push(downloadFailureError(msg.subject, account))
        continue
      }

      let text = ''
      try {
        text = await extractTextFromPdf(Buffer.from(attachmentBytes))
      } catch (err: unknown) {
        const e = err as { name?: string }
        if (e.name === 'PasswordException') {
          const passwords = passwordsForMessage(msg.fromEmail, account)
          if (passwords.length === 0) {
            results.errors.push(passwordLookupError(msg.from, account))
            shouldRetry = true
            continue
          }
          let unlocked = false
          for (const pw of passwords) {
            try {
              text = await extractTextFromPdf(Buffer.from(attachmentBytes), pw, { logPasswordErrors: false })
              unlocked = true
              break
            } catch {
              // wrong password — try next
            }
          }
          if (!unlocked) {
            const msg2 = passwordMismatchError(msg.subject, msg.from, account)
            console.error(msg2)
            results.errors.push(msg2)
            shouldRetry = true
            continue
          }
        } else {
          const msg2 = extractionFailureError(msg.subject, account)
          console.error(msg2)
          results.errors.push(msg2)
          continue
        }
      }

      const parsed = parseStatement(text, msg.fromEmail)
      if (!parsed) { results.skipped++; continue }

      results.parsed++
      logParsed(account, parsed.source, parsed.transactions.length, rule)
      if (parsed.transactions.length === 0) {
        const preview = text.split('\n').map(l => l.trim()).filter(Boolean).slice(0, 80).join('\n')
        console.warn(`[gmail:${account}] 0 transactions from ${parsed.source} subject="${msg.subject}" — first 80 lines:\n${preview}`)
        results.errors.push(parseFailureError(parsed.source, account))
        shouldRetry = true
        continue
      }
      const { transactions } = parsed

      const sourceFileName = sanitizeSourceFileName(part.filename, msg.subject)
      const { inserted, error } = await upsertTransactions(transactions, sourceFileName)

      if (error) {
        results.errors.push(dbFailureError(parsed.source, account, error))
      } else {
        results.inserted += inserted
      }
    }

    if (!shouldRetry) seenIds.push(ref.id)
  }

  if (seenIds.length > 0) {
    await sql`
      INSERT INTO gmail_synced_messages ${sql(seenIds.map(id => ({ message_id: id, account })), 'message_id', 'account')}
      ON CONFLICT (message_id) DO NOTHING
    `.catch(err => console.error('[gmail] failed to record seen message IDs:', err))
  }

  // Tag UPI payments to Uber drivers using ride receipts. 60 days covers the
  // lag between a ride and the bank statement that contains its UPI debit.
  try {
    const uber = await resolveUberRides(accessToken, account, 60)
    results.uberMatched += uber.matched
    if (uber.scanned) console.log(`[gmail:${account}] uber: ${uber.scanned} receipts → ${uber.matched} UPI debits tagged`)
  } catch (err: unknown) {
    results.errors.push(`[${account}] Uber receipt matching failed: ${(err as Error).message}`)
  }

  // Name/categorize online shop orders using Shopify & Razorpay emails.
  try {
    const shop = await resolveShopOrders(accessToken, 60)
    results.shopMatched += shop.changes.length
    if (shop.changes.length) console.log(`[gmail:${account}] shop orders: ${shop.changes.length} transactions updated`)
  } catch (err: unknown) {
    results.errors.push(`[${account}] Shop order matching failed: ${(err as Error).message}`)
  }

  await sql`
    INSERT INTO settings (key, value) VALUES (${'gmail_last_sync_at_' + account}, ${new Date().toISOString()})
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
  `.catch(err => console.error('[gmail] failed to update last sync timestamp:', err))
}

export async function POST() {
  const tokenRows = await sql<{ key: string; value: string }[]>`
    SELECT key, value FROM settings
    WHERE key = ANY(${['gmail_refresh_token_self', 'gmail_refresh_token_spouse']})
  `.catch(() => [] as { key: string; value: string }[])

  const getToken = (account: string) =>
    tokenRows.find(r => r.key === `gmail_refresh_token_${account}`)?.value ?? null

  const selfToken = getToken('self')
  const spouseToken = getToken('spouse')

  if (!selfToken && !spouseToken) {
    return NextResponse.json({ error: 'No Gmail accounts connected' }, { status: 401 })
  }

  const results = { scanned: 0, parsed: 0, inserted: 0, skipped: 0, uberMatched: 0, shopMatched: 0, errors: [] as string[] }

  if (selfToken) {
    try {
      await syncAccount('self', selfToken, results)
    } catch (err: unknown) {
      results.errors.push(`[self] ${(err as Error).message}`)
    }
  }

  if (spouseToken) {
    try {
      await syncAccount('spouse', spouseToken, results)
    } catch (err: unknown) {
      results.errors.push(`[spouse] ${(err as Error).message}`)
    }
  }

  return NextResponse.json(results)
}
