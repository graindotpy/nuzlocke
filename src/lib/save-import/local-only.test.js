import assert from 'node:assert/strict'
import test from 'node:test'

import { excludeLocalOnlyRuns } from './local-only.js'

test('native save imports are excluded from analytics payloads', () => {
  const games = {
    native: { id: 'native', name: 'Imported save' },
    regular: { id: 'regular', name: 'Regular run' }
  }
  const data = {
    native: JSON.stringify({ __localOnly: true, route: { pokemon: 'mudkip' } }),
    regular: JSON.stringify({ route: { pokemon: 'treecko' } })
  }

  assert.deepEqual(excludeLocalOnlyRuns(games, (id) => data[id]), {
    regular: games.regular
  })
})
