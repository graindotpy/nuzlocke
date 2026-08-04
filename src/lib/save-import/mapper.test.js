import assert from 'node:assert/strict'
import test from 'node:test'

import {
  buildSaveImportReview,
  confirmSaveImport,
  getCompatibleTrackerGames,
  normaliseImportKey
} from './mapper.js'

const games = {
  red: { title: 'Red', gen: 'I', pid: 'red' },
  em: { title: 'Emerald', gen: 'III', pid: 'em' },
  fr: { title: 'Fire Red', gen: 'III', pid: 'fr', lid: 'frlg' },
  vi: { title: 'Violet', gen: 'IX', pid: 'vi', lid: 'sv' },
  hack: {
    title: 'Emerald But Harder',
    gen: 'romhack',
    pid: 'hack',
    patched: true
  }
}

const routes = [
  { type: 'route', name: 'Starter' },
  { type: 'gym', name: 'Route 101' },
  { type: 'route', name: 'Route 101' },
  { type: 'route', name: 'Petalburg Woods' },
  { type: 'route', name: 'Rustboro City' }
]

const pokemon = [
  { alias: 'treecko', name: 'Treecko', imgId: 252 },
  { alias: 'poochyena', name: 'Poochyena', imgId: 261 },
  { alias: 'mr-mime', name: 'Mr. Mime', imgId: 122 },
  { alias: 'farfetchd', name: 'Farfetch’d', imgId: 83 },
  { alias: 'zigzagoon', name: 'Zigzagoon', imgId: 263 },
  { alias: 'zigzagoon-galar', name: 'Zigzagoon', imgId: 10163 },
  { alias: 'growlithe', name: 'Growlithe', imgId: 58 },
  { alias: 'growlithe-hisui', name: 'Growlithe', imgId: 10229 }
]

const mon = (overrides = {}) => ({
  encryptionConstant: 100,
  personalityValue: 200,
  trainerId: 300,
  speciesId: 261,
  speciesName: 'Poochyena',
  formId: 0,
  formName: '',
  nickname: 'Bitey',
  natureId: 3,
  natureName: 'Adamant',
  isShiny: false,
  metLocationId: 16,
  metLocationName: 'Route 101',
  currentLevel: 4,
  ...overrides
})

const parsedSave = (overrides = {}) => ({
  game: 'Emerald',
  version: 'E',
  generation: 3,
  party: [],
  boxes: [],
  ...overrides
})

const review = (save, options = {}) =>
  buildSaveImportReview({
    parsedSave: save,
    games,
    trackerGameId: 'em',
    routes,
    pokemon,
    ...options
  })

test('normalisation handles punctuation, accents, and species gender aliases', () => {
  assert.equal(normaliseImportKey('Mr. Mime'), 'mrmime')
  assert.equal(normaliseImportKey('Flabébé'), 'flabebe')
  assert.equal(normaliseImportKey('Nidoran♀'), 'nidoranf')
})

test('game compatibility is limited to official Generation III-IX games', () => {
  const matches = getCompatibleTrackerGames({
    parsedSave: parsedSave(),
    games
  })

  assert.deepEqual(matches.map((game) => game.id), ['em'])
  assert.equal(matches[0].status, 'matched')
  assert.ok(!matches.some((game) => game.id === 'red'))
  assert.ok(!matches.some((game) => game.id === 'hack'))

  const unsupportedOfficialVersion = getCompatibleTrackerGames({
    parsedSave: {
      save: { generation: 9, versionName: 'Pokémon Legends: Z-A' },
      party: [],
      boxes: []
    },
    games
  })
  assert.deepEqual(unsupportedOfficialVersion, [])

  const generationOnly = getCompatibleTrackerGames({
    parsedSave: { save: { generation: 9 }, party: [], boxes: [] },
    games
  })
  assert.deepEqual(generationOnly.map((game) => game.id), ['vi'])
})

test('accepts the worker DTO contract with metadata nested under save', () => {
  const workerDto = {
    schemaVersion: 1,
    source: {
      sizeBytes: 131072,
      sha256: 'A'.repeat(64)
    },
    save: {
      generation: 3,
      versionId: 3,
      versionName: 'Emerald',
      trainerName: 'May',
      languageId: 2,
      languageName: 'English'
    },
    party: [
      {
        source: { kind: 'party', index: 0 },
        slot: 0,
        encryptionConstant: 1234,
        personalityValue: 5678,
        trainerId: 42,
        speciesId: 261,
        speciesName: 'Poochyena',
        formId: 0,
        formName: '',
        nickname: 'Bitey',
        isNicknamed: true,
        natureId: 3,
        natureName: 'Adamant',
        isShiny: false,
        isEgg: false,
        metLocationId: 16,
        metLocationName: 'Route 101',
        eggLocationId: 0,
        eggLocationName: '',
        currentLevel: 4
      }
    ],
    boxes: [
      {
        index: 0,
        name: 'Box 1',
        pokemon: [
          {
            source: { kind: 'box', box: 0, index: 0 },
            slot: 2,
            encryptionConstant: 4321,
            personalityValue: 8765,
            trainerId: 42,
            speciesId: 122,
            speciesName: 'Mr. Mime',
            formId: 0,
            formName: '',
            nickname: 'Mr. Mime',
            isNicknamed: false,
            natureId: 13,
            natureName: 'Jolly',
            isShiny: false,
            isEgg: false,
            metLocationId: 20,
            metLocationName: 'Rustboro City',
            eggLocationId: 0,
            eggLocationName: '',
            currentLevel: 10
          }
        ]
      }
    ],
    warnings: []
  }

  const matches = getCompatibleTrackerGames({ parsedSave: workerDto, games })
  assert.deepEqual(matches.map((game) => game.id), ['em'])

  const result = review(workerDto)
  assert.equal(result.compatibility.status, 'matched')
  assert.equal(result.canConfirm, true)
  assert.equal(result.entries[0].source.kind, 'party')
  assert.equal(result.entries[1].source.kind, 'box')
  assert.match(result.entries[1].id, /@box:0:slot:2$/)
  const run = confirmSaveImport(result)
  assert.deepEqual(run.__team, ['Route 101'])
  assert.equal(run['Rustboro City'].nickname, undefined)
})

test('default species names are not imported as nicknames', () => {
  const result = review(
    parsedSave({
      party: [
        mon({
          nickname: 'Poochyena',
          isNicknamed: false
        })
      ]
    })
  )

  assert.equal(result.entries[0].parsed.nickname, 'Poochyena')
  assert.equal(result.entries[0].parsed.isNicknamed, false)
  assert.equal(result.entries[0].proposedEncounter.nickname, undefined)
  assert.equal(confirmSaveImport(result)['Route 101'].nickname, undefined)

  const overridden = confirmSaveImport(result, {
    resolutions: {
      [result.entries[0].id]: { action: 'import', nickname: 'Bitey' }
    }
  })
  assert.equal(overridden['Route 101'].nickname, 'Bitey')
})

test('eggs always need an explicit review decision', () => {
  const result = review(
    parsedSave({
      party: [
        mon({
          isEgg: true,
          eggLocationId: 60002,
          eggLocationName: 'Day-Care Couple'
        })
      ]
    })
  )

  assert.equal(result.entries[0].parsed.isEgg, true)
  assert.ok(result.entries[0].issues.includes('egg'))
  assert.equal(result.entries[0].reviewState, 'needs-review')
  assert.equal(result.canConfirm, false)
  assert.throws(() => confirmSaveImport(result), /explicit resolution/)

  const run = confirmSaveImport(result, {
    resolutions: {
      [result.entries[0].id]: { action: 'import' }
    }
  })
  assert.equal(run['Route 101'].pokemon, 'poochyena')
})

test('transferred or checksum-invalid Pokémon always require review', () => {
  const result = review(
    parsedSave({
      save: { generation: 3, versionId: 3, versionName: 'Emerald' },
      party: [
        mon({
          hasOriginalMetLocation: false,
          originVersionId: 10,
          originVersionName: 'Platinum',
          checksumValid: false
        })
      ]
    })
  )

  assert.equal(result.entries[0].reviewState, 'needs-review')
  assert.deepEqual(
    result.entries[0].issues.filter((issue) =>
      [
        'missing-original-location',
        'invalid-checksum',
        'origin-game-mismatch'
      ].includes(issue)
    ),
    [
      'missing-original-location',
      'invalid-checksum',
      'origin-game-mismatch'
    ]
  )
})

test('review maps exact and normalised locations, aliases, nature, shiny, and party order', () => {
  const result = review(
    parsedSave({
      party: [
        mon({
          stableId: 'starter-id',
          speciesId: 252,
          speciesName: 'Treecko',
          nickname: 'Twig',
          metLocationName: 'Starter'
        }),
        mon({
          stableId: 'mime-id',
          speciesId: 122,
          speciesName: 'Mr Mime',
          nickname: 'Marcel',
          metLocationName: 'petalburg-woods',
          isShiny: true,
          natureId: 13,
          natureName: null
        })
      ],
      boxes: [
        {
          index: 0,
          name: 'Box 1',
          pokemon: [
            mon({
              stableId: 'duck-id',
              speciesId: 83,
              speciesName: "Farfetch'd",
              metLocationName: 'Rustboro City'
            })
          ]
        }
      ]
    })
  )

  assert.equal(result.canConfirm, true)
  assert.equal(result.summary.total, 3)
  assert.equal(result.entries[1].species.alias, 'mr-mime')
  assert.equal(result.entries[1].location.method, 'normalised')
  assert.match(result.entries[2].id, /^duck-id@box:0:slot:0$/)

  const run = confirmSaveImport(result)
  assert.deepEqual(run.__team, ['Starter', 'Petalburg Woods'])
  assert.deepEqual(run.Starter, {
    id: 0,
    pokemon: 'treecko',
    status: 1,
    location: 'Starter',
    nature: 'adamant',
    nickname: 'Twig'
  })
  assert.equal(run['Petalburg Woods'].pokemon, 'mr-mime')
  assert.equal(run['Petalburg Woods'].status, 6)
  assert.equal(run['Petalburg Woods'].nature, 'jolly')
  assert.equal(run['Rustboro City'].pokemon, 'farfetchd')
})

test('tracker encounter catalogs place starters in the Starter slot without rejecting evolutions', () => {
  const result = review(
    parsedSave({
      party: [
        mon({
          stableId: 'treecko-starter',
          speciesId: 252,
          speciesName: 'Treecko',
          metLocationName: 'Route 101'
        }),
        mon({
          stableId: 'evolved-catch',
          speciesId: 262,
          speciesName: 'Mightyena',
          metLocationName: 'Route 101'
        })
      ]
    }),
    {
      routes: [
        { type: 'route', name: 'Starter', encounters: ['treecko'] },
        { type: 'route', name: 'Route 101', encounters: ['poochyena'] }
      ],
      pokemon: [
        {
          alias: 'treecko',
          name: 'Treecko',
          imgId: 252,
          evoline: 'treecko'
        },
        {
          alias: 'poochyena',
          name: 'Poochyena',
          imgId: 261,
          evoline: 'poochyena'
        },
        {
          alias: 'mightyena',
          name: 'Mightyena',
          imgId: 262,
          evoline: 'poochyena'
        }
      ]
    }
  )

  assert.equal(result.entries[0].reviewState, 'ready')
  assert.equal(result.entries[0].location.key, 'Starter')
  assert.equal(result.entries[0].location.method, 'starter-encounter')
  assert.equal(result.entries[1].reviewState, 'ready')
  assert.equal(result.entries[1].location.key, 'Route 101')

  const run = confirmSaveImport(result)
  assert.deepEqual(run.__team, ['Starter', 'Route 101'])
})

test('a species outside a named route encounter catalog requires explicit review', () => {
  const result = review(
    parsedSave({
      party: [
        mon({
          speciesId: 122,
          speciesName: 'Mr Mime',
          metLocationName: 'Route 101'
        })
      ]
    }),
    {
      routes: [
        { type: 'route', name: 'Starter', encounters: ['treecko'] },
        { type: 'route', name: 'Route 101', encounters: ['poochyena'] }
      ]
    }
  )

  assert.equal(result.entries[0].location.status, 'unmatched')
  assert.equal(result.entries[0].reviewState, 'needs-review')
  assert.throws(() => confirmSaveImport(result), /explicit resolution/)

  const run = confirmSaveImport(result, {
    resolutions: {
      [result.entries[0].id]: {
        action: 'import',
        speciesAlias: 'mr-mime',
        locationKey: 'Route 101'
      }
    }
  })
  assert.equal(run['Route 101'].pokemon, 'mr-mime')
})

test('regional form names prefer the tracker form alias', () => {
  const result = review(
    parsedSave({
      party: [
        mon({
          speciesId: 263,
          speciesName: 'Zigzagoon',
          formId: 1,
          formName: 'Galarian',
          metLocationName: 'Route 101'
        })
      ]
    })
  )

  assert.equal(result.entries[0].species.alias, 'zigzagoon-galar')
  assert.equal(result.entries[0].species.method, 'form')

  const hisuian = review(
    parsedSave({
      party: [
        mon({
          speciesId: 58,
          speciesName: 'Growlithe',
          formId: 1,
          formName: 'Hisuian Form',
          metLocationName: 'Route 101'
        })
      ]
    })
  )
  assert.equal(hisuian.entries[0].species.alias, 'growlithe-hisui')
})

test('an unavailable nondefault form cannot silently fall back to its base species', () => {
  const result = review(
    parsedSave({
      party: [
        mon({
          speciesId: 25,
          speciesName: 'Pikachu',
          formId: 7,
          formName: 'World',
          metLocationName: 'Route 101'
        })
      ]
    })
  )

  assert.equal(result.entries[0].species.status, 'unmatched')
  assert.ok(result.entries[0].issues.includes('unmatched-species'))
  assert.equal(result.entries[0].reviewState, 'needs-review')
})

test('configured met-location ids map parser names that differ from tracker routes', () => {
  const result = review(
    parsedSave({
      party: [mon({ metLocationId: 777, metLocationName: 'Deep Forest' })]
    }),
    { locationAliases: { 'id:777': 'Petalburg Woods' } }
  )

  assert.equal(result.entries[0].location.key, 'Petalburg Woods')
  assert.equal(result.entries[0].location.method, 'configured-alias')
  assert.equal(result.canConfirm, true)
})

test('duplicate locations remain distinct review entries and require resolutions', () => {
  const result = review(
    parsedSave({
      party: [
        mon({ stableId: 'first', personalityValue: 1 }),
        mon({ stableId: 'second', personalityValue: 2 })
      ]
    })
  )

  assert.equal(result.entries.length, 2)
  assert.equal(result.conflicts.length, 1)
  assert.equal(result.summary.needsReview, 2)
  assert.throws(() => confirmSaveImport(result), /explicit resolution/)

  const first = result.entries[0].id
  const second = result.entries[1].id
  assert.throws(
    () =>
      confirmSaveImport(result, {
        resolutions: {
          [first]: { action: 'import' },
          [second]: { action: 'import' }
        }
      }),
    /resolve to the same location/
  )

  const run = confirmSaveImport(result, {
    resolutions: {
      [first]: { action: 'import' },
      [second]: {
        action: 'custom',
        locationName: 'Route 101 duplicate'
      }
    }
  })
  assert.equal(Object.values(run).filter((value) => value?.pokemon).length, 2)
  assert.equal(run.__custom.length, 1)
  assert.deepEqual(run.__team, ['Route 101', run.__custom[0].id])
})

test('unmatched Pokémon are not dropped and can only be skipped explicitly', () => {
  const result = review(
    parsedSave({
      party: [
        mon({
          stableId: 'unknown',
          speciesId: 9999,
          speciesName: 'MissingNo',
          metLocationName: 'Somewhere Else'
        })
      ],
      boxes: [
        {
          index: 2,
          name: 'Friends',
          pokemon: [mon({ stableId: 'known', personalityValue: 987 })]
        }
      ]
    })
  )

  assert.equal(result.summary.total, 2)
  assert.deepEqual(result.unmatched.species, [result.entries[0].id])
  assert.deepEqual(result.unmatched.locations, [result.entries[0].id])
  assert.throws(() => confirmSaveImport(result), /explicit resolution/)

  const run = confirmSaveImport(result, {
    resolutions: {
      [result.entries[0].id]: { action: 'skip' }
    }
  })
  assert.equal(run['Route 101'].pokemon, 'poochyena')
  assert.deepEqual(run.__team, [])
})

test('unmatched fields can be mapped during confirmation without overwriting', () => {
  const result = review(
    parsedSave({
      party: [
        mon({
          speciesId: 9999,
          speciesName: 'Mimey',
          metLocationName: 'Unknown place'
        })
      ]
    })
  )

  const run = confirmSaveImport(result, {
    resolutions: {
      [result.entries[0].id]: {
        action: 'import',
        speciesAlias: 'mr-mime',
        locationKey: 'Rustboro City'
      }
    }
  })
  assert.equal(run['Rustboro City'].pokemon, 'mr-mime')
  assert.deepEqual(run.__team, ['Rustboro City'])
})

test('generated custom locations receive distinct route indexes', () => {
  const result = review(
    parsedSave({
      party: [
        mon({ stableId: 'custom-one', metLocationName: 'Unknown one' }),
        mon({ stableId: 'custom-two', metLocationName: 'Unknown two' })
      ]
    })
  )

  const run = confirmSaveImport(result, {
    resolutions: Object.fromEntries(
      result.entries.map((entry, index) => [
        entry.id,
        { action: 'custom', locationName: `Imported ${index + 1}` }
      ])
    )
  })

  assert.equal(run.__custom.length, 2)
  assert.notEqual(run.__custom[0].index, run.__custom[1].index)
  assert.deepEqual(run.__team, run.__custom.map((location) => location.id))
})

test('incompatible tracker game and malformed parser collections block confirmation', () => {
  const mismatch = buildSaveImportReview({
    parsedSave: parsedSave({ party: [mon()] }),
    games,
    trackerGameId: 'vi',
    routes,
    pokemon
  })
  assert.equal(mismatch.compatibility.status, 'mismatch')
  assert.equal(mismatch.canConfirm, false)
  assert.throws(() => confirmSaveImport(mismatch), /incompatible/)

  const malformed = review(parsedSave({ party: {}, boxes: [] }))
  assert.ok(malformed.issues.some((issue) => issue.code === 'invalid-party'))
  assert.throws(() => confirmSaveImport(malformed), /blocking input issues/)

  const oversizedParty = review(
    parsedSave({
      party: Array.from({ length: 7 }, (_, index) =>
        mon({
          stableId: `party-${index}`,
          metLocationName: index === 0 ? 'Route 101' : `Unknown ${index}`
        })
      )
    })
  )
  assert.equal(oversizedParty.entries.length, 7)
  assert.ok(
    oversizedParty.issues.some((issue) => issue.code === 'invalid-party-size')
  )
  assert.throws(() => confirmSaveImport(oversizedParty), /blocking input issues/)
})
