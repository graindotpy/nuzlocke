import assert from 'node:assert/strict'
import test from 'node:test'

import { createState, joinState, updateState } from './rules.js'

const pokemon = (name, status = 1) => ({ pokemon: name, status })

test('joining keeps only living encounter pairs in the shared party', () => {
  const created = createState({
    name: 'A',
    runData: {
      route1: pokemon('Bulbasaur'),
      route2: pokemon('Pidgey'),
      __team: ['route1', 'route2']
    }
  })

  const joined = joinState(created, {
    name: 'B',
    runData: {
      route1: pokemon('Charmander'),
      __team: []
    }
  })

  assert.deepEqual(joined.party, ['route1'])
  assert.deepEqual(joined.players.a.runData.__team, ['route1'])
  assert.deepEqual(joined.players.b.runData.__team, ['route1'])
})

test('missed and released encounters cannot occupy a party slot', () => {
  const created = createState({
    name: 'A',
    runData: {
      missed: pokemon('Pidgey', 4),
      released: pokemon('Rattata', 7),
      __team: ['missed', 'released']
    }
  })

  assert.deepEqual(created.party, [])
})

test('a party change becomes the ordered party on both players', () => {
  const state = joinState(
    createState({
      name: 'A',
      runData: {
        route1: pokemon('Bulbasaur'),
        route2: pokemon('Pidgey'),
        __team: ['route1']
      }
    }),
    {
      name: 'B',
      runData: {
        route1: pokemon('Charmander'),
        route2: pokemon('Rattata')
      }
    }
  )

  const updated = updateState(
    state,
    'b',
    { ...state.players.b.runData, __team: ['route2', 'route1', 'route2'] },
    true
  )

  assert.deepEqual(updated.party, ['route2', 'route1'])
  assert.deepEqual(updated.players.a.runData.__team, updated.party)
  assert.deepEqual(updated.players.b.runData.__team, updated.party)
})

test('death propagates to the linked encounter and removes its party slot', () => {
  const state = joinState(
    createState({
      name: 'A',
      runData: { route1: pokemon('Bulbasaur'), __team: ['route1'] }
    }),
    {
      name: 'B',
      runData: { route1: pokemon('Charmander') }
    }
  )

  const updated = updateState(state, 'a', {
    ...state.players.a.runData,
    route1: pokemon('Bulbasaur', 5)
  })

  assert.equal(updated.players.a.runData.route1.status, 5)
  assert.equal(updated.players.b.runData.route1.status, 5)
  assert.deepEqual(updated.party, [])
})

test('a stale client cannot resurrect a linked death', () => {
  const state = {
    version: 1,
    players: {
      a: { name: 'A', runData: { route1: pokemon('Bulbasaur', 5) } },
      b: { name: 'B', runData: { route1: pokemon('Charmander', 5) } }
    },
    party: []
  }

  const updated = updateState(
    state,
    'b',
    {
      route1: pokemon('Charmander', 1),
      __team: ['route1']
    },
    true
  )

  assert.equal(updated.players.b.runData.route1.status, 5)
  assert.deepEqual(updated.party, [])
})
