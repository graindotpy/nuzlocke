import { Buffer } from 'node:buffer'

export const DEFAULT_JSON_BODY_LIMIT = 1024 * 1024

export class BoundedJsonError extends Error {
  constructor(status, message) {
    super(message)
    this.name = 'BoundedJsonError'
    this.status = status
  }
}

export const readBoundedJson = async (
  request,
  maxBytes = DEFAULT_JSON_BODY_LIMIT
) => {
  const contentType = (request.headers.get('content-type') || '').toLowerCase()
  if (!contentType.startsWith('application/json'))
    throw new BoundedJsonError(415, 'Expected an application/json request')

  const contentLength = Number(request.headers.get('content-length'))
  if (Number.isFinite(contentLength) && contentLength > maxBytes)
    throw new BoundedJsonError(413, 'Request body is too large')

  const text = await request.text()
  if (Buffer.byteLength(text, 'utf8') > maxBytes)
    throw new BoundedJsonError(413, 'Request body is too large')

  try {
    return JSON.parse(text)
  } catch (_error) {
    throw new BoundedJsonError(400, 'Invalid JSON request body')
  }
}

export const boundedJsonErrorResponse = (error) =>
  new Response(error.message, {
    status: error instanceof BoundedJsonError ? error.status : 400
  })
