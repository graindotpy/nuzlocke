const DEAD_STATUS = 5
const AVAILABLE_STATUSES = new Set([1, 2, 3, 6])
const MAX_PARTY_SIZE = 6
const MAX_LOCATION_KEY_LENGTH = 128

const isRecord = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const cloneRunData = (runData) => ({ ...runData })

const isLocationKey = (value) =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length <= MAX_LOCATION_KEY_LENGTH &&
  !value.startsWith('__')

export const normaliseParty = (party) => {
  if (!Array.isArray(party)) return []

  const seen = new Set()
  const result = []

  for (const locationKey of party) {
    if (!isLocationKey(locationKey) || seen.has(locationKey)) continue

    seen.add(locationKey)
    result.push(locationKey)
    if (result.length === MAX_PARTY_SIZE) break
  }

  return result
}

const encounterAt = (runData, locationKey) => {
  const encounter = runData?.[locationKey]
  return isRecord(encounter) && encounter.pokemon ? encounter : null
}

const isDead = (encounter) => Number(encounter?.status) === DEAD_STATUS

const isAvailable = (encounter) =>
  AVAILABLE_STATUSES.has(Number(encounter?.status))

const pairedLocationKeys = (playerA, playerB) => {
  if (!playerA || !playerB) return []

  return Object.keys(playerA.runData).filter(
    (locationKey) =>
      isLocationKey(locationKey) &&
      encounterAt(playerA.runData, locationKey) &&
      encounterAt(playerB.runData, locationKey)
  )
}

const propagateLinkedDeaths = (players) => {
  const playerA = players.a
  const playerB = players.b
  if (!playerA || !playerB) return players

  let runDataA = playerA.runData
  let runDataB = playerB.runData
  let changedA = false
  let changedB = false

  for (const locationKey of pairedLocationKeys(playerA, playerB)) {
    const encounterA = encounterAt(runDataA, locationKey)
    const encounterB = encounterAt(runDataB, locationKey)
    if (!isDead(encounterA) && !isDead(encounterB)) continue

    if (!isDead(encounterA)) {
      if (!changedA) runDataA = cloneRunData(runDataA)
      runDataA[locationKey] = { ...encounterA, status: DEAD_STATUS }
      changedA = true
    }

    if (!isDead(encounterB)) {
      if (!changedB) runDataB = cloneRunData(runDataB)
      runDataB[locationKey] = { ...encounterB, status: DEAD_STATUS }
      changedB = true
    }
  }

  if (!changedA && !changedB) return players

  return {
    a: changedA ? { ...playerA, runData: runDataA } : playerA,
    b: changedB ? { ...playerB, runData: runDataB } : playerB
  }
}

const isAvailablePair = (players, locationKey) => {
  const encounterA = encounterAt(players.a?.runData, locationKey)
  if (!encounterA || !isAvailable(encounterA)) return false

  // Before somebody joins, retain player A's intended party. Once joined, a
  // slot is valid only when both sides have a living encounter at that key.
  if (!players.b) return true

  const encounterB = encounterAt(players.b.runData, locationKey)
  return Boolean(encounterB && isAvailable(encounterB))
}

const applyParty = (players, party) => {
  const apply = (player) => {
    if (!player) return null
    return {
      ...player,
      runData: {
        ...player.runData,
        __team: [...party]
      }
    }
  }

  return {
    a: apply(players.a),
    b: apply(players.b)
  }
}

/**
 * Enforces the two server-owned SoulLink invariants:
 * - a death on either side is a death on both sides;
 * - the active team is one ordered list of paired location keys.
 */
export const reconcileState = (state, requestedParty = state.party) => {
  const players = propagateLinkedDeaths(state.players)
  const party = normaliseParty(requestedParty).filter((locationKey) =>
    isAvailablePair(players, locationKey)
  )

  return {
    version: 1,
    players: applyParty(players, party),
    party,
    lastMutationIds: {
      a:
        typeof state.lastMutationIds?.a === 'string'
          ? state.lastMutationIds.a
          : null,
      b:
        typeof state.lastMutationIds?.b === 'string'
          ? state.lastMutationIds.b
          : null
    }
  }
}

export const createState = ({ name, runData }) =>
  reconcileState(
    {
      version: 1,
      players: {
        a: { name, runData: cloneRunData(runData) },
        b: null
      },
      party: []
    },
    runData.__team
  )

export const joinState = (state, { name, runData }) =>
  reconcileState({
    ...state,
    players: {
      ...state.players,
      b: { name, runData: cloneRunData(runData) }
    }
  })

export const updateState = (state, role, runData, partyChanged = false) => {
  if (role !== 'a' && role !== 'b') throw new TypeError('Invalid member role')
  if (!state.players[role]) throw new TypeError('Member has not joined')

  const nextState = {
    ...state,
    players: {
      ...state.players,
      [role]: {
        ...state.players[role],
        runData: cloneRunData(runData)
      }
    }
  }

  return reconcileState(nextState, partyChanged ? runData.__team : state.party)
}
