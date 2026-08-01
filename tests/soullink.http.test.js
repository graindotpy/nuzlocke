import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import process from 'node:process'
import test, { after, before } from 'node:test'

try {
  process.loadEnvFile?.('.env')
} catch (error) {
  if (error?.code !== 'ENOENT') throw error
}

const port = 4179
const origin = `http://127.0.0.1:${port}`
const createKey = 'http-integration-create-key'
let server

const request = async (path, options = {}) => {
  const response = await fetch(`${origin}${path}`, options)
  const body = response.status === 204 ? null : await response.json()
  return { response, body }
}

before(async () => {
  server = spawn(process.execPath, ['build'], {
    cwd: new URL('..', import.meta.url),
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(port),
      ORIGIN: origin,
      SOULLINK_CREATE_KEY: createKey
    },
    stdio: 'ignore'
  })

  const started = Date.now()
  while (Date.now() - started < 15_000) {
    if (server.exitCode !== null)
      throw new Error(`Production server exited with ${server.exitCode}`)

    try {
      const response = await fetch(`${origin}/robots.txt`)
      if (response.ok) return
    } catch (_) {
      // The listener is still starting.
    }

    await new Promise((resolve) => setTimeout(resolve, 100))
  }

  throw new Error('Timed out starting the production server')
})

after(async () => {
  if (!server || server.exitCode !== null) return
  server.kill('SIGTERM')
  await Promise.race([
    new Promise((resolve) => server.once('exit', resolve)),
    new Promise((resolve) => setTimeout(resolve, 3000))
  ])
})

test('production HTTP endpoints create, join, reconcile and delete a SoulLink', async () => {
  const health = await fetch(`${origin}/api/health`)
  assert.equal(health.status, 200)
  assert.equal(await health.text(), 'ok')

  const legacyGuide = await fetch(`${origin}/guides/vi`, {
    redirect: 'manual'
  })
  assert.equal(legacyGuide.status, 308)
  assert.equal(legacyGuide.headers.get('location'), '/guides/violet')

  const refused = await request('/api/soullink/sessions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-soullink-create-key': 'incorrect-creation-key'
    },
    body: '{}'
  })
  assert.equal(refused.response.status, 401)

  const created = await request('/api/soullink/sessions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-soullink-create-key': createKey
    },
    body: JSON.stringify({
      name: 'HTTP integration',
      game: 'red',
      playerName: 'Red',
      runData: {
        'Route 1': { pokemon: 'rattata', status: 1 },
        __team: ['Route 1']
      }
    })
  })
  assert.equal(created.response.status, 201)
  assert.equal(created.response.headers.get('x-frame-options'), 'DENY')
  assert.match(
    created.response.headers.get('content-security-policy') || '',
    /cdn\.jsdelivr\.net/
  )

  const { code } = created.body.session
  const headers = {
    authorization: `Bearer ${created.body.token}`,
    'content-type': 'application/json'
  }

  try {
    const joined = await request('/api/soullink/sessions/join', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        code,
        game: 'red',
        playerName: 'Blue',
        runData: {
          'Route 1': { pokemon: 'pidgey', status: 1 },
          __team: []
        }
      })
    })
    assert.equal(joined.response.status, 200)
    assert.ok(joined.body.session.players.b)
    assert.deepEqual(joined.body.session.party, ['Route 1'])

    const patched = await request(`/api/soullink/sessions/${code}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        runData: {
          'Route 1': { pokemon: 'rattata', status: 5 },
          __team: ['Route 1']
        },
        partyChanged: false,
        mutationId: 'http-death-mutation-1',
        baseRevision: joined.body.session.revision
      })
    })
    assert.equal(patched.response.status, 200)
    assert.equal(
      patched.body.session.players.b.runData['Route 1'].status,
      5
    )
    assert.deepEqual(patched.body.session.party, [])

    const unchanged = await request(
      `/api/soullink/sessions/${code}?since=${patched.body.session.revision}`,
      { headers }
    )
    assert.equal(unchanged.response.status, 204)
  } finally {
    const deleted = await request(`/api/soullink/sessions/${code}`, {
      method: 'DELETE',
      headers
    })
    assert.equal(deleted.response.status, 204)
  }
})
