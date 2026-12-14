import fs from 'node:fs'
import path from 'node:path'

// Household-specific data that must never be committed (the repo is public):
// names of people we pay, phone numbers/UPI handles, local shops, holdings,
// card numbers. Lives in config/personal.local.json (gitignored); the shape is
// documented by config/personal.example.json. Server-only (reads from disk).

export interface PersonalConfig {
  /**
   * Extra regex alternatives appended to a rule in src/lib/categorize.ts,
   * keyed by that rule's id (e.g. "utilities": ["our maid's name"]).
   */
  categoryPatterns?: Record<string, string[]>
  /** Last 4 digits of the spouse's add-on credit cards (ICICI statements). */
  spouseCardLast4?: string[]
}

let cached: PersonalConfig | null = null

export function getPersonalConfig(): PersonalConfig {
  if (cached) return cached
  const file = process.env.PERSONAL_CONFIG_PATH || path.join(process.cwd(), 'config', 'personal.local.json')
  try {
    cached = JSON.parse(fs.readFileSync(file, 'utf8')) as PersonalConfig
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
    console.warn(`[personalConfig] ${file} not found — personal categorization rules disabled. See config/personal.example.json.`)
    cached = {}
  }
  return cached
}
