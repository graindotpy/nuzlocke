import process from 'node:process'

import {
  errorResponse,
  jsonResponse,
  RequestError,
  readJsonBody,
  validateCreate
} from '$lib/server/soullink/http'
import { secretsMatch } from '$lib/server/soullink/security'
import { createSession } from '$lib/server/soullink/service'

export async function POST({ request }) {
  try {
    const expectedKey = process.env.SOULLINK_CREATE_KEY || ''
    if (!/^[\x21-\x7e]{16,128}$/.test(expectedKey))
      throw new RequestError(503, 'SoulLink creation is not configured')

    const suppliedKey = request.headers.get('x-soullink-create-key') || ''
    if (!secretsMatch(suppliedKey, expectedKey))
      throw new RequestError(401, 'Invalid SoulLink creation key')

    const body = validateCreate(await readJsonBody(request))
    return jsonResponse(await createSession(body), 201)
  } catch (error) {
    return errorResponse(error)
  }
}
