import assert from 'node:assert/strict'
import test from 'node:test'

import {
  BoundedJsonError,
  readBoundedJson
} from '../bounded-json.js'

test('bounded JSON accepts a small JSON request', async () => {
  const request = new Request('http://localhost/test', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ok: true })
  })

  assert.deepEqual(await readBoundedJson(request, 64), { ok: true })
})

test('bounded JSON rejects declared and actual oversized bodies', async () => {
  const declared = new Request('http://localhost/test', {
    method: 'POST',
    headers: {
      'content-length': '65',
      'content-type': 'application/json'
    },
    body: '{}'
  })
  await assert.rejects(
    readBoundedJson(declared, 64),
    (error) => error instanceof BoundedJsonError && error.status === 413
  )

  const actual = new Request('http://localhost/test', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ value: 'x'.repeat(80) })
  })
  await assert.rejects(
    readBoundedJson(actual, 64),
    (error) => error instanceof BoundedJsonError && error.status === 413
  )
})
