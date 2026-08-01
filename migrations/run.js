import process from 'node:process'
import { readFile } from 'node:fs/promises'

try {
  process.loadEnvFile?.('.env')
} catch (error) {
  if (error?.code !== 'ENOENT') throw error
}

const { getPool } = await import('../src/lib/server/soullink/db.js')
const sql = await readFile(
  new URL('./001_create_soullink_sessions.sql', import.meta.url),
  'utf8'
)
const pool = getPool()

try {
  await pool.query(sql)
  console.log('SoulLink database migration completed')
} finally {
  await pool.end()
}
