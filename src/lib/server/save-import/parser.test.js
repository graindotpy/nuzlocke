import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { Buffer } from 'node:buffer'
import { fileURLToPath } from 'node:url'
import process from 'node:process'
import { ReadableStream } from 'node:stream/web'
import test from 'node:test'

import {
  createPkhexParser,
  readSaveUpload,
  sanitiseParsedSave,
  SaveParserError
} from './parser.js'

const fixture = fileURLToPath(
  new URL('./fixtures/fake-parser.mjs', import.meta.url)
)

const parser = (options = {}) =>
  createPkhexParser({
    executable: process.execPath,
    commandArgs: [fixture],
    ...options
  })

test('reads and size-bounds a streamed save upload', async () => {
  const valid = new Request('http://localhost/api/import/save', {
    method: 'POST',
    body: Buffer.from('save'),
    duplex: 'half'
  })
  assert.deepEqual(
    await readSaveUpload(valid, { maxBytes: 4, timeoutMs: 1_000 }),
    Buffer.from('save')
  )

  const oversized = new Request('http://localhost/api/import/save', {
    method: 'POST',
    body: Buffer.from('large'),
    duplex: 'half'
  })
  await assert.rejects(
    readSaveUpload(oversized, { maxBytes: 4, timeoutMs: 1_000 }),
    (error) =>
      error instanceof SaveParserError &&
      error.status === 413 &&
      error.code === 'save_too_large'
  )
})

test('cancels a save upload that exceeds its deadline', async () => {
  let cancelled = false
  const body = new ReadableStream({
    cancel() {
      cancelled = true
    }
  })
  const request = new Request('http://localhost/api/import/save', {
    method: 'POST',
    body,
    duplex: 'half'
  })

  await assert.rejects(
    readSaveUpload(request, { maxBytes: 1024, timeoutMs: 25 }),
    (error) =>
      error instanceof SaveParserError &&
      error.status === 408 &&
      error.code === 'upload_timeout'
  )
  assert.equal(cancelled, true)
})

test('preserves request cancellation while a save is uploading', async () => {
  const controller = new AbortController()
  const request = new Request('http://localhost/api/import/save', {
    method: 'POST',
    body: new ReadableStream({}),
    duplex: 'half',
    signal: controller.signal
  })
  const pending = readSaveUpload(request, {
    maxBytes: 1024,
    timeoutMs: 10_000
  })
  controller.abort()

  await assert.rejects(
    pending,
    (error) =>
      error instanceof SaveParserError &&
      error.status === 499 &&
      error.code === 'request_cancelled'
  )
})

test('runs a parser through stdin and sanitises its JSON response', async () => {
  const result = await parser()(Buffer.from('valid'))

  assert.equal(result.save.versionName, 'Emerald')
  assert.equal(result.party[0].speciesName, 'Mudkip')
  assert.equal(result.party[0].hasOriginalMetLocation, false)
  assert.equal(result.party[0].originVersionName, 'Platinum')
  assert.equal(result.party[0].checksumValid, false)
  assert.deepEqual(result.party[0].source, { kind: 'party', index: 0 })
  assert.equal(result.party[0].ignored, undefined)
  assert.equal(result.boxes[0].pokemon[0].isShiny, true)
  assert.equal(result.source.sha256.length, 64)
})

test('does not expose application secrets to the parser process', async () => {
  const secretKey = 'SAV_IMPORT_TEST_SECRET'
  const previous = process.env[secretKey]
  process.env[secretKey] = 'must-not-be-inherited'
  let childEnvironment

  try {
    await parser({
      spawnProcess(executable, args, options) {
        childEnvironment = options.env
        return spawn(executable, args, options)
      }
    })(Buffer.from('valid'))
  } finally {
    if (previous == null) delete process.env[secretKey]
    else process.env[secretKey] = previous
  }

  assert.equal(childEnvironment[secretKey], undefined)
  assert.equal(childEnvironment.PATH, process.env.PATH)
})

test('maps an unrecognised save exit code to a safe client error', async () => {
  await assert.rejects(parser()(Buffer.from('invalid')), (error) => {
    assert.ok(error instanceof SaveParserError)
    assert.equal(error.status, 422)
    assert.equal(error.code, 'invalid_save')
    return true
  })
})

test('rejects invalid parser JSON', async () => {
  await assert.rejects(parser()(Buffer.from('bad-json')), (error) => {
    assert.ok(error instanceof SaveParserError)
    assert.equal(error.status, 502)
    assert.equal(error.code, 'invalid_parser_output')
    return true
  })
})

test('terminates a parser that exceeds its time budget', async () => {
  await assert.rejects(
    parser({ timeoutMs: 25 })(Buffer.from('hang')),
    (error) => {
      assert.ok(error instanceof SaveParserError)
      assert.equal(error.status, 504)
      assert.equal(error.code, 'parser_timeout')
      return true
    }
  )
})

test('terminates a parser when the request is cancelled', async () => {
  const controller = new AbortController()
  const pending = parser({ timeoutMs: 10_000 })(Buffer.from('hang'), {
    signal: controller.signal
  })
  controller.abort()

  await assert.rejects(pending, (error) => {
    assert.ok(error instanceof SaveParserError)
    assert.equal(error.status, 499)
    assert.equal(error.code, 'request_cancelled')
    return true
  })
})

test('rejects malformed DTOs before returning them to the browser', () => {
  assert.throws(
    () =>
      sanitiseParsedSave({
        schemaVersion: 1,
        save: { generation: 3 },
        party: [{ speciesId: 0 }],
        boxes: []
      }),
    (error) => error instanceof SaveParserError && error.status === 502
  )
})
