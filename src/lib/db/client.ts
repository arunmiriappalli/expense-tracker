import postgres from 'postgres'

const globalForDb = global as unknown as { sql: ReturnType<typeof postgres> }

export const sql = globalForDb.sql ?? postgres(process.env.DATABASE_URL!)

if (process.env.NODE_ENV !== 'production') globalForDb.sql = sql
