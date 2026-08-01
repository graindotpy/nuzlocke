import {
  errorResponse,
  jsonResponse,
  readJsonBody,
  validateJoin
} from '$lib/server/soullink/http'
import { joinSession } from '$lib/server/soullink/service'

export async function POST({ request }) {
  try {
    const body = validateJoin(await readJsonBody(request))
    return jsonResponse(await joinSession(body))
  } catch (error) {
    return errorResponse(error)
  }
}
