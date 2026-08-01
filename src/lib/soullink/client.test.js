import assert from 'node:assert/strict'
import test from 'node:test'
import { get, writable } from 'svelte/store'

import {
  createSoulLinkClient,
  loadSoulLinkMetadata,
  saveSoulLinkMetadata
} from './client.js'

class MemoryStorage {
  constructor() {
    this.values = new Map()
  }

  getItem(key) {
    return this.values.has(key) ? this.values.get(key) : null
  }

  setItem(key, value) {
    this.values.set(key, String(value))
  }

  removeItem(key) {
    this.values.delete(key)
  }
}

globalThis.localStorage = new MemoryStorage()

const pokemon = (name, status = 1, extra = {}) => ({
  pokemon: name,
  status,
  ...extra
})

const response = (body, status = 200) =>
  new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: body === null ? {} : { 'content-type': 'application/json' }
  })

const session = ({ revision = 1, runData, party = [], partner = null }) => ({
  session: {
    code: 'ABCD2345',
    name: 'Test link',
    game: 'red',
    revision,
    players: {
      a: { name: 'Red', runData },
      b: partner ? { name: 'Blue', runData: partner } : null
    },
    party
  }
})

const waitFor = async (predicate, timeout = 1500) => {
  const started = Date.now()
  while (!predicate()) {
    if (Date.now() - started > timeout) throw new Error('Timed out waiting')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

const linkRun = (runId, revision = 0) =>
  saveSoulLinkMetadata(runId, {
    code: 'ABCD2345',
    token: 'a'.repeat(43),
    role: 'a',
    revision
  })

test('creating a session sends the private creation key only as a header', async () => {
  const runId = 'create-key'
  const gameStore = writable(
    JSON.stringify({ 'Route 1': pokemon('bulbasaur') })
  )
  let call
  const client = createSoulLinkClient({
    runId,
    gameStore,
    pollInterval: 60_000,
    fetcher: async (url, options = {}) => {
      call = { url, options }
      return response({
        token: 'a'.repeat(43),
        role: 'a',
        ...session({
          runData: { 'Route 1': pokemon('bulbasaur') }
        })
      })
    }
  })

  await client.create({
    name: 'Test link',
    game: 'red',
    playerName: 'Red',
    creationKey: 'a-private-creation-key'
  })

  assert.equal(call.url, '/api/soullink/sessions')
  assert.equal(
    call.options.headers['x-soullink-create-key'],
    'a-private-creation-key'
  )
  assert.equal('creationKey' in JSON.parse(call.options.body), false)
  client.destroy()
})

test('restore fetches authority before allowing any outbound patch', async () => {
  const runId = 'restore-gate'
  linkRun(runId)
  const gameStore = writable(
    JSON.stringify({ 'Route 1': pokemon('stale-rattata') })
  )
  const calls = []
  const client = createSoulLinkClient({
    runId,
    gameStore,
    pollInterval: 60_000,
    fetcher: async (url, options = {}) => {
      calls.push({ url, options })
      return response(
        session({ runData: { 'Route 1': pokemon('bulbasaur') } })
      )
    }
  })

  await new Promise((resolve) => setTimeout(resolve, 250))
  assert.equal(calls.length, 0)

  await client.restore()
  await new Promise((resolve) => setTimeout(resolve, 250))
  assert.equal(calls.length, 1)
  assert.equal(calls[0].options.method, undefined)
  assert.equal(JSON.parse(get(gameStore))['Route 1'].pokemon, 'bulbasaur')
  client.destroy()
})

test('concurrent layout and page restores share one request', async () => {
  const runId = 'concurrent-restore'
  linkRun(runId)
  const initial = { 'Route 1': pokemon('bulbasaur') }
  const gameStore = writable(JSON.stringify(initial))
  let getCount = 0
  let resolveRestore
  const client = createSoulLinkClient({
    runId,
    gameStore,
    pollInterval: 60_000,
    fetcher: async () => {
      getCount += 1
      return new Promise((resolve) => {
        resolveRestore = () => resolve(response(session({ runData: initial })))
      })
    }
  })

  const layoutRestore = client.restore()
  const pageRestore = client.restore()

  await waitFor(() => Boolean(resolveRestore))
  assert.equal(getCount, 1)
  resolveRestore()

  const [layoutSession, pageSession] = await Promise.all([
    layoutRestore,
    pageRestore
  ])
  assert.equal(layoutSession.code, 'ABCD2345')
  assert.equal(pageSession.code, 'ABCD2345')
  assert.equal(getCount, 1)
  client.destroy()
})

test('encounter and party edits are classified and synchronized', async () => {
  const runId = 'edit-classification'
  linkRun(runId)
  const initial = {
    'Route 1': pokemon('bulbasaur'),
    'Route 2': pokemon('pidgey'),
    __team: ['Route 1']
  }
  const partner = {
    'Route 1': pokemon('charmander'),
    'Route 2': pokemon('rattata'),
    __team: ['Route 1']
  }
  const gameStore = writable(JSON.stringify(initial))
  const patches = []
  let revision = 1
  const client = createSoulLinkClient({
    runId,
    gameStore,
    pollInterval: 60_000,
    fetcher: async (_url, options = {}) => {
      if (options.method === 'PATCH') {
        const body = JSON.parse(options.body)
        patches.push(body)
        revision += 1
        return response(
          session({ revision, runData: body.runData, partner, party: body.partyChanged ? body.runData.__team : ['Route 1'] })
        )
      }
      return response(session({ revision, runData: initial, partner, party: ['Route 1'] }))
    }
  })

  await client.restore()
  gameStore.set(
    JSON.stringify({
      ...initial,
      'Route 1': pokemon('bulbasaur', 1, { nickname: 'Leaf' })
    })
  )
  await waitFor(() => patches.length === 1)
  assert.equal(patches[0].partyChanged, false)

  client.setParty(['Route 2', 'Route 1'])
  await waitFor(() => patches.length === 2)
  assert.equal(patches[1].partyChanged, true)
  assert.deepEqual(patches[1].runData.__team, ['Route 2', 'Route 1'])
  client.destroy()
})

test('an ambiguous PATCH failure retries the exact idempotent command', async () => {
  const runId = 'idempotent-retry'
  linkRun(runId)
  const initial = {
    'Route 1': pokemon('bulbasaur'),
    'Route 2': pokemon('pidgey'),
    __team: ['Route 1']
  }
  const partner = {
    'Route 1': pokemon('charmander'),
    'Route 2': pokemon('rattata'),
    __team: ['Route 1']
  }
  const gameStore = writable(JSON.stringify(initial))
  const patchBodies = []
  const client = createSoulLinkClient({
    runId,
    gameStore,
    pollInterval: 20,
    fetcher: async (_url, options = {}) => {
      if (options.method !== 'PATCH')
        return response(
          session({ revision: 1, runData: initial, partner, party: ['Route 1'] })
        )

      patchBodies.push(options.body)
      if (patchBodies.length === 1) throw new Error('Connection dropped')

      const body = JSON.parse(options.body)
      return response(
        session({
          revision: 3,
          runData: { ...body.runData, __team: ['Route 1'] },
          partner,
          party: ['Route 1']
        })
      )
    }
  })

  await client.restore()
  client.setParty(['Route 2'])
  await waitFor(() => patchBodies.length === 2)
  await new Promise((resolve) => setTimeout(resolve, 50))

  assert.equal(patchBodies[1], patchBodies[0])
  const command = JSON.parse(patchBodies[0])
  assert.match(command.mutationId, /^[A-Za-z0-9_-]{16,80}$/)
  assert.equal(command.baseRevision, 1)
  assert.deepEqual(JSON.parse(get(gameStore)).__team, ['Route 1'])
  client.destroy()
})

test('a party conflict keeps the server party and rebases encounter edits', async () => {
  const runId = 'party-revision-conflict'
  linkRun(runId)
  const initial = {
    'Route 1': pokemon('bulbasaur'),
    'Route 2': pokemon('pidgey'),
    __team: ['Route 1']
  }
  const partner = {
    'Route 1': pokemon('charmander'),
    'Route 2': pokemon('rattata'),
    __team: ['Route 1']
  }
  const gameStore = writable(JSON.stringify(initial))
  const patches = []
  const current = session({
    revision: 2,
    runData: initial,
    partner,
    party: ['Route 1']
  }).session
  const client = createSoulLinkClient({
    runId,
    gameStore,
    pollInterval: 20,
    fetcher: async (_url, options = {}) => {
      if (options.method !== 'PATCH')
        return response(
          session({ revision: 1, runData: initial, partner, party: ['Route 1'] })
        )

      const body = JSON.parse(options.body)
      patches.push(body)
      if (patches.length === 1)
        return response(
          {
            error: 'The shared party changed',
            reason: 'revision_conflict',
            session: current
          },
          409
        )

      return response(
        session({
          revision: 3,
          runData: body.runData,
          partner,
          party: ['Route 1']
        })
      )
    }
  })

  await client.restore()
  gameStore.set(
    JSON.stringify({
      ...initial,
      'Route 1': pokemon('bulbasaur', 1, { nickname: 'Rebased' }),
      __team: ['Route 2']
    })
  )
  await waitFor(() => patches.length === 2)
  await new Promise((resolve) => setTimeout(resolve, 100))

  assert.equal(patches.length, 2)
  assert.equal(patches[1].partyChanged, false)
  assert.equal(patches[1].baseRevision, 2)
  assert.equal(patches[1].runData['Route 1'].nickname, 'Rebased')
  assert.deepEqual(JSON.parse(get(gameStore)).__team, ['Route 1'])
  assert.equal(
    JSON.parse(get(gameStore))['Route 1'].nickname,
    'Rebased'
  )
  client.destroy()
})

test('a newer local edit survives an older in-flight patch response', async () => {
  const runId = 'inflight-generation'
  linkRun(runId)
  const initial = {
    'Route 1': pokemon('bulbasaur'),
    'Route 2': pokemon('pidgey'),
    __team: ['Route 1']
  }
  const partner = {
    'Route 1': pokemon('charmander'),
    'Route 2': pokemon('rattata'),
    __team: ['Route 1']
  }
  const gameStore = writable(JSON.stringify(initial))
  const patches = []
  let resolveFirstPatch
  const client = createSoulLinkClient({
    runId,
    gameStore,
    pollInterval: 60_000,
    fetcher: async (_url, options = {}) => {
      if (options.method !== 'PATCH')
        return response(session({ runData: initial, partner, party: ['Route 1'] }))

      const body = JSON.parse(options.body)
      patches.push(body)
      if (patches.length === 1) {
        return new Promise((resolve) => {
          resolveFirstPatch = () =>
            resolve(
              response(
                session({
                  revision: 2,
                  runData: body.runData,
                  partner,
                  party: ['Route 1']
                })
              )
            )
        })
      }

      return response(
        session({
          revision: 3,
          runData: body.runData,
          partner,
          party: body.runData.__team
        })
      )
    }
  })

  await client.restore()
  gameStore.set(
    JSON.stringify({
      ...initial,
      'Route 1': pokemon('bulbasaur', 1, { nickname: 'First' })
    })
  )
  await waitFor(() => patches.length === 1)

  gameStore.set(
    JSON.stringify({
      ...initial,
      'Route 1': pokemon('bulbasaur', 1, { nickname: 'Newest' }),
      __team: ['Route 2', 'Route 1']
    })
  )
  resolveFirstPatch()

  await waitFor(() => patches.length === 2, 2500)
  assert.equal(patches[1].runData['Route 1'].nickname, 'Newest')
  assert.deepEqual(patches[1].runData.__team, ['Route 2', 'Route 1'])
  assert.equal(patches[1].partyChanged, true)
  client.destroy()
})

test('a newer local epitaph survives an older linked-death response', async () => {
  const runId = 'inflight-death-metadata'
  linkRun(runId)
  const initial = {
    'Route 1': pokemon('bulbasaur', 5, {
      death: { epitaph: 'Original epitaph' }
    })
  }
  const gameStore = writable(JSON.stringify(initial))
  const patches = []
  let resolveFirstPatch
  const client = createSoulLinkClient({
    runId,
    gameStore,
    pollInterval: 60_000,
    fetcher: async (_url, options = {}) => {
      if (options.method !== 'PATCH')
        return response(session({ runData: initial }))

      const body = JSON.parse(options.body)
      patches.push(body)
      if (patches.length === 1) {
        return new Promise((resolve) => {
          resolveFirstPatch = () =>
            resolve(
              response(
                session({
                  revision: 2,
                  runData: body.runData
                })
              )
            )
        })
      }

      return response(
        session({
          revision: 3,
          runData: body.runData
        })
      )
    }
  })

  await client.restore()
  gameStore.set(
    JSON.stringify({
      'Route 1': pokemon('bulbasaur', 5, {
        nickname: 'First edit',
        death: { epitaph: 'Original epitaph' }
      })
    })
  )
  await waitFor(() => patches.length === 1)

  gameStore.set(
    JSON.stringify({
      'Route 1': pokemon('bulbasaur', 5, {
        nickname: 'First edit',
        death: { epitaph: 'Newest epitaph' }
      })
    })
  )
  resolveFirstPatch()

  await waitFor(() => patches.length === 2, 2500)
  assert.equal(
    JSON.parse(get(gameStore))['Route 1'].death.epitaph,
    'Newest epitaph'
  )
  assert.equal(
    patches[1].runData['Route 1'].death.epitaph,
    'Newest epitaph'
  )
  assert.equal(patches[1].runData['Route 1'].status, 5)
  client.destroy()
})

test('a duplicate restore cannot overwrite an already queued edit', async () => {
  const runId = 'duplicate-restore'
  linkRun(runId)
  const initial = {
    'Route 1': pokemon('bulbasaur'),
    __team: []
  }
  const gameStore = writable(JSON.stringify(initial))
  const calls = []
  let revision = 1
  const client = createSoulLinkClient({
    runId,
    gameStore,
    pollInterval: 60_000,
    fetcher: async (_url, options = {}) => {
      const method = options.method || 'GET'
      calls.push({ method, body: options.body && JSON.parse(options.body) })
      if (method === 'PATCH') {
        revision += 1
        return response(
          session({ revision, runData: calls.at(-1).body.runData })
        )
      }
      return response(session({ revision, runData: initial }))
    }
  })

  await client.restore()
  gameStore.set(
    JSON.stringify({
      ...initial,
      'Route 1': pokemon('bulbasaur', 1, { nickname: 'Newest' })
    })
  )
  await client.restore()

  await waitFor(() => calls.some((call) => call.method === 'PATCH'))
  const patch = calls.find((call) => call.method === 'PATCH')
  assert.equal(patch.body.runData['Route 1'].nickname, 'Newest')
  assert.equal(calls.filter((call) => call.method === 'GET').length, 1)
  client.destroy()
})

test('a missing session detaches the client and stops outbound retries', async () => {
  const runId = 'terminal-not-found'
  linkRun(runId)
  const initial = { 'Route 1': pokemon('bulbasaur') }
  const gameStore = writable(JSON.stringify(initial))
  const calls = []
  let state
  const client = createSoulLinkClient({
    runId,
    gameStore,
    pollInterval: 60_000,
    fetcher: async (_url, options = {}) => {
      calls.push(options.method || 'GET')
      if (calls.length === 1) return response(session({ runData: initial }))
      return response({ error: 'SoulLink session not found' }, 404)
    }
  })
  const unsubscribe = client.subscribe((value) => (state = value))

  await client.restore()
  await client.refresh()

  assert.equal(client.metadata, null)
  assert.equal(loadSoulLinkMetadata(runId), null)
  assert.equal(state.status, 'disconnected')
  assert.equal(state.session, null)
  assert.match(state.error, /ended/i)

  gameStore.set(
    JSON.stringify({
      ...initial,
      'Route 1': pokemon('bulbasaur', 1, { nickname: 'Local only' })
    })
  )
  await new Promise((resolve) => setTimeout(resolve, 250))
  assert.deepEqual(calls, ['GET', 'GET'])

  unsubscribe()
  client.destroy()
})

test('an offline edit survives a failed initial restore and patches after reconnect', async () => {
  const runId = 'offline-reconnect'
  linkRun(runId)
  const initial = { 'Route 1': pokemon('bulbasaur') }
  const gameStore = writable(JSON.stringify(initial))
  const patches = []
  let getCount = 0
  const client = createSoulLinkClient({
    runId,
    gameStore,
    pollInterval: 60_000,
    fetcher: async (_url, options = {}) => {
      if (options.method === 'PATCH') {
        const body = JSON.parse(options.body)
        patches.push(body)
        return response(session({ revision: 2, runData: body.runData }))
      }

      getCount += 1
      if (getCount === 1)
        return response({ error: 'Temporarily unavailable' }, 503)
      return response(session({ runData: initial }))
    }
  })

  await assert.rejects(client.restore(), /Temporarily unavailable/)
  gameStore.set(
    JSON.stringify({
      ...initial,
      'Route 1': pokemon('bulbasaur', 1, { nickname: 'Offline edit' })
    })
  )

  await client.refresh()
  await waitFor(() => patches.length === 1)

  assert.equal(
    JSON.parse(get(gameStore))['Route 1'].nickname,
    'Offline edit'
  )
  assert.equal(patches[0].runData['Route 1'].nickname, 'Offline edit')
  client.destroy()
})

test('a resolved end request cannot clear replacement metadata after destroy', async () => {
  const runId = 'end-destroy-resolve'
  linkRun(runId)
  const initial = { 'Route 1': pokemon('bulbasaur') }
  const gameStore = writable(JSON.stringify(initial))
  let resolveDelete
  const client = createSoulLinkClient({
    runId,
    gameStore,
    pollInterval: 60_000,
    fetcher: async (_url, options = {}) => {
      if (options.method === 'DELETE') {
        return new Promise((resolve) => {
          resolveDelete = () => resolve(response(null, 204))
        })
      }
      return response(session({ runData: initial }))
    }
  })

  await client.restore()
  const ending = client.endSession()
  await waitFor(() => Boolean(resolveDelete))
  client.destroy()
  saveSoulLinkMetadata(runId, {
    code: 'WXYZ2345',
    token: 'b'.repeat(43),
    role: 'b',
    revision: 1
  })
  resolveDelete()
  await ending

  assert.equal(loadSoulLinkMetadata(runId).token, 'b'.repeat(43))
})

test('a rejected end request cannot resurrect a destroyed client', async () => {
  const runId = 'end-destroy-reject'
  linkRun(runId)
  const initial = { 'Route 1': pokemon('bulbasaur') }
  const gameStore = writable(JSON.stringify(initial))
  const calls = []
  let rejectDelete
  const client = createSoulLinkClient({
    runId,
    gameStore,
    pollInterval: 20,
    fetcher: async (_url, options = {}) => {
      calls.push(options.method || 'GET')
      if (options.method === 'DELETE') {
        return new Promise((_resolve, reject) => {
          rejectDelete = () => reject(new Error('Delete failed'))
        })
      }
      return response(session({ runData: initial }))
    }
  })

  await client.restore()
  const ending = client.endSession()
  await waitFor(() => Boolean(rejectDelete))
  client.destroy()
  saveSoulLinkMetadata(runId, {
    code: 'WXYZ2345',
    token: 'b'.repeat(43),
    role: 'b',
    revision: 1
  })
  rejectDelete()
  await ending
  await new Promise((resolve) => setTimeout(resolve, 75))

  assert.equal(loadSoulLinkMetadata(runId).token, 'b'.repeat(43))
  assert.deepEqual(calls, ['GET', 'DELETE'])
})
