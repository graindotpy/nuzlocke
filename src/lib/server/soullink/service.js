import { getPool, withTransaction } from './db.js'
import { RequestError } from './http.js'
import { createState, joinState, updateState } from './rules.js'
import {
  createInviteCode,
  createMemberToken,
  hashToken,
  tokensMatch
} from './security.js'

const CREATE_ATTEMPTS = 5

const roleForToken = (row, token) => {
  if (tokensMatch(token, row.member_a_token_hash)) return 'a'
  if (tokensMatch(token, row.member_b_token_hash)) return 'b'
  throw new RequestError(401, 'Invalid SoulLink member token')
}

const publicSession = (row) => ({
  code: row.code,
  name: row.name,
  game: row.game,
  revision: Number(row.revision),
  players: row.state.players,
  party: row.state.party
})

export const createSession = async ({ name, game, playerName, runData }) => {
  const token = createMemberToken()
  const tokenHash = hashToken(token)
  const state = createState({ name: playerName, runData })

  for (let attempt = 0; attempt < CREATE_ATTEMPTS; attempt += 1) {
    const code = createInviteCode()

    try {
      const result = await getPool().query(
        `INSERT INTO soullink_sessions
          (code, name, game, state, member_a_token_hash, revision)
         VALUES ($1, $2, $3, $4::jsonb, $5, 1)
         RETURNING code, name, game, state, revision`,
        [code, name, game, JSON.stringify(state), tokenHash]
      )

      return {
        token,
        role: 'a',
        session: publicSession(result.rows[0])
      }
    } catch (error) {
      if (error?.code === '23505') continue
      throw error
    }
  }

  throw new Error('Could not allocate a unique SoulLink code')
}

export const joinSession = async ({ code, game, playerName, runData }) => {
  const token = createMemberToken()
  const tokenHash = hashToken(token)

  return withTransaction(async (client) => {
    const found = await client.query(
      `SELECT code, name, game, state, revision, member_b_token_hash
         FROM soullink_sessions
        WHERE code = $1
        FOR UPDATE`,
      [code]
    )
    const row = found.rows[0]

    if (!row) throw new RequestError(404, 'SoulLink session not found')
    if (row.member_b_token_hash)
      throw new RequestError(409, 'SoulLink session already has two players')
    if (row.game !== game)
      throw new RequestError(409, 'Both players must use the same game')

    const state = joinState(row.state, { name: playerName, runData })
    const result = await client.query(
      `UPDATE soullink_sessions
          SET state = $2::jsonb,
              member_b_token_hash = $3,
              revision = revision + 1,
              updated_at = NOW()
        WHERE code = $1
        RETURNING code, name, game, state, revision`,
      [code, JSON.stringify(state), tokenHash]
    )

    return {
      token,
      role: 'b',
      session: publicSession(result.rows[0])
    }
  })
}

export const readSession = async (code, token, since = null) => {
  const result = await getPool().query(
    `SELECT code, name, game, revision,
            CASE
              WHEN $2::bigint IS NULL OR revision > $2::bigint THEN state
              ELSE NULL
            END AS state,
            member_a_token_hash, member_b_token_hash
       FROM soullink_sessions
      WHERE code = $1`,
    [code, since]
  )
  const row = result.rows[0]

  if (!row) throw new RequestError(404, 'SoulLink session not found')
  roleForToken(row, token)
  if (!row.state) return null

  return publicSession(row)
}

export const patchSession = async (code, token, patch) =>
  withTransaction(async (client) => {
    const found = await client.query(
      `SELECT code, name, game, state, revision,
              member_a_token_hash, member_b_token_hash
         FROM soullink_sessions
        WHERE code = $1
        FOR UPDATE`,
      [code]
    )
    const row = found.rows[0]

    if (!row) throw new RequestError(404, 'SoulLink session not found')
    const role = roleForToken(row, token)
    if (row.state.lastMutationIds?.[role] === patch.mutationId)
      return publicSession(row)

    if (
      patch.partyChanged &&
      Number(row.revision) !== patch.baseRevision
    )
      throw new RequestError(409, 'The shared party changed', {
        reason: 'revision_conflict',
        session: publicSession(row)
      })

    const updatedState = updateState(
      row.state,
      role,
      patch.runData,
      patch.partyChanged
    )
    const state = {
      ...updatedState,
      lastMutationIds: {
        ...updatedState.lastMutationIds,
        [role]: patch.mutationId
      }
    }

    const result = await client.query(
      `UPDATE soullink_sessions
          SET state = $2::jsonb,
              revision = revision + 1,
              updated_at = NOW()
        WHERE code = $1
        RETURNING code, name, game, state, revision`,
      [code, JSON.stringify(state)]
    )

    return publicSession(result.rows[0])
  })

export const deleteSession = async (code, token) =>
  withTransaction(async (client) => {
    const found = await client.query(
      `SELECT code, member_a_token_hash, member_b_token_hash
         FROM soullink_sessions
        WHERE code = $1
        FOR UPDATE`,
      [code]
    )
    const row = found.rows[0]

    if (!row) throw new RequestError(404, 'SoulLink session not found')
    roleForToken(row, token)

    await client.query('DELETE FROM soullink_sessions WHERE code = $1', [code])
  })
