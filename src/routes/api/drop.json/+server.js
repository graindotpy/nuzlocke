import tiny from 'tinyurl'
import {
  boundedJsonErrorResponse,
  readBoundedJson
} from '$lib/server/bounded-json'

export async function POST ({ request }) {
  const { host } = new URL(request.url)

  let body
  try {
    body = await readBoundedJson(request)
  } catch (error) {
    return boundedJsonErrorResponse(error)
  }
  const url = await tiny.shorten(body.url)

  return new Response(JSON.stringify({
    url: url.replace('tinyurl.com', host + '/drop')
  }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json'
    }
  })
}
