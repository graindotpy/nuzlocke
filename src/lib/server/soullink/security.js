import { Buffer } from 'node:buffer'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
const CODE_LENGTH = 8

export const createInviteCode = () => {
  const random = randomBytes(CODE_LENGTH)
  let code = ''

  for (const byte of random) code += CODE_ALPHABET[byte % CODE_ALPHABET.length]
  return code
}

export const createMemberToken = () => randomBytes(32).toString('base64url')

export const hashToken = (token) =>
  createHash('sha256').update(token, 'utf8').digest('hex')

export const secretsMatch = (actual, expected) => {
  if (typeof actual !== 'string' || typeof expected !== 'string') return false

  const actualHash = Buffer.from(hashToken(actual), 'hex')
  const expectedHash = Buffer.from(hashToken(expected), 'hex')
  return timingSafeEqual(actualHash, expectedHash)
}

export const tokensMatch = (token, expectedHash) => {
  if (typeof token !== 'string' || typeof expectedHash !== 'string')
    return false

  const actual = Buffer.from(hashToken(token), 'hex')
  const expected = Buffer.from(expectedHash, 'hex')

  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

export const readBearerToken = (request) => {
  const value = request.headers.get('authorization') || ''
  const match = /^Bearer ([A-Za-z0-9_-]{32,128})$/.exec(value)
  return match?.[1] || null
}
