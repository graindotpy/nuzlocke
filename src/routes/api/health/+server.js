import { getPool } from '$lib/server/soullink/db'

export async function GET() {
  try {
    const result = await getPool().query(
      `SELECT to_regclass('soullink_sessions') IS NOT NULL AS ready`
    )

    if (!result.rows[0]?.ready)
      return new Response('database migration required', {
        status: 503,
        headers: { 'cache-control': 'no-store' }
      })

    return new Response('ok', {
      headers: { 'cache-control': 'no-store' }
    })
  } catch (error) {
    console.error('SoulLink health check failed', error)
    return new Response('database unavailable', {
      status: 503,
      headers: { 'cache-control': 'no-store' }
    })
  }
}
