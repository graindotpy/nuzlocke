import {
  errorResponse,
  jsonResponse,
  normaliseCode,
  readJsonBody,
  RequestError,
  validatePatch,
  validateSince
} from '$lib/server/soullink/http'
import { readBearerToken } from '$lib/server/soullink/security'
import {
  deleteSession,
  patchSession,
  readSession
} from '$lib/server/soullink/service'

const authenticate = (request) => {
  const token = readBearerToken(request)
  if (!token) throw new RequestError(401, 'A SoulLink member token is required')
  return token
}

export async function GET({ request, params, url }) {
  try {
    const code = normaliseCode(params.code)
    const token = authenticate(request)
    const since = validateSince(url.searchParams.get('since'))
    const session = await readSession(code, token, since)

    if (!session)
      return new Response(null, {
        status: 204,
        headers: { 'cache-control': 'no-store' }
      })

    return jsonResponse({ session })
  } catch (error) {
    return errorResponse(error)
  }
}

export async function PATCH({ request, params }) {
  try {
    const code = normaliseCode(params.code)
    const token = authenticate(request)
    const patch = validatePatch(await readJsonBody(request))
    const session = await patchSession(code, token, patch)

    return jsonResponse({ session })
  } catch (error) {
    return errorResponse(error)
  }
}

export async function DELETE({ request, params }) {
  try {
    const code = normaliseCode(params.code)
    const token = authenticate(request)
    await deleteSession(code, token)

    return new Response(null, { status: 204 })
  } catch (error) {
    return errorResponse(error)
  }
}
