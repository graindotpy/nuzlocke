import { Buffer } from 'node:buffer'

const MAX_BODY_BYTES = 1024 * 1024
const MAX_JSON_DEPTH = 12
const MAX_JSON_VALUES = 50000
const MAX_JSON_KEY_LENGTH = 256
const MAX_JSON_STRING_LENGTH = 250000
const UNSAFE_JSON_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

const jsonHeaders = {
  'content-type': 'application/json',
  'cache-control': 'no-store'
}

export class RequestError extends Error {
  constructor(status, message, details = null) {
    super(message)
    this.status = status
    this.details = details
  }
}

export const jsonResponse = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: jsonHeaders })

export const errorResponse = (error) => {
  if (error instanceof RequestError)
    return jsonResponse(
      { error: error.message, ...(error.details || {}) },
      error.status
    )

  console.error('SoulLink request failed', error)
  return jsonResponse({ error: 'The SoulLink service is unavailable' }, 503)
}

export const readJsonBody = async (request) => {
  const contentType = request.headers.get('content-type') || ''
  if (!contentType.toLowerCase().startsWith('application/json'))
    throw new RequestError(415, 'Expected an application/json request')

  const contentLength = Number(request.headers.get('content-length'))
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES)
    throw new RequestError(413, 'Request body is too large')

  const text = await request.text()
  if (Buffer.byteLength(text, 'utf8') > MAX_BODY_BYTES)
    throw new RequestError(413, 'Request body is too large')

  try {
    return JSON.parse(text)
  } catch (_error) {
    throw new RequestError(400, 'Invalid JSON request body')
  }
}

const isRecord = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const validateJsonTree = (root) => {
  const stack = [{ value: root, depth: 0 }]
  let values = 0

  while (stack.length) {
    const { value, depth } = stack.pop()
    values += 1
    if (values > MAX_JSON_VALUES)
      throw new RequestError(400, 'runData contains too many values')

    if (typeof value === 'number' && !Number.isFinite(value))
      throw new RequestError(400, 'runData contains an invalid number')
    if (
      typeof value === 'string' &&
      value.length > MAX_JSON_STRING_LENGTH
    )
      throw new RequestError(400, 'runData contains an oversized string')
    if (value === null || typeof value !== 'object') continue

    const entries = Array.isArray(value)
      ? value.map((child) => [null, child])
      : Object.entries(value)
    if (entries.length && depth >= MAX_JSON_DEPTH)
      throw new RequestError(400, 'runData is nested too deeply')

    for (const [key, child] of entries) {
      if (
        key !== null &&
        (key.length > MAX_JSON_KEY_LENGTH || UNSAFE_JSON_KEYS.has(key))
      )
        throw new RequestError(400, 'runData contains an invalid key')
      stack.push({ value: child, depth: depth + 1 })
    }
  }
}

const requiredText = (value, field, maxLength) => {
  if (typeof value !== 'string' || !value.trim())
    throw new RequestError(400, `${field} is required`)

  const result = value.trim()
  if (result.length > maxLength)
    throw new RequestError(400, `${field} is too long`)

  return result
}

const runData = (value) => {
  if (!isRecord(value))
    throw new RequestError(400, 'runData must be a JSON object')
  validateJsonTree(value)
  return value
}

export const validateCreate = (body) => {
  if (!isRecord(body)) throw new RequestError(400, 'Invalid request body')

  return {
    name: requiredText(body.name, 'name', 80),
    game: requiredText(body.game, 'game', 80),
    playerName: requiredText(body.playerName, 'playerName', 50),
    runData: runData(body.runData)
  }
}

export const normaliseCode = (value) => {
  const code = requiredText(value, 'code', 8).toUpperCase()
  if (!/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}$/.test(code))
    throw new RequestError(400, 'Invalid SoulLink code')
  return code
}

export const validateJoin = (body) => {
  if (!isRecord(body)) throw new RequestError(400, 'Invalid request body')

  return {
    code: normaliseCode(body.code),
    game: requiredText(body.game, 'game', 80),
    playerName: requiredText(body.playerName, 'playerName', 50),
    runData: runData(body.runData)
  }
}

export const validatePatch = (body) => {
  if (!isRecord(body)) throw new RequestError(400, 'Invalid request body')
  if (body.partyChanged !== undefined && typeof body.partyChanged !== 'boolean')
    throw new RequestError(400, 'partyChanged must be a boolean')
  if (
    typeof body.mutationId !== 'string' ||
    !/^[A-Za-z0-9_-]{16,80}$/.test(body.mutationId)
  )
    throw new RequestError(400, 'Invalid mutationId')

  const baseRevision = Number(body.baseRevision)
  if (!Number.isSafeInteger(baseRevision) || baseRevision < 1)
    throw new RequestError(400, 'Invalid baseRevision')

  return {
    runData: runData(body.runData),
    partyChanged: body.partyChanged === true,
    mutationId: body.mutationId,
    baseRevision
  }
}

export const validateSince = (value) => {
  if (value === null) return null
  if (!/^\d+$/.test(value)) throw new RequestError(400, 'Invalid revision')

  const revision = Number(value)
  if (!Number.isSafeInteger(revision))
    throw new RequestError(400, 'Invalid revision')
  return revision
}
