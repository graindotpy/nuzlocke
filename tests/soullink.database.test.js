import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import process from 'node:process'
import test, { after, before } from 'node:test'

try {
  process.loadEnvFile?.('.env')
} catch (error) {
  if (error?.code !== 'ENOENT') throw error
}

const { getPool } = await import('../src/lib/server/soullink/db.js')
const {
  createSession,
  deleteSession,
  joinSession,
  patchSession,
  readSession
} = await import('../src/lib/server/soullink/service.js')

const pokemon = (name, status = 1) => ({ pokemon: name, status })

before(async () => {
  const migration = await readFile(
    new URL('../migrations/001_create_soullink_sessions.sql', import.meta.url),
    'utf8'
  )
  await getPool().query(migration)
})

after(async () => {
  await getPool().end()
})

test('PostgreSQL sessions preserve concurrent player edits and linked rules', async (t) => {
  const created = await createSession({
    name: 'Database integration test',
    game: 'red',
    playerName: 'Red',
    runData: {
      'Route 1': pokemon('rattata'),
      __team: ['Route 1']
    }
  })

  t.after(async () => {
    await deleteSession(created.session.code, created.token).catch(() => {})
  })

  await assert.rejects(
    joinSession({
      code: created.session.code,
      game: 'blue',
      playerName: 'Blue',
      runData: {}
    }),
    (error) => error.status === 409
  )

  const joined = await joinSession({
    code: created.session.code,
    game: 'red',
    playerName: 'Blue',
    runData: {
      'Route 1': pokemon('pidgey'),
      __team: []
    }
  })

  await assert.rejects(
    readSession(created.session.code, 'not-a-valid-token'),
    (error) => error.status === 401
  )

  await Promise.all([
    patchSession(created.session.code, created.token, {
      runData: {
        'Route 1': pokemon('rattata'),
        'Route 2': pokemon('caterpie'),
        __team: ['Route 1']
      },
      partyChanged: false,
      mutationId: 'database-concurrent-a-1',
      baseRevision: joined.session.revision
    }),
    patchSession(created.session.code, joined.token, {
      runData: {
        'Route 1': pokemon('pidgey'),
        'Route 3': pokemon('spearow'),
        __team: ['Route 1']
      },
      partyChanged: false,
      mutationId: 'database-concurrent-b-1',
      baseRevision: joined.session.revision
    })
  ])

  const concurrent = await readSession(created.session.code, created.token)
  assert.equal(concurrent.players.a.runData['Route 2'].pokemon, 'caterpie')
  assert.equal(concurrent.players.b.runData['Route 3'].pokemon, 'spearow')
  assert.deepEqual(concurrent.party, ['Route 1'])

  const firstPartyCommand = {
    runData: { ...concurrent.players.a.runData, __team: [] },
    partyChanged: true,
    mutationId: 'database-idempotent-a-1',
    baseRevision: concurrent.revision
  }
  const partyRemoved = await patchSession(
    created.session.code,
    created.token,
    firstPartyCommand
  )
  assert.deepEqual(partyRemoved.party, [])

  const partyRestored = await patchSession(created.session.code, joined.token, {
    runData: { ...concurrent.players.b.runData, __team: ['Route 1'] },
    partyChanged: true,
    mutationId: 'database-party-b-restore-1',
    baseRevision: partyRemoved.revision
  })
  assert.deepEqual(partyRestored.party, ['Route 1'])

  const duplicate = await patchSession(
    created.session.code,
    created.token,
    firstPartyCommand
  )
  assert.equal(duplicate.revision, partyRestored.revision)
  assert.deepEqual(duplicate.party, ['Route 1'])

  await assert.rejects(
    patchSession(created.session.code, created.token, {
      ...firstPartyCommand,
      mutationId: 'database-stale-party-a-2'
    }),
    (error) =>
      error.status === 409 &&
      error.details?.reason === 'revision_conflict' &&
      error.details?.session?.revision === partyRestored.revision
  )

  await patchSession(created.session.code, joined.token, {
    runData: {
      ...concurrent.players.b.runData,
      'Route 1': pokemon('pidgey', 5)
    },
    partyChanged: false,
    mutationId: 'database-death-b-1',
    baseRevision: partyRestored.revision
  })

  const dead = await readSession(created.session.code, created.token)
  assert.equal(dead.players.a.runData['Route 1'].status, 5)
  assert.equal(dead.players.b.runData['Route 1'].status, 5)
  assert.deepEqual(dead.party, [])

  await deleteSession(created.session.code, created.token)
  await assert.rejects(
    readSession(created.session.code, created.token),
    (error) => error.status === 404
  )
})
