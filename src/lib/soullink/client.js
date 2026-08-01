import { writable } from 'svelte/store'

import { NuzlockeGroups } from '../data/status-groups.js'

export const SOULLINK_STORAGE_PREFIX = 'nuzlocke.soullink.'
export const DEFAULT_POLL_INTERVAL = 1500

const clients = new Map()
const hasLocalStorage = () => typeof localStorage !== 'undefined'

const initialState = () => ({
  status: 'disconnected',
  session: null,
  metadata: null,
  error: '',
  syncing: false,
  lastSyncedAt: null
})

const parseJson = (value, fallback = null) => {
  if (value === null || value === undefined || value === '') return fallback
  if (typeof value === 'object') return value

  try {
    return JSON.parse(value)
  } catch (_) {
    return fallback
  }
}

export const parseRunData = (value) => parseJson(value, {}) || {}

export const soulLinkStorageKey = (runId) =>
  `${SOULLINK_STORAGE_PREFIX}${runId}`

export const loadSoulLinkMetadata = (runId) => {
  if (!hasLocalStorage() || !runId) return null

  const value = parseJson(localStorage.getItem(soulLinkStorageKey(runId)))
  if (!value?.code || !value?.token || !['a', 'b'].includes(value?.role)) {
    return null
  }

  return {
    code: String(value.code).toUpperCase(),
    token: String(value.token),
    role: value.role,
    revision: Number(value.revision) || 0
  }
}

export const saveSoulLinkMetadata = (runId, metadata) => {
  if (!hasLocalStorage() || !runId || !metadata) return

  localStorage.setItem(
    soulLinkStorageKey(runId),
    JSON.stringify({
      code: String(metadata.code).toUpperCase(),
      token: metadata.token,
      role: metadata.role,
      revision: Number(metadata.revision) || 0
    })
  )
}

export const clearSoulLinkMetadata = (runId) => {
  if (!hasLocalStorage() || !runId) return
  localStorage.removeItem(soulLinkStorageKey(runId))
}

const normalisePlayer = (player) =>
  player
    ? {
        ...player,
        runData: parseRunData(player.runData)
      }
    : null

export const normaliseSoulLinkSession = (payload) => {
  const session = payload?.session || payload
  if (!session?.code) return null

  return {
    ...session,
    code: String(session.code).toUpperCase(),
    revision: Number(session.revision) || 0,
    players: {
      a: normalisePlayer(session.players?.a),
      b: normalisePlayer(session.players?.b)
    },
    party: Array.from(
      new Set(session.party || session.sharedParty || [])
    ).slice(0, 6)
  }
}

const isEncounter = (value) =>
  Boolean(value && typeof value === 'object' && value.pokemon)

export const isLivingEncounter = (encounter) =>
  isEncounter(encounter) &&
  NuzlockeGroups.Available.includes(Number(encounter.status))

const encounterKeys = (runData) =>
  Object.entries(parseRunData(runData))
    .filter(([key, value]) => !key.startsWith('__') && isEncounter(value))
    .map(([key]) => key)

export const deriveSoulLinkPairs = (sessionValue) => {
  const session = normaliseSoulLinkSession(sessionValue)
  if (!session) return []

  const playerA = session.players.a?.runData || {}
  const playerB = session.players.b?.runData || {}
  const keys = Array.from(
    new Set([...encounterKeys(playerA), ...encounterKeys(playerB)])
  )
  const partyIndex = new Map(session.party.map((key, index) => [key, index]))

  return keys.map((key) => {
    const a = isEncounter(playerA[key]) ? playerA[key] : null
    const b = isEncounter(playerB[key]) ? playerB[key] : null
    const complete = Boolean(a && b)
    const living = complete && isLivingEncounter(a) && isLivingEncounter(b)

    return {
      key,
      location:
        a?.customName || b?.customName || a?.location || b?.location || key,
      a,
      b,
      complete,
      living,
      inParty: partyIndex.has(key),
      partyIndex: partyIndex.has(key) ? partyIndex.get(key) : -1
    }
  })
}

const errorDetailsFromResponse = async (response) => {
  const payload = await response.json().catch(() => null)
  return {
    payload,
    message:
      payload?.message ||
      payload?.error ||
      `SoulLink request failed (${response.status})`
  }
}

const createMutationId = () => {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()

  return `${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2)}-${Math.random().toString(36).slice(2)}`.padEnd(16, '0')
}

/**
 * Keeps one local run synchronized with a SoulLink session.
 *
 * The returned client is deliberately independent of any page component. Once
 * created, it can continue polling while the user moves between app routes.
 */
export const createSoulLinkClient = ({
  runId,
  gameStore,
  fetcher,
  pollInterval = DEFAULT_POLL_INTERVAL
}) => {
  if (!runId)
    throw new Error('A run id is required to create a SoulLink client')
  if (!gameStore) throw new Error('A game store is required to sync SoulLink')

  const doFetch = fetcher || ((...args) => fetch(...args))
  const stateStore = writable(initialState())
  let state = initialState()
  let metadata = loadSoulLinkMetadata(runId)
  let latestRunData = {}
  let latestRunJson = ''
  let latestTeamJson = '[]'
  let applyingServerState = false
  let readyForOutbound = false
  let localGeneration = 0
  let localTeamGeneration = 0
  let patchInFlight = false
  let activeCommand = null
  let patchQueued = false
  let queuedPartyChange = false
  let retryCommand = null
  let connectionEpoch = 0
  let handshakeVersion = null
  let restoreInFlight = null
  let patchTimer
  let pollTimer
  let stopped = false

  const setState = (patch) => {
    state = { ...state, ...patch }
    stateStore.set(state)
  }

  const setMetadata = (next) => {
    metadata = next
    if (next) saveSoulLinkMetadata(runId, next)
    setState({ metadata: next })
  }

  const request = async (path, options = {}) => {
    const headers = { ...(options.headers || {}) }
    if (options.body) headers['content-type'] = 'application/json'
    if (metadata?.token) headers.authorization = `Bearer ${metadata.token}`

    const response = await doFetch(path, { ...options, headers })
    if (response.status === 204) return null
    if (!response.ok) {
      const details = await errorDetailsFromResponse(response)
      const error = new Error(details.message)
      error.status = response.status
      error.payload = details.payload
      throw error
    }
    return response.json()
  }

  const updateLocalRun = (runData) => {
    if (!runData) return

    const nextRunData = parseRunData(runData)
    const nextRunJson = JSON.stringify(nextRunData)
    if (nextRunJson === latestRunJson) return

    applyingServerState = true
    latestRunData = nextRunData
    latestRunJson = nextRunJson
    latestTeamJson = JSON.stringify(nextRunData.__team || [])
    gameStore.set(nextRunJson)
    applyingServerState = false
  }

  const mergeNewerLocalState = (serverRun, party) => {
    const merged = { ...latestRunData, __team: party }

    // Linked death is an invariant, so it must survive even when this browser
    // made another edit while the request was in flight.
    for (const [key, encounter] of Object.entries(serverRun || {})) {
      if (!isEncounter(encounter) || Number(encounter.status) !== 5) continue

      const localEncounter = merged[key]
      if (!localEncounter) {
        merged[key] = encounter
        continue
      }

      const death = localEncounter.death || encounter.death
      merged[key] = {
        ...localEncounter,
        status: 5,
        ...(death ? { death } : {})
      }
    }

    return merged
  }

  const acceptSession = (
    value,
    requestVersion = {
      generation: localGeneration,
      teamGeneration: localTeamGeneration,
      epoch: connectionEpoch
    }
  ) => {
    if (
      stopped ||
      !metadata ||
      requestVersion.epoch !== connectionEpoch
    )
      return false

    let session = normaliseSoulLinkSession(value)
    if (!session)
      throw new Error('The SoulLink server returned an invalid session')
    if (state.session && session.revision < state.session.revision) return false

    const hasNewerLocalEdit = localGeneration > requestVersion.generation
    const hasNewerTeamEdit =
      localTeamGeneration > requestVersion.teamGeneration
    const party = hasNewerTeamEdit
      ? Array.from(new Set(latestRunData.__team || [])).slice(0, 6)
      : session.party
    const ownRun = session.players?.[metadata?.role]?.runData
    const runToApply = hasNewerLocalEdit
      ? mergeNewerLocalState(ownRun, party)
      : ownRun && { ...ownRun, __team: party }

    if (hasNewerTeamEdit) session = { ...session, party }

    // Keep the page view consistent with the protected local run while a newer
    // change waits for its follow-up PATCH.
    if (runToApply && metadata?.role) {
      session = {
        ...session,
        players: {
          ...session.players,
          [metadata.role]: {
            ...session.players[metadata.role],
            runData: runToApply
          }
        }
      }
    }

    const nextMetadata = {
      ...metadata,
      code: session.code,
      revision: session.revision
    }
    setMetadata(nextMetadata)
    setState({
      status: 'connected',
      session,
      error: '',
      lastSyncedAt: Date.now()
    })

    if (runToApply) updateLocalRun(runToApply)

    readyForOutbound = true
    handshakeVersion = null
    if (hasNewerLocalEdit) {
      queuePatch(hasNewerTeamEdit)
    }
    return true
  }

  const schedulePoll = () => {
    clearTimeout(pollTimer)
    if (stopped || !metadata) return

    pollTimer = setTimeout(async () => {
      if (!patchInFlight && !patchQueued && !retryCommand)
        await refresh().catch(() => {})
      schedulePoll()
    }, pollInterval)
  }

  const flushPatch = async () => {
    clearTimeout(patchTimer)
    if (
      stopped ||
      !metadata ||
      patchInFlight ||
      (!patchQueued && !retryCommand)
    )
      return

    patchInFlight = true
    const command = retryCommand || (() => {
      patchQueued = false
      const partyChanged = queuedPartyChange
      queuedPartyChange = false
      const requestVersion =
        !readyForOutbound && handshakeVersion
          ? { ...handshakeVersion, epoch: connectionEpoch }
          : {
              generation: localGeneration,
              teamGeneration: localTeamGeneration,
              epoch: connectionEpoch
            }
      const payload = {
        runData: latestRunData,
        partyChanged,
        mutationId: createMutationId(),
        baseRevision: Math.max(
          1,
          Number(state.session?.revision || metadata.revision) || 1
        )
      }

      return {
        body: JSON.stringify(payload),
        requestVersion,
        partyChanged
      }
    })()
    activeCommand = command
    setState({ syncing: true })

    try {
      const result = await request(
        `/api/soullink/sessions/${encodeURIComponent(metadata.code)}`,
        {
          method: 'PATCH',
          body: command.body
        }
      )
      retryCommand = null
      acceptSession(result, command.requestVersion)
    } catch (error) {
      if (
        stopped ||
        !metadata ||
        command.requestVersion.epoch !== connectionEpoch
      ) {
        return
      }

      if (error?.status === 404) {
        disconnect('This SoulLink session has ended.')
        return
      }

      if (error?.status === 401) {
        disconnect('This device is no longer authorized for the SoulLink.')
        return
      }

      if (
        error?.status === 409 &&
        error?.payload?.reason === 'revision_conflict' &&
        error.payload.session
      ) {
        retryCommand = null
        // The server rejected the entire full-run PATCH, not just its party
        // ordering. Treat the command's encounter data as local intent that
        // still needs rebasing, while leaving teamGeneration unchanged so the
        // newer server party wins. A genuinely newer local party edit still
        // wins through the normal generation check.
        acceptSession(error.payload.session, {
          ...command.requestVersion,
          generation: command.requestVersion.generation - 1
        })
        return
      }

      // A transport or server failure is ambiguous: the database may have
      // committed the command before the response was lost. Retry its exact
      // ID/body so the server can make it a no-op. Newer local edits remain in
      // patchQueued and are sent as a fresh command afterwards.
      if (!error?.status || error.status >= 500) retryCommand = command
      else retryCommand = null
      setState({ error: error.message || 'Unable to synchronize SoulLink' })
    } finally {
      patchInFlight = false
      if (activeCommand === command) activeCommand = null
      if (command.requestVersion.epoch === connectionEpoch) {
        setState({ syncing: false })
      }
      if (
        (retryCommand || patchQueued) &&
        !stopped &&
        command.requestVersion.epoch === connectionEpoch
      ) {
        clearTimeout(patchTimer)
        patchTimer = setTimeout(
          flushPatch,
          retryCommand ? pollInterval : 200
        )
      }
    }
  }

  const queuePatch = (partyChanged = false) => {
    if (!metadata || stopped || !readyForOutbound) return
    patchQueued = true
    queuedPartyChange = queuedPartyChange || partyChanged
    clearTimeout(patchTimer)
    patchTimer = setTimeout(flushPatch, 200)
  }

  const unsubscribeGame = gameStore.subscribe((value) => {
    const nextRunData = parseRunData(value)
    const nextRunJson = JSON.stringify(nextRunData)
    const nextTeamJson = JSON.stringify(nextRunData.__team || [])
    if (nextRunJson === latestRunJson) return

    const hadLocalSnapshot = latestRunJson !== ''
    const partyChanged = hadLocalSnapshot && nextTeamJson !== latestTeamJson
    latestRunData = nextRunData
    latestRunJson = nextRunJson
    latestTeamJson = nextTeamJson

    if (hadLocalSnapshot && !applyingServerState) {
      localGeneration += 1
      if (partyChanged) localTeamGeneration += 1
      queuePatch(partyChanged)
    }
  })

  const refresh = async ({ initial = false } = {}) => {
    if (!metadata || stopped) return null
    if (initial) setState({ status: 'connecting', metadata, error: '' })

    const requestVersion =
      !readyForOutbound && handshakeVersion
        ? { ...handshakeVersion, epoch: connectionEpoch }
        : {
            generation: localGeneration,
            teamGeneration: localTeamGeneration,
            epoch: connectionEpoch
          }

    try {
      const suffix =
        !initial && state.session && metadata.revision
          ? `?since=${encodeURIComponent(metadata.revision)}`
          : ''
      const result = await request(
        `/api/soullink/sessions/${encodeURIComponent(metadata.code)}${suffix}`
      )
      if (
        stopped ||
        !metadata ||
        requestVersion.epoch !== connectionEpoch
      )
        return null

      if (result) acceptSession(result, requestVersion)
      else if (initial)
        throw new Error('The SoulLink session returned no state')
      else
        setState({ status: 'connected', error: '', lastSyncedAt: Date.now() })
      return state.session
    } catch (error) {
      if (
        stopped ||
        !metadata ||
        requestVersion.epoch !== connectionEpoch
      )
        return null

      if (error?.status === 404) {
        disconnect('This SoulLink session has ended.')
        return null
      }

      if (error?.status === 401) {
        disconnect('This device is no longer authorized for the SoulLink.')
        return null
      }

      setState({
        status: state.session ? 'connected' : 'error',
        error: error.message || 'Unable to connect to the SoulLink session'
      })
      throw error
    }
  }

  const connect = async (path, payload, headers = {}) => {
    stopped = false
    readyForOutbound = false
    retryCommand = null
    const epoch = ++connectionEpoch
    handshakeVersion = {
      generation: localGeneration,
      teamGeneration: localTeamGeneration,
      epoch
    }
    clearTimeout(pollTimer)
    clearTimeout(patchTimer)
    setState({ status: 'connecting', error: '' })

    try {
      const requestVersion = handshakeVersion
      const result = await request(path, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload)
      })
      const session = normaliseSoulLinkSession(result)
      if (stopped || epoch !== connectionEpoch) return null
      if (!result?.token || !result?.role || !session) {
        throw new Error('The SoulLink server returned an invalid response')
      }

      setMetadata({
        code: session.code,
        token: result.token,
        role: result.role,
        revision: session.revision
      })
      acceptSession(session, requestVersion)
      schedulePoll()
      return session
    } catch (error) {
      if (stopped || epoch !== connectionEpoch) return null
      setState({
        status: 'disconnected',
        error: error.message || 'Unable to connect to SoulLink'
      })
      throw error
    }
  }

  const create = ({ name, game, playerName, creationKey }) =>
    connect(
      '/api/soullink/sessions',
      {
        name,
        game,
        playerName,
        runData: latestRunData
      },
      { 'x-soullink-create-key': creationKey }
    )

  const join = ({ code, game, playerName }) =>
    connect('/api/soullink/sessions/join', {
      code: String(code || '')
        .trim()
        .toUpperCase(),
      game,
      playerName,
      runData: latestRunData
    })

  const runRestore = async () => {
    // Mounting the SoulLink page can ask the layout-owned client to restore a
    // second time. Concurrent callers share this operation so they cannot
    // advance the connection epoch and invalidate one another's response.
    stopped = false
    readyForOutbound = false
    connectionEpoch += 1
    const nextMetadata = loadSoulLinkMetadata(runId)
    const continuingHandshake = Boolean(
      handshakeVersion &&
        metadata?.code === nextMetadata?.code &&
        metadata?.token === nextMetadata?.token
    )
    metadata = nextMetadata
    if (!metadata) {
      handshakeVersion = null
      setState(initialState())
      return null
    }

    handshakeVersion = continuingHandshake
      ? { ...handshakeVersion, epoch: connectionEpoch }
      : {
          generation: localGeneration,
          teamGeneration: localTeamGeneration,
          epoch: connectionEpoch
        }

    setState({ metadata })
    try {
      return await refresh({ initial: true })
    } finally {
      schedulePoll()
    }
  }

  const restore = async () => {
    if (restoreInFlight) return restoreInFlight

    // Once authoritative, keep any queued local edit and let the normal
    // PATCH/poll cycle handle it without issuing another initial GET.
    if (!stopped && readyForOutbound && state.session && metadata) {
      schedulePoll()
      return state.session
    }

    const pending = runRestore()
    restoreInFlight = pending

    try {
      return await pending
    } finally {
      if (restoreInFlight === pending) restoreInFlight = null
    }
  }

  const setParty = (keys) => {
    const party = Array.from(new Set(keys || [])).slice(0, 6)
    const session = state.session

    if (session) {
      setState({ session: { ...session, party } })
    }
    gameStore.set(JSON.stringify({ ...latestRunData, __team: party }))
  }

  const disconnect = (error = '') => {
    stopped = true
    readyForOutbound = false
    connectionEpoch += 1
    handshakeVersion = null
    clearTimeout(patchTimer)
    clearTimeout(pollTimer)
    patchQueued = false
    queuedPartyChange = false
    retryCommand = null
    metadata = null
    clearSoulLinkMetadata(runId)
    setState({ ...initialState(), error })
  }

  const endSession = async () => {
    if (!metadata || stopped) return

    const sessionCode = metadata.code
    const startingTeamGeneration = localTeamGeneration
    const partyChangeWasQueued = Boolean(
      queuedPartyChange ||
        retryCommand?.partyChanged ||
        activeCommand?.partyChanged
    )
    stopped = true
    readyForOutbound = false
    const endEpoch = ++connectionEpoch
    handshakeVersion = null
    clearTimeout(patchTimer)
    clearTimeout(pollTimer)
    patchQueued = false
    queuedPartyChange = false
    retryCommand = null
    setState({ syncing: true, error: '' })

    try {
      // Do not race DELETE against an already-running PATCH. Its response could
      // otherwise arrive last and incorrectly revive local session state.
      while (patchInFlight) {
        await new Promise((resolve) => setTimeout(resolve, 25))
      }
      if (endEpoch !== connectionEpoch || !metadata) return

      patchQueued = false
      queuedPartyChange = false
      setState({ syncing: true })

      await request(
        `/api/soullink/sessions/${encodeURIComponent(sessionCode)}`,
        { method: 'DELETE' }
      )
      if (endEpoch !== connectionEpoch) return
      disconnect()
    } catch (error) {
      if (endEpoch !== connectionEpoch) return
      if (error?.status === 404) {
        disconnect()
        return
      }

      stopped = false
      readyForOutbound = Boolean(state.session)
      setState({
        syncing: false,
        error: error.message || 'Unable to end the SoulLink session'
      })
      queuePatch(
        partyChangeWasQueued ||
          localTeamGeneration > startingTeamGeneration
      )
      schedulePoll()
      throw error
    }
  }

  const destroy = () => {
    stopped = true
    readyForOutbound = false
    connectionEpoch += 1
    handshakeVersion = null
    clearTimeout(patchTimer)
    clearTimeout(pollTimer)
    retryCommand = null
    activeCommand = null
    restoreInFlight = null
    unsubscribeGame()
    clients.delete(runId)
  }

  return {
    subscribe: stateStore.subscribe,
    create,
    join,
    restore,
    refresh,
    setParty,
    disconnect,
    endSession,
    destroy,
    get metadata() {
      return metadata
    }
  }
}

/**
 * A cached client continues syncing after the SoulLink page is unmounted.
 */
export const getSoulLinkClient = (options) => {
  const existing = clients.get(options.runId)
  if (existing) return existing

  const client = createSoulLinkClient(options)
  clients.set(options.runId, client)
  return client
}

export const destroySoulLinkClient = (runId) => {
  clients.get(runId)?.destroy()
}
