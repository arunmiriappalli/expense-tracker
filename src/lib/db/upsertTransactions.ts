import { ParsedTransaction } from '@/types'
import { sql } from '@/lib/db/client'

export async function upsertTransactions(
  transactions: ParsedTransaction[],
  sourceFileName: string,
): Promise<{ inserted: number; error?: string }> {
  const seen = new Set<string>()
  const rows = transactions
    .map(t => {
      const txDate = new Date(t.date)
      return {
        date: t.date,
        description: t.description.slice(0, 800),
        amount: t.amount,
        type: t.type,
        category: t.category,
        source: t.source,
        source_file_name: sourceFileName,
        card_holder: t.cardHolder,
        statement_month: txDate.getMonth() + 1,
        statement_year: txDate.getFullYear(),
      }
    })
    .filter(r => {
      const key = `${r.date}|${r.amount}|${r.description}|${r.source}`
      if (seen.has(key)) return false
      seen.add(key); return true
    })

  if (rows.length === 0) return { inserted: 0 }

  try {
    const result = await sql`
      INSERT INTO transactions ${sql(rows, 'date', 'description', 'amount', 'type', 'category', 'source', 'source_file_name', 'card_holder', 'statement_month', 'statement_year')}
      ON CONFLICT (date, amount, description, source) DO NOTHING
      RETURNING id
    `
    return { inserted: result.length }
  } catch (err: unknown) {
    return { inserted: 0, error: (err as Error).message }
  }
}
