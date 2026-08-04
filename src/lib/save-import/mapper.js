const REVIEW_SCHEMA_VERSION = 1

const MIN_GENERATION = 3
const MAX_GENERATION = 9

const RESERVED_RUN_KEYS = new Set([
  '__custom',
  '__hidden',
  '__localOnly',
  '__starter',
  '__team',
  '__teams',
  '__proto__',
  'constructor',
  'prototype'
])

const NATURES = [
  'hardy',
  'lonely',
  'brave',
  'adamant',
  'naughty',
  'bold',
  'docile',
  'relaxed',
  'impish',
  'lax',
  'timid',
  'hasty',
  'serious',
  'jolly',
  'naive',
  'modest',
  'mild',
  'quiet',
  'bashful',
  'rash',
  'calm',
  'gentle',
  'sassy',
  'careful',
  'quirky'
]

// PKHeX commonly serialises GameVersion using the short values in this table.
// The title aliases also make the matcher work with human-readable parser output.
const GAME_ALIASES = {
  ruby: ['ruby', 'r'],
  saph: ['sapphire', 'saph', 's'],
  em: ['emerald', 'em', 'e'],
  fr: ['firered', 'fire red', 'fr'],
  lg: ['leafgreen', 'leaf green', 'lg'],
  d: ['diamond', 'd'],
  p: ['pearl', 'p'],
  pt: ['platinum', 'pt'],
  hg: ['heartgold', 'heart gold', 'hg'],
  ss: ['soulsilver', 'soul silver', 'ss'],
  bl: ['black', 'black1', 'b'],
  wh: ['white', 'white1', 'w'],
  bl2: ['black2', 'black 2', 'b2'],
  wh2: ['white2', 'white 2', 'w2'],
  x: ['x'],
  y: ['y'],
  or: ['omegaruby', 'omega ruby', 'or'],
  as: ['alphasapphire', 'alpha sapphire', 'as'],
  sun: ['sun', 'sn'],
  moon: ['moon', 'mn'],
  usun: ['ultrasun', 'ultra sun', 'us'],
  umoon: ['ultramoon', 'ultra moon', 'um'],
  sw: ['sword', 'sw'],
  sh: ['shield', 'sh'],
  bd: ['brilliantdiamond', 'brilliant diamond', 'bd'],
  sp: ['shiningpearl', 'shining pearl', 'sp'],
  sc: ['scarlet', 'sl', 'sc'],
  vi: ['violet', 'vl', 'vi']
}

const isRecord = (value) =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value))

const asText = (value) =>
  typeof value === 'string' || typeof value === 'number'
    ? String(value).trim()
    : ''

const unique = (values) => [...new Set(values.filter(Boolean))]

/**
 * Normalises display names without attempting fuzzy matching. Punctuation,
 * accents, whitespace, and the two Nidoran gender glyphs are canonicalised.
 */
export const normaliseImportKey = (value) =>
  asText(value)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/♀/g, 'f')
    .replace(/♂/g, 'm')
    .replace(/&/g, 'and')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')

const parseGeneration = (value) => {
  if (typeof value === 'number' && Number.isInteger(value)) return value

  const text = asText(value).toUpperCase().replace(/^GEN(?:ERATION)?\s*/, '')
  if (/^[0-9]+$/.test(text)) return Number(text)

  return (
    {
      I: 1,
      II: 2,
      III: 3,
      IV: 4,
      V: 5,
      VI: 6,
      VII: 7,
      VIII: 8,
      IX: 9
    }[text] || null
  )
}

const gameEntries = (games) => {
  if (Array.isArray(games)) {
    return games
      .map((game) => [asText(game?.id || game?.key), game])
      .filter(([id, game]) => id && isRecord(game))
  }

  return isRecord(games) ? Object.entries(games) : []
}

const officialTrackerGames = (games) =>
  gameEntries(games)
    .map(([id, game]) => ({
      id,
      title: asText(game.title || game.name || id),
      generation: parseGeneration(game.gen || game.generation),
      pid: asText(game.pid),
      lid: asText(game.lid),
      raw: game
    }))
    .filter(
      (game) =>
        game.generation >= MIN_GENERATION &&
        game.generation <= MAX_GENERATION &&
        game.raw.patched !== true &&
        normaliseImportKey(game.raw.gen) !== 'romhack'
    )

const parsedGameInfo = (parsedSave) => {
  const nested = isRecord(parsedSave?.game) ? parsedSave.game : {}
  const save = isRecord(parsedSave?.save) ? parsedSave.save : {}
  const values = [
    isRecord(parsedSave?.game) ? null : parsedSave?.game,
    parsedSave?.version,
    parsedSave?.gameVersion,
    parsedSave?.versionName,
    save.versionId,
    save.versionName,
    save.gameVersion,
    nested.id,
    nested.name,
    nested.title,
    nested.version
  ]
    .map(asText)
    .filter(Boolean)

  const tokens = unique(
    values.flatMap((value) => {
      const withoutPokemon = value.replace(/^pok[eé]mon\s*/i, '')
      return [normaliseImportKey(value), normaliseImportKey(withoutPokemon)]
    })
  )

  const generation = parseGeneration(
    parsedSave?.generation ||
      parsedSave?.formatGeneration ||
      parsedSave?.saveGeneration ||
      save.generation ||
      save.formatGeneration ||
      nested.generation ||
      nested.gen
  )

  return {
    values,
    tokens,
    generation,
    hasExplicitVersion: values.some((value) => /[a-z]/i.test(value))
  }
}

const aliasesForGame = (game) =>
  unique(
    [
      game.id,
      game.title,
      game.pid,
      game.lid,
      ...(GAME_ALIASES[game.id] || [])
    ].map(normaliseImportKey)
  )

const compatibilityForGame = (parsed, game, officialGames) => {
  const exactGameIds = officialGames
    .filter((candidate) =>
      aliasesForGame(candidate).some((alias) => parsed.tokens.includes(alias))
    )
    .map((candidate) => candidate.id)

  const exact = exactGameIds.includes(game.id)
  const generationMatch =
    parsed.generation == null || parsed.generation === game.generation
  const hasDetection = exactGameIds.length > 0
  const compatible = hasDetection
    ? exact
    : !parsed.hasExplicitVersion && generationMatch

  let status = 'unknown'
  if (exact) status = 'matched'
  else if (hasDetection || parsed.hasExplicitVersion || !generationMatch)
    status = 'mismatch'
  else if (parsed.generation != null) status = 'generation-match'

  return {
    status,
    compatible,
    detectedGameIds: exactGameIds,
    parsedGeneration: parsed.generation,
    trackerGeneration: game.generation
  }
}

/**
 * Returns the official Generation III-IX tracker games compatible with a
 * parser DTO. Exact version matches are preferred; generation is the fallback.
 */
export const getCompatibleTrackerGames = ({ parsedSave, games }) => {
  const parsed = parsedGameInfo(parsedSave || {})
  const officialGames = officialTrackerGames(games)

  return officialGames
    .map((game) => ({
      id: game.id,
      title: game.title,
      generation: game.generation,
      ...compatibilityForGame(parsed, game, officialGames)
    }))
    .filter((game) => game.compatible)
    .sort((a, b) => {
      const rank = { matched: 0, 'generation-match': 1, unknown: 2 }
      return (
        (rank[a.status] ?? 9) - (rank[b.status] ?? 9) ||
        a.title.localeCompare(b.title)
      )
    })
}

const valueForSelectedGame = (source, game) => {
  if (Array.isArray(source)) return source
  if (!isRecord(source)) return null

  for (const key of [game.id, game.pid, game.lid]) {
    if (key && source[key] != null) return source[key]
  }

  return null
}

const selectedCatalog = (direct, byGame, game, name) => {
  const value = direct || valueForSelectedGame(byGame, game)
  if (!value) throw new TypeError(`${name} catalog is required for ${game.id}`)
  return value
}

const safeRunKey = (key) => {
  const value = asText(key)
  return Boolean(value && !RESERVED_RUN_KEYS.has(value))
}

const routeCatalog = (routes) => {
  const list = Array.isArray(routes)
    ? routes
    : Array.isArray(routes?.routes)
      ? routes.routes
      : []

  const result = []
  const seen = new Set()

  list.forEach((route, index) => {
    if (!isRecord(route) || (route.type && route.type !== 'route')) return
    const key = asText(route.key || route.location || route.name)
    if (!safeRunKey(key) || seen.has(key)) return
    seen.add(key)
    result.push({
      key,
      name: asText(route.name || route.location || key),
      index: Number.isInteger(route.index) ? route.index : index,
      encounterAliases: unique(
        (Array.isArray(route.encounters) ? route.encounters : [])
          .map((encounter) =>
            asText(
              isRecord(encounter)
                ? encounter.alias || encounter.slug || encounter.name
                : encounter
            )
          )
          .filter(Boolean)
      )
    })
  })

  return result
}

const pokemonCatalog = (pokemon) => {
  let list = []
  if (Array.isArray(pokemon)) list = pokemon
  else if (Array.isArray(pokemon?.pokemon)) list = pokemon.pokemon
  else if (isRecord(pokemon?.aliasMap)) list = Object.values(pokemon.aliasMap)
  else if (isRecord(pokemon)) list = Object.values(pokemon)

  const result = []
  const seen = new Set()
  for (const item of list) {
    if (!isRecord(item)) continue
    const alias = asText(item.alias || item.slug || item.key || item.id)
    if (!alias || seen.has(alias)) continue
    seen.add(alias)
    result.push({
      alias,
      name: asText(item.label || item.name || alias),
      evolutionLine: asText(item.evoline || alias),
      speciesIds: unique(
        [item.speciesId, item.dexNumber, item.nationalDex, item.imgId]
          .filter((id) => Number.isInteger(Number(id)) && Number(id) < 10000)
          .map(String)
      )
    })
  }

  const duplicateNames = result.reduce((counts, pokemon) => {
    const key = normaliseImportKey(pokemon.name)
    counts.set(key, (counts.get(key) || 0) + 1)
    return counts
  }, new Map())

  return result.map((pokemon) =>
    duplicateNames.get(normaliseImportKey(pokemon.name)) > 1
      ? { ...pokemon, name: `${pokemon.name} — ${pokemon.alias}` }
      : pokemon
  )
}

const addToIndex = (index, key, value) => {
  if (!key) return
  const values = index.get(key) || []
  if (!values.some((candidate) => candidate.alias === value.alias)) {
    index.set(key, values.concat(value))
  }
}

const makePokemonIndexes = (catalog) => {
  const exact = new Map()
  const normalised = new Map()
  const speciesId = new Map()

  for (const pokemon of catalog) {
    addToIndex(exact, pokemon.alias.toLowerCase(), pokemon)
    addToIndex(exact, pokemon.name.toLowerCase(), pokemon)
    addToIndex(normalised, normaliseImportKey(pokemon.alias), pokemon)
    addToIndex(normalised, normaliseImportKey(pokemon.name), pokemon)
    pokemon.speciesIds.forEach((id) => addToIndex(speciesId, id, pokemon))
  }

  return { exact, normalised, speciesId }
}

const aliasConfigForGame = (aliases, game) => {
  if (!isRecord(aliases)) return {}
  const nested = valueForSelectedGame(aliases, game)
  return isRecord(nested) ? nested : aliases
}

const configuredAlias = (config, id, name) => {
  for (const key of [
    id == null ? '' : `id:${id}`,
    id == null ? '' : String(id),
    asText(name),
    normaliseImportKey(name)
  ]) {
    if (key && Object.prototype.hasOwnProperty.call(config, key)) {
      return config[key]
    }
  }
  return null
}

const asAliasTargets = (value) =>
  (Array.isArray(value) ? value : [value]).map(asText).filter(Boolean)

const findRoutes = (targets, catalog) => {
  const result = []
  for (const target of targets) {
    const exact = catalog.filter(
      (route) => route.key === target || route.name === target
    )
    const matches = exact.length
      ? exact
      : catalog.filter(
          (route) =>
            normaliseImportKey(route.key) === normaliseImportKey(target) ||
            normaliseImportKey(route.name) === normaliseImportKey(target)
        )
    matches.forEach((route) => {
      if (!result.some((candidate) => candidate.key === route.key)) {
        result.push(route)
      }
    })
  }
  return result
}

const routeAllowsSpecies = (route, species, pokemonByAlias) => {
  if (!route.encounterAliases.length || species.status !== 'matched') return true

  const speciesKey = normaliseImportKey(species.alias)
  if (
    route.encounterAliases.some(
      (alias) => normaliseImportKey(alias) === speciesKey
    )
  ) {
    return true
  }

  const pokemon = pokemonByAlias.get(speciesKey)
  const evolutionLine = normaliseImportKey(pokemon?.evolutionLine)
  if (!evolutionLine) return false

  return route.encounterAliases.some((alias) => {
    const aliasKey = normaliseImportKey(alias)
    if (aliasKey === evolutionLine) return true

    const encounter = pokemonByAlias.get(aliasKey)
    return (
      encounter &&
      normaliseImportKey(encounter.evolutionLine) === evolutionLine
    )
  })
}

const matchLocation = (mon, routes, aliases, species, pokemonByAlias) => {
  const id = mon.metLocationId
  const name = asText(mon.metLocationName)
  const configured = configuredAlias(aliases, id, name)

  let method = null
  let candidates = []

  if (configured != null) {
    method = 'configured-alias'
    candidates = findRoutes(asAliasTargets(configured), routes)
  } else if (name) {
    candidates = routes.filter(
      (route) => route.key === name || route.name === name
    )
    method = candidates.length ? 'exact' : 'normalised'
    if (!candidates.length) {
      const key = normaliseImportKey(name)
      candidates = routes.filter(
        (route) =>
          normaliseImportKey(route.key) === key ||
          normaliseImportKey(route.name) === key
      )
    }
  }

  if (
    candidates.length &&
    species.status === 'matched' &&
    method !== 'configured-alias'
  ) {
    const compatibleCandidates = candidates.filter((route) =>
      routeAllowsSpecies(route, species, pokemonByAlias)
    )

    if (!compatibleCandidates.length) {
      const starterCandidates = routes.filter(
        (route) =>
          [route.key, route.name].some(
            (value) => normaliseImportKey(value) === 'starter'
          ) &&
          route.encounterAliases.length > 0 &&
          routeAllowsSpecies(route, species, pokemonByAlias)
      )
      if (starterCandidates.length === 1) {
        candidates = starterCandidates
        method = 'starter-encounter'
      } else {
        candidates = []
      }
    } else {
      candidates = compatibleCandidates
    }
  }

  if (candidates.length === 1) {
    return {
      status: 'matched',
      key: candidates[0].key,
      name: candidates[0].name,
      routeIndex: candidates[0].index,
      method,
      metLocationId: id ?? null,
      metLocationName: name || null,
      candidates: candidates.map((route) => route.key)
    }
  }

  return {
    status: candidates.length ? 'ambiguous' : 'unmatched',
    key: null,
    name: null,
    routeIndex: null,
    method,
    metLocationId: id ?? null,
    metLocationName: name || null,
    candidates: candidates.map((route) => route.key)
  }
}

const canonicalFormName = (value) => {
  const form = asText(value)
    .replace(/\s+(?:form|forme)$/i, '')

  const regional = {
    alola: 'alola',
    alolan: 'alola',
    galar: 'galar',
    galarian: 'galar',
    hisui: 'hisui',
    hisuian: 'hisui',
    paldea: 'paldea',
    paldean: 'paldea'
  }[form.toLowerCase()]

  if (/^(|none|normal|default|0)$/i.test(form)) return ''
  if (/^female$/i.test(form)) return 'f'
  if (/^male$/i.test(form)) return 'm'
  return regional || form
}

const speciesNames = (mon) =>
  unique(
    [mon.alias, mon.speciesName, typeof mon.species === 'string' && mon.species]
      .map(asText)
      .filter(Boolean)
  )

const formedSpeciesKeys = (mon) => {
  const form = canonicalFormName(mon.formName)
  const values = []

  for (const name of speciesNames(mon)) {
    if (form) values.push(normaliseImportKey(`${name}-${form}`))
    const regional = /^(alolan|galarian|hisuian|paldean)\s+(.+)$/i.exec(name)
    if (regional) {
      values.push(
        normaliseImportKey(
          `${regional[2]}-${canonicalFormName(regional[1])}`
        )
      )
    }
  }

  return unique(values)
}

const pokemonMatchesForTargets = (targets, indexes) => {
  const result = []
  for (const target of targets) {
    const exact = indexes.exact.get(target.toLowerCase()) || []
    const normalised = indexes.normalised.get(normaliseImportKey(target)) || []
    for (const pokemon of exact.concat(normalised)) {
      if (!result.some((candidate) => candidate.alias === pokemon.alias)) {
        result.push(pokemon)
      }
    }
  }
  return result
}

const matchSpecies = (mon, indexes, aliases) => {
  const names = speciesNames(mon)
  const speciesId = mon.speciesId ??
    (typeof mon.species === 'number' ? mon.species : null)
  const configured = configuredAlias(aliases, speciesId, names[0])
  const hasNonDefaultForm =
    (mon.formId != null && Number(mon.formId) !== 0) ||
    Boolean(canonicalFormName(mon.formName))

  const ranked = []
  if (configured != null) {
    ranked.push([
      'configured-alias',
      pokemonMatchesForTargets(asAliasTargets(configured), indexes)
    ])
  }

  const formed = formedSpeciesKeys(mon)
  if (formed.length) {
    ranked.push([
      'form',
      unique(
        formed
          .flatMap((key) => indexes.normalised.get(key) || [])
          .map((pokemon) => pokemon.alias)
      ).map((alias) =>
        [...indexes.exact.values()]
          .flat()
          .find((pokemon) => pokemon.alias === alias)
      )
    ])
  }

  if (!hasNonDefaultForm) {
    if (speciesId != null) {
      ranked.push(['species-id', indexes.speciesId.get(String(speciesId)) || []])
    }
    if (names.length)
      ranked.push(['name-or-alias', pokemonMatchesForTargets(names, indexes)])
  }

  let ambiguous = []
  for (const [method, rawCandidates] of ranked) {
    const candidates = rawCandidates.filter(Boolean)
    if (candidates.length === 1) {
      return {
        status: 'matched',
        alias: candidates[0].alias,
        name: candidates[0].name,
        method,
        speciesId: speciesId ?? null,
        speciesName: names[0] || null,
        formId: mon.formId ?? null,
        formName: asText(mon.formName) || null,
        candidates: [candidates[0].alias]
      }
    }
    if (candidates.length > ambiguous.length) ambiguous = candidates
  }

  return {
    status: ambiguous.length ? 'ambiguous' : 'unmatched',
    alias: null,
    name: null,
    method: null,
    speciesId: speciesId ?? null,
    speciesName: names[0] || null,
    formId: mon.formId ?? null,
    formName: asText(mon.formName) || null,
    candidates: unique(ambiguous.map((pokemon) => pokemon.alias))
  }
}

const sourcePokemon = (parsedSave, issues) => {
  const result = []
  const party = parsedSave?.party
  const partySlots = Array.isArray(party) ? party : []
  if (party != null && !Array.isArray(party)) {
    issues.push({ code: 'invalid-party', message: 'Party must be an array.' })
  }
  if (partySlots.length > 6) {
    issues.push({
      code: 'invalid-party-size',
      message: 'A Pokémon party cannot contain more than six entries.'
    })
  }

  partySlots.forEach((mon, partyIndex) => {
    if (!isRecord(mon)) {
      issues.push({
        code: 'invalid-pokemon',
        message: `Party slot ${partyIndex + 1} is not a Pokémon record.`
      })
      return
    }
    result.push({
      mon,
      source: {
        kind: 'party',
        partyIndex,
        slot: Number.isInteger(mon.slot) ? mon.slot : partyIndex,
        key: `party:${partyIndex}`
      }
    })
  })

  const boxes = parsedSave?.boxes
  const boxList = Array.isArray(boxes) ? boxes : []
  if (boxes != null && !Array.isArray(boxes)) {
    issues.push({ code: 'invalid-boxes', message: 'Boxes must be an array.' })
  }

  boxList.forEach((box, boxPosition) => {
    if (!isRecord(box) || !Array.isArray(box.pokemon)) {
      issues.push({
        code: 'invalid-box',
        message: `Box ${boxPosition + 1} must contain a pokemon array.`
      })
      return
    }

    box.pokemon.forEach((mon, boxSlot) => {
      if (!isRecord(mon)) {
        issues.push({
          code: 'invalid-pokemon',
          message: `Box ${boxPosition + 1}, slot ${boxSlot + 1} is not a Pokémon record.`
        })
        return
      }

      const boxIndex = Number.isInteger(box.index) ? box.index : boxPosition
      const slot = Number.isInteger(mon.slot) ? mon.slot : boxSlot
      result.push({
        mon,
        source: {
          kind: 'box',
          boxIndex,
          boxName: asText(box.name) || `Box ${boxIndex + 1}`,
          boxSlot,
          slot,
          key: `box:${boxIndex}:slot:${slot}`
        }
      })
    })
  })

  return result
}

const identityValue = (value) => {
  if (value == null) return '-'
  if (typeof value === 'object') {
    return JSON.stringify(
      Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
    )
  }
  return String(value)
}

const makeIdentity = (mon, source) => {
  const supplied = asText(mon.stableId)
  const stableId = supplied ||
    [
      'pkm',
      identityValue(mon.encryptionConstant),
      identityValue(mon.personalityValue),
      identityValue(mon.trainerId)
    ].join(':')

  return {
    id: `${stableId}@${source.key}`,
    stableId,
    supplied: Boolean(supplied),
    encryptionConstant: mon.encryptionConstant ?? null,
    personalityValue: mon.personalityValue ?? null,
    trainerId: mon.trainerId ?? null
  }
}

const natureFor = (mon) => {
  const byName = normaliseImportKey(mon.natureName)
  if (NATURES.includes(byName)) return byName
  const id = Number(mon.natureId)
  return Number.isInteger(id) && id >= 0 && id < NATURES.length
    ? NATURES[id]
    : null
}

const proposedEncounter = (mon, species, location) => {
  if (species.status !== 'matched' || location.status !== 'matched') return null

  const encounter = {
    id: location.routeIndex,
    pokemon: species.alias,
    status: mon.isShiny || mon.shiny ? 6 : 1,
    location: location.name
  }
  const nature = natureFor(mon)
  const nickname = asText(mon.nickname)
  if (nature) encounter.nature = nature
  if (nickname && mon.isNicknamed !== false) encounter.nickname = nickname
  return encounter
}

const issueCodesFor = (mon, species, location, save) => {
  const issues = []
  if (species.status === 'unmatched') issues.push('unmatched-species')
  if (species.status === 'ambiguous') issues.push('ambiguous-species')
  if (location.status === 'unmatched') issues.push('unmatched-location')
  if (location.status === 'ambiguous') issues.push('ambiguous-location')
  if (mon.isEgg) issues.push('egg')
  if (mon.hasOriginalMetLocation === false)
    issues.push('missing-original-location')
  if (mon.checksumValid === false) issues.push('invalid-checksum')

  const saveVersionId = Number(save?.versionId)
  const originVersionId = Number(mon.originVersionId)
  if (
    Number.isSafeInteger(saveVersionId) &&
    saveVersionId > 0 &&
    Number.isSafeInteger(originVersionId) &&
    originVersionId > 0 &&
    originVersionId !== saveVersionId
  ) {
    issues.push('origin-game-mismatch')
  }
  return issues
}

/**
 * Builds a serialisable, lossless review model from the neutral save DTO.
 * `routes`/`pokemon` can be supplied directly for the selected game, or via
 * `routesByGame`/`pokemonByGame` keyed by tracker id, pid, or lid.
 */
export const buildSaveImportReview = ({
  parsedSave,
  games,
  trackerGameId,
  routes,
  pokemon,
  routesByGame,
  pokemonByGame,
  locationAliases,
  speciesAliases
}) => {
  if (!isRecord(parsedSave)) throw new TypeError('parsedSave must be an object')

  const officialGames = officialTrackerGames(games)
  const game = officialGames.find((candidate) => candidate.id === trackerGameId)
  if (!game) {
    throw new RangeError(
      `Tracker game ${asText(trackerGameId) || '(missing)'} is not an official Generation III-IX game`
    )
  }

  const parsed = parsedGameInfo(parsedSave)
  const compatibility = compatibilityForGame(parsed, game, officialGames)
  const routeOptions = routeCatalog(
    selectedCatalog(routes, routesByGame, game, 'Route')
  )
  const pokemonOptions = pokemonCatalog(
    selectedCatalog(pokemon, pokemonByGame, game, 'Pokémon')
  )
  const pokemonIndexes = makePokemonIndexes(pokemonOptions)
  const pokemonByAlias = new Map(
    pokemonOptions.map((option) => [normaliseImportKey(option.alias), option])
  )
  const configuredLocations = aliasConfigForGame(locationAliases, game)
  const configuredSpecies = aliasConfigForGame(speciesAliases, game)
  const issues = []
  const source = sourcePokemon(parsedSave, issues)

  if (!source.length) {
    issues.push({
      code: 'empty-save',
      message: 'The parsed save did not contain any party or boxed Pokémon.'
    })
  }
  if (!routeOptions.length) {
    issues.push({ code: 'empty-routes', message: 'The tracker has no routes.' })
  }
  if (!pokemonOptions.length) {
    issues.push({
      code: 'empty-pokemon-catalog',
      message: 'The tracker has no Pokémon catalog entries.'
    })
  }

  const entries = source.map(({ mon, source: monSource }) => {
    const identity = makeIdentity(mon, monSource)
    const species = matchSpecies(mon, pokemonIndexes, configuredSpecies)
    const location = matchLocation(
      mon,
      routeOptions,
      configuredLocations,
      species,
      pokemonByAlias
    )
    const entryIssues = issueCodesFor(mon, species, location, parsedSave.save)

    return {
      id: identity.id,
      stableId: identity.stableId,
      identity,
      source: monSource,
      parsed: {
        speciesId: mon.speciesId ?? null,
        speciesName: asText(mon.speciesName) || null,
        formId: mon.formId ?? null,
        formName: asText(mon.formName) || null,
        nickname: asText(mon.nickname) || null,
        isNicknamed:
          typeof mon.isNicknamed === 'boolean' ? mon.isNicknamed : null,
        natureId: mon.natureId ?? null,
        natureName: asText(mon.natureName) || null,
        isShiny: Boolean(mon.isShiny || mon.shiny),
        isEgg: Boolean(mon.isEgg),
        metLocationId: mon.metLocationId ?? null,
        metLocationName: asText(mon.metLocationName) || null,
        eggLocationId: mon.eggLocationId ?? null,
        eggLocationName: asText(mon.eggLocationName) || null,
        hasOriginalMetLocation:
          typeof mon.hasOriginalMetLocation === 'boolean'
            ? mon.hasOriginalMetLocation
            : null,
        currentLevel: mon.currentLevel ?? null,
        originGeneration: mon.originGeneration ?? null,
        originVersionId: mon.originVersionId ?? null,
        originVersionName: asText(mon.originVersionName) || null,
        formatGeneration: mon.formatGeneration ?? null,
        originalTrainerName: asText(mon.originalTrainerName) || null,
        checksumValid:
          typeof mon.checksumValid === 'boolean' ? mon.checksumValid : null
      },
      species,
      location,
      proposedEncounter: proposedEncounter(mon, species, location),
      issues: entryIssues,
      reviewState: entryIssues.length ? 'needs-review' : 'ready'
    }
  })

  const byLocation = new Map()
  for (const entry of entries) {
    if (entry.location.status !== 'matched') continue
    const occupants = byLocation.get(entry.location.key) || []
    byLocation.set(entry.location.key, occupants.concat(entry.id))
  }

  const conflicts = [...byLocation.entries()]
    .filter(([, entryIds]) => entryIds.length > 1)
    .map(([locationKey, entryIds]) => ({
      type: 'duplicate-location',
      locationKey,
      entryIds
    }))

  for (const conflict of conflicts) {
    for (const id of conflict.entryIds) {
      const entry = entries.find((candidate) => candidate.id === id)
      if (!entry.issues.includes('duplicate-location')) {
        entry.issues.push('duplicate-location')
      }
      entry.reviewState = 'needs-review'
    }
  }

  const needsReview = entries.filter(
    (entry) => entry.reviewState === 'needs-review'
  )
  const partyIds = entries
    .filter((entry) => entry.source.kind === 'party')
    .sort((a, b) => a.source.partyIndex - b.source.partyIndex)
    .map((entry) => entry.id)

  return {
    schemaVersion: REVIEW_SCHEMA_VERSION,
    kind: 'save-import-review',
    trackerGameId: game.id,
    trackerGame: {
      id: game.id,
      title: game.title,
      generation: game.generation,
      pid: game.pid || null,
      lid: game.lid || null
    },
    parsedGame: {
      values: parsed.values,
      generation: parsed.generation
    },
    compatibility,
    entries,
    conflicts,
    unmatched: {
      species: entries
        .filter((entry) => entry.species.status !== 'matched')
        .map((entry) => entry.id),
      locations: entries
        .filter((entry) => entry.location.status !== 'matched')
        .map((entry) => entry.id)
    },
    party: {
      entryIds: partyIds,
      size: partyIds.length
    },
    issues,
    options: {
      routes: routeOptions.map(({ encounterAliases: _encounters, ...route }) => route),
      pokemon: pokemonOptions.map(({ alias, name }) => ({ alias, name }))
    },
    summary: {
      total: entries.length,
      party: partyIds.length,
      boxed: entries.length - partyIds.length,
      ready: entries.length - needsReview.length,
      needsReview: needsReview.length,
      conflicts: conflicts.length,
      unmatchedSpecies: entries.filter(
        (entry) => entry.species.status !== 'matched'
      ).length,
      unmatchedLocations: entries.filter(
        (entry) => entry.location.status !== 'matched'
      ).length
    },
    canConfirm:
      compatibility.compatible &&
      entries.length > 0 &&
      needsReview.length === 0 &&
      issues.length === 0
  }
}

const resolutionFor = (entry, resolutions, stableIdCounts) =>
  resolutions[entry.id] ||
  (stableIdCounts.get(entry.stableId) === 1
    ? resolutions[entry.stableId]
    : null) ||
  null

const hashString = (value) => {
  let hash = 2166136261
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(36)
}

const customKeyFor = (entry, resolution) => {
  const supplied = asText(resolution.customId)
  const key = supplied || `sav-import-${hashString(entry.id)}`
  if (!safeRunKey(key)) throw new Error(`Unsafe custom location id: ${key}`)
  return key
}

const canonicalPokemonAlias = (value, options) => {
  const key = normaliseImportKey(value)
  const candidates = options.filter(
    (pokemon) => normaliseImportKey(pokemon.alias) === key
  )
  return candidates.length === 1 ? candidates[0].alias : null
}

const encounterForConfirmation = (
  entry,
  pokemonAlias,
  locationKey,
  locationName,
  routeIndex,
  resolution
) => {
  const encounter = {
    id: routeIndex,
    pokemon: pokemonAlias,
    status: entry.parsed.isShiny ? 6 : 1,
    location: locationName
  }
  const nature = normaliseImportKey(
    resolution.nature || entry.parsed.natureName
  )
  const natureId = Number(entry.parsed.natureId)
  const resolvedNature = NATURES.includes(nature)
    ? nature
    : Number.isInteger(natureId) && natureId >= 0 && natureId < NATURES.length
      ? NATURES[natureId]
      : null
  const nickname = asText(
    Object.prototype.hasOwnProperty.call(resolution, 'nickname')
      ? resolution.nickname
      : entry.parsed.isNicknamed !== false
        ? entry.parsed.nickname
        : ''
  )

  if (resolvedNature) encounter.nature = resolvedNature
  if (nickname) encounter.nickname = nickname

  return { locationKey, encounter }
}

/**
 * Confirms a review and returns tracker run JSON. Entries that need review must
 * have an explicit `import`, `custom`, or `skip` resolution. Duplicate output
 * keys are rejected, so no encounter can silently overwrite another.
 */
export const confirmSaveImport = (review, { resolutions = {} } = {}) => {
  if (
    !isRecord(review) ||
    review.kind !== 'save-import-review' ||
    review.schemaVersion !== REVIEW_SCHEMA_VERSION ||
    !Array.isArray(review.entries)
  ) {
    throw new TypeError('A valid save import review is required')
  }
  if (!review.compatibility?.compatible) {
    throw new Error('The selected tracker game is incompatible with this save')
  }
  if (review.issues?.length) {
    throw new Error(
      `The review has blocking input issues: ${review.issues
        .map((issue) => issue.code)
        .join(', ')}`
    )
  }
  if (!isRecord(resolutions)) throw new TypeError('resolutions must be an object')

  const routeMap = new Map(
    review.options.routes.map((route) => [route.key, route])
  )
  const occupiedRouteIndexes = new Set(
    review.options.routes.map((route) => route.index)
  )
  let nextCustomIndex = review.options.routes.reduce(
    (max, route) => Math.max(max, route.index),
    -1
  ) + 1
  const stableIdCounts = review.entries.reduce((counts, entry) => {
    counts.set(entry.stableId, (counts.get(entry.stableId) || 0) + 1)
    return counts
  }, new Map())
  const confirmed = []
  const custom = []

  for (const entry of review.entries) {
    const suppliedResolution = resolutionFor(
      entry,
      resolutions,
      stableIdCounts
    )
    const resolution = suppliedResolution ||
      (entry.reviewState === 'ready' ? { action: 'import' } : null)

    if (!resolution) {
      throw new Error(`Entry ${entry.id} needs an explicit resolution`)
    }
    if (!isRecord(resolution)) {
      throw new TypeError(`Resolution for ${entry.id} must be an object`)
    }

    const action = asText(resolution.action).toLowerCase()
    if (action === 'skip') continue
    if (action !== 'import' && action !== 'custom') {
      throw new Error(
        `Resolution for ${entry.id} must use import, custom, or skip`
      )
    }

    const pokemonAlias = canonicalPokemonAlias(
      resolution.speciesAlias || entry.species.alias,
      review.options.pokemon
    )
    if (!pokemonAlias) {
      throw new Error(`Entry ${entry.id} needs a valid Pokémon mapping`)
    }

    if (action === 'custom') {
      const locationKey = customKeyFor(entry, resolution)
      const locationName =
        asText(resolution.locationName) ||
        entry.parsed.metLocationName ||
        'Imported encounter'
      let index = resolution.index
      if (index == null) {
        while (occupiedRouteIndexes.has(nextCustomIndex)) nextCustomIndex += 1
        index = nextCustomIndex
        nextCustomIndex += 1
      }
      if (!Number.isInteger(index) || index < 0) {
        throw new Error(`Entry ${entry.id} needs a valid custom route index`)
      }
      if (occupiedRouteIndexes.has(index)) {
        throw new Error(`Entry ${entry.id} reuses route index ${index}`)
      }
      occupiedRouteIndexes.add(index)
      custom.push({ type: 'custom', name: locationName, id: locationKey, index })
      confirmed.push({
        entry,
        ...encounterForConfirmation(
          entry,
          pokemonAlias,
          locationKey,
          locationName,
          index,
          resolution
        )
      })
      continue
    }

    const requestedLocation = asText(
      resolution.locationKey || entry.location.key
    )
    const route = routeMap.get(requestedLocation)
    if (!route) {
      throw new Error(`Entry ${entry.id} needs a valid tracker location`)
    }
    confirmed.push({
      entry,
      ...encounterForConfirmation(
        entry,
        pokemonAlias,
        route.key,
        route.name,
        route.index,
        resolution
      )
    })
  }

  const occupants = new Map()
  for (const item of confirmed) {
    const existing = occupants.get(item.locationKey)
    if (existing) {
      throw new Error(
        `Entries ${existing} and ${item.entry.id} resolve to the same location ${item.locationKey}`
      )
    }
    occupants.set(item.locationKey, item.entry.id)
  }

  const run = {}
  for (const item of confirmed) run[item.locationKey] = item.encounter
  if (custom.length) run.__custom = custom

  const partyOrder = new Map(
    review.party.entryIds.map((entryId, index) => [entryId, index])
  )
  run.__team = confirmed
    .filter((item) => partyOrder.has(item.entry.id))
    .sort(
      (a, b) => partyOrder.get(a.entry.id) - partyOrder.get(b.entry.id)
    )
    .map((item) => item.locationKey)
    .slice(0, 6)

  return run
}
