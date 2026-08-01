import process from 'node:process'
import pg from 'pg'

const { Pool } = pg

try {
  process.loadEnvFile?.('.env')
} catch (error) {
  if (error?.code !== 'ENOENT') throw error
}

let pool

const positiveInteger = (value, fallback) => {
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback
}

const sslConfig = () => {
  const setting = process.env.DATABASE_SSL?.toLowerCase()
  if (!setting) return undefined
  if (['0', 'false', 'disable', 'disabled'].includes(setting)) return false

  return {
    rejectUnauthorized:
      process.env.DATABASE_SSL_REJECT_UNAUTHORIZED?.toLowerCase() !== 'false'
  }
}

const connectionStringWithEnvSsl = (connectionString) => {
  // node-postgres lets SSL query parameters in DATABASE_URL replace the
  // explicit `ssl` object. When DATABASE_SSL is configured, make those env
  // flags authoritative instead of allowing a URL suffix to weaken them.
  if (!process.env.DATABASE_SSL) return connectionString

  const url = new URL(connectionString)
  for (const parameter of [
    'ssl',
    'sslmode',
    'sslcert',
    'sslkey',
    'sslrootcert'
  ]) {
    url.searchParams.delete(parameter)
  }
  return url.toString()
}

export const getPool = () => {
  if (pool) return pool

  const connectionString = process.env.DATABASE_URL
  if (!connectionString) throw new Error('DATABASE_URL is not configured')

  pool = new Pool({
    connectionString: connectionStringWithEnvSsl(connectionString),
    ssl: sslConfig(),
    max: positiveInteger(process.env.DATABASE_POOL_SIZE, 5),
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
    query_timeout: positiveInteger(
      process.env.DATABASE_QUERY_TIMEOUT_MS,
      10000
    ),
    statement_timeout: positiveInteger(
      process.env.DATABASE_QUERY_TIMEOUT_MS,
      10000
    ),
    lock_timeout: positiveInteger(
      process.env.DATABASE_LOCK_TIMEOUT_MS,
      5000
    )
  })

  pool.on('error', (error) => {
    console.error('Unexpected SoulLink database error', error)
  })

  return pool
}

export const withTransaction = async (work) => {
  const client = await getPool().connect()

  try {
    await client.query('BEGIN')
    const result = await work(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}
