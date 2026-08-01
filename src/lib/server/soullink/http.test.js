import assert from 'node:assert/strict'
import test from 'node:test'

import { RequestError, validatePatch } from './http.js'

const expectBadRunData = (runData, message) => {
  assert.throws(
    () =>
      validatePatch({
        runData,
        mutationId: 'test-validation-mutation-1',
        baseRevision: 1
      }),
    (error) => error instanceof RequestError && error.message === message
  )
}

test('run data rejects excessive nesting', () => {
  let value = { pokemon: 'bulbasaur', status: 1 }
  for (let index = 0; index < 13; index += 1) value = { child: value }

  expectBadRunData(value, 'runData is nested too deeply')
})

test('run data rejects dangerous object keys and invalid numbers', () => {
  const unsafe = JSON.parse('{"route":{"constructor":{"pokemon":"x"}}}')
  expectBadRunData(unsafe, 'runData contains an invalid key')
  expectBadRunData(
    { route: { pokemon: 'bulbasaur', level: Infinity } },
    'runData contains an invalid number'
  )
})

test('normal tracker data remains valid', () => {
  const runData = {
    'Route 1': {
      pokemon: 'rattata',
      status: 1,
      death: { epitaph: 'Still remembered' }
    },
    __team: ['Route 1']
  }

  assert.deepEqual(
    validatePatch({
      runData,
      mutationId: 'normal-tracker-mutation-1',
      baseRevision: 3
    }),
    {
      runData,
      partyChanged: false,
      mutationId: 'normal-tracker-mutation-1',
      baseRevision: 3
    }
  )
})

test('patches require an idempotency key and base revision', () => {
  expectBadRunData(undefined, 'runData must be a JSON object')
  assert.throws(
    () =>
      validatePatch({
        runData: {},
        mutationId: 'too-short',
        baseRevision: 1
      }),
    (error) =>
      error instanceof RequestError && error.message === 'Invalid mutationId'
  )
  assert.throws(
    () =>
      validatePatch({
        runData: {},
        mutationId: 'valid-mutation-id-1',
        baseRevision: 0
      }),
    (error) =>
      error instanceof RequestError && error.message === 'Invalid baseRevision'
  )
})
