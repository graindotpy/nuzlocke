import {
  parseSaveFile,
  readSaveUpload,
  saveImportMaxBytes,
  saveImportMaxConcurrent,
  SaveParserError
} from '$lib/server/save-import/parser'

let activeUploads = 0

const jsonResponse = (body, status = 200, extraHeaders = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'cache-control': 'no-store',
      'content-type': 'application/json',
      ...extraHeaders
    }
  })

export async function POST({ request }) {
  try {
    const contentType = (request.headers.get('content-type') || '').toLowerCase()
    if (!contentType.startsWith('application/octet-stream'))
      throw new SaveParserError(415, 'invalid_content_type', 'Expected a binary save file')

    const maxBytes = saveImportMaxBytes()
    const contentLength = Number(request.headers.get('content-length'))
    if (Number.isFinite(contentLength) && contentLength > maxBytes)
      throw new SaveParserError(413, 'save_too_large', 'The save file is too large')

    if (activeUploads >= saveImportMaxConcurrent())
      throw new SaveParserError(429, 'parser_busy', 'The save importer is busy; try again shortly')

    activeUploads += 1
    try {
      const bytes = await readSaveUpload(request, { maxBytes })

      return jsonResponse(await parseSaveFile(bytes, { signal: request.signal }))
    } finally {
      activeUploads -= 1
    }
  } catch (error) {
    if (error instanceof SaveParserError)
      return jsonResponse(
        { error: error.message, code: error.code },
        error.status,
        error.status === 429 ? { 'retry-after': '5' } : {}
      )

    console.error('Save import failed', error)
    return jsonResponse(
      { error: 'The save importer is unavailable', code: 'import_unavailable' },
      503
    )
  }
}
