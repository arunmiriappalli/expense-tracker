import { NextRequest, NextResponse } from 'next/server'
import { extractTextFromPdf } from '@/lib/pdf'
import { parseStatement } from '@/lib/parsers'
import { upsertTransactions } from '@/lib/db/upsertTransactions'

const PASSWORD_ENV_KEYS = [
  'PDF_PASSWORD_AXIS_BANK',
  'PDF_PASSWORD_AXIS_BANK_OLD',
  'PDF_PASSWORD_AXIS_MYZONE_CC',
  'PDF_PASSWORD_AXIS_AIRTEL_CC',
  'PDF_PASSWORD_AXIS_CC',
  'PDF_PASSWORD_ICICI_BANK',
  'PDF_PASSWORD_ICICI_BANK_OLD',
  'PDF_PASSWORD_ICICI_CC',
  'PDF_PASSWORD_ICICI_AMAZON_CC',
  'PDF_PASSWORD_UNION_BANK',
  'PDF_PASSWORD_YES_CC',
  'PDF_PASSWORD_YES_CC_OLD',
  'PDF_PASSWORD_YES_BANK',
]

function allKnownPasswords(): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const key of PASSWORD_ENV_KEYS) {
    const val = process.env[key]?.trim()
    if (val && !seen.has(val)) { seen.add(val); result.push(val) }
  }
  return result
}

export async function POST(req: NextRequest) {
  const formData = await req.formData()
  const file = formData.get('file') as File | null
  if (!file) return NextResponse.json({ error: 'No file' }, { status: 400 })

  const buffer = await file.arrayBuffer()

  let text: string
  try {
    text = await extractTextFromPdf(buffer)
  } catch (err: unknown) {
    if ((err as { name?: string }).name !== 'PasswordException') {
      return NextResponse.json({ error: 'Failed to read PDF' }, { status: 422 })
    }
    // Password-protected PDF — try all known passwords
    let unlocked = false
    text = ''
    for (const pw of allKnownPasswords()) {
      try {
        text = await extractTextFromPdf(buffer, pw, { logPasswordErrors: false })
        unlocked = true
        break
      } catch {
        // wrong password — try next
      }
    }
    if (!unlocked) {
      return NextResponse.json({ error: 'PDF is password-protected and no configured password worked' }, { status: 422 })
    }
  }

  const result = parseStatement(text)
  if (!result) {
    return NextResponse.json({ error: 'Unrecognized statement format' }, { status: 422 })
  }

  const { transactions, source } = result
  const { inserted, error } = await upsertTransactions(transactions, file.name)

  if (error) return NextResponse.json({ error }, { status: 500 })

  return NextResponse.json({ source, parsed: transactions.length, inserted })
}
