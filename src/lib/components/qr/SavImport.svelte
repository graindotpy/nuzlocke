<script>
  import { createEventDispatcher, onDestroy } from 'svelte'

  import { settingsDefault } from '$lib/components/Settings'
  import { Button, Icon, Loader } from '$lib/components/core'
  import { Expanded as Games } from '$lib/data/games'
  import {
    buildSaveImportReview,
    confirmSaveImport,
    getCompatibleTrackerGames
  } from '$lib/save-import/mapper'
  import { uuid } from '$lib/utils/uuid'
  import { Error, File, X } from '$icons'

  const MAX_FILE_BYTES = 8 * 1024 * 1024
  const dispatch = createEventDispatcher()

  let files
  let fileInput
  let selectedFile
  let stage = 'choose'
  let error = ''
  let parsedSave
  let candidates = []
  let trackerGameId = ''
  let review
  let resolutions = {}
  let reviewGameId = ''
  let showAutomaticMatches = false
  let activeEditorId = ''
  let requestToken = 0
  let requestController
  let submitError = ''

  const sourceLabel = (entry) =>
    entry.source.kind === 'party'
      ? `Party slot ${entry.source.partyIndex + 1}`
      : `${entry.source.boxName}, slot ${entry.source.slot + 1}`

  const encounterLocationLabel = (entry) => {
    const metLocation = entry.parsed.metLocationName || 'an unknown location'
    if (!entry.parsed.isEgg) return `Met at ${metLocation}`

    const eggLocation =
      entry.parsed.eggLocationName || 'an unknown receive location'
    return `Egg received at ${eggLocation}; met or hatch location ${metLocation}`
  }

  const defaultCustomLocation = (entry) =>
    (entry.parsed.isEgg && entry.parsed.eggLocationName) ||
    entry.parsed.metLocationName ||
    'Imported encounter'

  const pokemonLabel = (entry) => {
    const species = entry.parsed.speciesName || `Species ${entry.parsed.speciesId}`
    const form = entry.parsed.formName
    const displaySpecies =
      form && !/^(normal|default|none)$/i.test(form)
        ? `${species} (${form} form)`
        : species
    return entry.parsed.isNicknamed && entry.parsed.nickname
      ? `${entry.parsed.nickname} the ${displaySpecies}`
      : displaySpecies
  }

  const issueLabel = (issue) =>
    ({
      'ambiguous-location': 'Location has multiple matches',
      'ambiguous-species': 'Pokémon form has multiple matches',
      'duplicate-location': 'Another Pokémon uses this encounter location',
      egg: 'Egg encounter location needs confirmation',
      'invalid-checksum': 'Pokémon data failed its checksum',
      'missing-original-location': 'Original met location was not retained',
      'origin-game-mismatch': 'Pokémon originated in another game',
      'unmatched-location': 'Location was not found in this tracker',
      'unmatched-species': 'Pokémon was not found in this tracker'
    })[issue] || issue

  const parseResponse = async (response) => {
    try {
      return await response.json()
    } catch (_error) {
      return { error: 'The save importer returned an invalid response' }
    }
  }

  const clearFileSelection = () => {
    selectedFile = null
    files = null
    if (fileInput) fileInput.value = ''
  }

  const nextRequestSignal = () => {
    requestController?.abort()
    requestController = new AbortController()
    return requestController.signal
  }

  const cancelRequests = () => {
    requestController?.abort()
    requestController = null
  }

  const parseFile = async (file) => {
    const token = ++requestToken
    const signal = nextRequestSignal()
    error = ''
    submitError = ''
    parsedSave = null
    review = null
    candidates = []
    trackerGameId = ''
    reviewGameId = ''
    resolutions = {}
    activeEditorId = ''

    if (!file?.size) {
      stage = 'choose'
      error = 'Choose a non-empty Pokémon save file.'
      clearFileSelection()
      return
    }
    if (file.size > MAX_FILE_BYTES) {
      stage = 'choose'
      error = 'That file is larger than the 8 MiB import limit.'
      clearFileSelection()
      return
    }

    stage = 'parsing'
    try {
      const response = await fetch('/api/import/save', {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream' },
        body: file,
        signal
      })
      const body = await parseResponse(response)
      if (!response.ok) throw new Error(body.error || 'Unable to parse this save file')
      if (token !== requestToken) return

      parsedSave = body
      candidates = getCompatibleTrackerGames({ parsedSave, games: Games })
      if (!candidates.length) {
        const generation = parsedSave.save?.generation
        throw new Error(
          generation && generation < 3
            ? 'Party data was found, but encounter importing currently starts at Generation III.'
            : 'This save does not match a supported official tracker game.'
        )
      }

      trackerGameId = candidates[0].id
      stage = 'catalogs'
    } catch (cause) {
      if (token !== requestToken) return
      error = cause?.message || 'Unable to parse this save file.'
      stage = 'choose'
      clearFileSelection()
    }
  }

  const loadReview = async (gameId) => {
    const token = ++requestToken
    const signal = nextRequestSignal()
    reviewGameId = gameId
    review = null
    resolutions = {}
    showAutomaticMatches = false
    activeEditorId = ''
    submitError = ''
    error = ''
    stage = 'catalogs'

    try {
      const game = Games[gameId]
      if (!game) throw new Error('Choose a supported tracker game')

      const [routeResponse, pokemonResponse] = await Promise.all([
        fetch(`/api/route/${game.pid}.json`, { signal }),
        fetch(`/api/pokemon/${gameId}.json`, { signal })
      ])
      if (!routeResponse.ok || !pokemonResponse.ok)
        throw new Error('Unable to load this game’s tracker data')

      const [routes, pokemon] = await Promise.all([
        routeResponse.json(),
        pokemonResponse.json()
      ])
      if (token !== requestToken) return

      review = buildSaveImportReview({
        parsedSave,
        games: Games,
        trackerGameId: gameId,
        routes,
        pokemon
      })
      stage = 'review'
    } catch (cause) {
      if (token !== requestToken) return
      error = cause?.message || 'Unable to prepare the import preview.'
      stage = 'choose'
      clearFileSelection()
    }
  }

  const reset = () => {
    requestToken += 1
    cancelRequests()
    clearFileSelection()
    parsedSave = null
    review = null
    candidates = []
    trackerGameId = ''
    reviewGameId = ''
    resolutions = {}
    showAutomaticMatches = false
    activeEditorId = ''
    error = ''
    submitError = ''
    stage = 'choose'
  }

  const updateResolution = (entry, patch) => {
    resolutions = {
      ...resolutions,
      [entry.id]: { ...(resolutions[entry.id] || {}), ...patch }
    }
    submitError = ''
  }

  const updateReadyMapping = (entry, patch) => {
    const current = resolutions[entry.id] || {}
    updateResolution(entry, {
      action: 'import',
      speciesAlias: current.speciesAlias || entry.species.alias,
      locationKey: current.locationKey || entry.location.key,
      ...patch
    })
  }

  const setAction = (entry, action) => {
    if (!action) {
      const rest = { ...resolutions }
      delete rest[entry.id]
      resolutions = rest
      if (activeEditorId === entry.id) activeEditorId = ''
      return
    }

    updateResolution(entry, {
      action,
      speciesAlias: entry.species.alias || '',
      ...(action === 'import'
          ? { locationKey: entry.location.key || '' }
          : action === 'custom'
          ? { locationName: defaultCustomLocation(entry) }
          : {})
    })
    activeEditorId = action === 'skip' ? '' : entry.id
  }

  const resolutionLabel = (entry, resolution) => {
    if (resolution.action === 'skip') return 'Skipped'
    const species = review.options.pokemon.find(
      (pokemon) =>
        pokemon.alias === (resolution.speciesAlias || entry.species.alias)
    )?.name
    if (resolution.action === 'custom') {
      return `${species || 'Pokémon'} → ${resolution.locationName || 'custom location'}`
    }
    const location = review.options.routes.find(
      (route) =>
        route.key === (resolution.locationKey || entry.location.key)
    )?.name
    return `${species || 'Pokémon'} → ${location || 'tracker location'}`
  }

  const preparationMessage = (cause) => {
    const message = cause?.message || ''
    if (message.includes('needs an explicit resolution'))
      return 'Resolve every highlighted encounter before importing.'
    if (message.includes('resolve to the same location'))
      return 'Two Pokémon are assigned to the same encounter location.'
    if (message.includes('reuses route index'))
      return 'Two custom encounters use the same route position.'
    if (message.includes('valid Pokémon mapping'))
      return 'Choose a valid Pokémon for every imported encounter.'
    if (message.includes('valid tracker location'))
      return 'Choose a valid tracker location for every imported encounter.'
    if (message.includes('blocking input issues'))
      return 'This save contains a blocking data issue shown above.'
    return 'Review the encounter mappings before importing.'
  }

  const prepareRun = (currentReview, currentResolutions) => {
    if (!currentReview) return { run: null, error: '' }
    try {
      return {
        run: confirmSaveImport(currentReview, {
          resolutions: currentResolutions
        }),
        error: ''
      }
    } catch (cause) {
      return { run: null, error: preparationMessage(cause) }
    }
  }

  const importSave = () => {
    submitError = ''
    try {
      const data = confirmSaveImport(review, { resolutions })
      const version = parsedSave.save?.versionName || review.trackerGame.title
      const trainer = parsedSave.save?.trainerName?.trim()
      const name = `${trainer ? `${trainer}’s ` : ''}${version} Nuzlocke`.slice(
        0,
        26
      )

      dispatch('import', {
        save: {
          id: uuid(),
          created: +new Date(),
          name,
          game: trackerGameId,
          settings: settingsDefault,
          attempts: 1
        },
        data: { ...data, __localOnly: true }
      })
    } catch (cause) {
      submitError = cause?.message || 'Resolve every highlighted encounter before importing.'
    }
  }

  $: if (files?.[0] && files[0] !== selectedFile) {
    selectedFile = files[0]
    parseFile(selectedFile)
  }
  $: if (
    parsedSave &&
    trackerGameId &&
    trackerGameId !== reviewGameId &&
    stage !== 'parsing'
  )
    loadReview(trackerGameId)
  $: preparation = prepareRun(review, resolutions)
  $: preparedRun = preparation.run
  $: preparationError = preparation.error
  $: preparedEncounterCount = preparedRun
    ? Object.keys(preparedRun).filter((key) => !key.startsWith('__')).length
    : 0

  onDestroy(() => {
    requestToken += 1
    cancelRequests()
  })
</script>

<div class="sav-import">
  <div class="mb-5 flex items-start justify-between gap-4">
    <div>
      <h1 class="text-2xl font-bold md:text-3xl">Import a Pokémon save</h1>
      <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">
        Supports official Generation III–IX games with a Nuzlocke.app tracker.
      </p>
    </div>
    <button
      class="rounded-full p-2 transition hover:bg-gray-200 dark:hover:bg-gray-700"
      title="Return to transfer import"
      on:click={() => dispatch('cancel')}
    >
      <Icon icon={X} class="fill-current" />
    </button>
  </div>

  {#if stage === 'choose'}
    <div class="rounded-xl border-2 border-dashed border-gray-300 p-8 text-center dark:border-gray-600">
      <Icon icon={File} class="mx-auto mb-3 fill-current text-5xl text-orange-400" />
      <p class="mb-4 text-sm">
        Choose an emulator or decrypted console save such as <code>.sav</code>,
        <code>.dsv</code>, or <code>main</code>.
      </p>
      <label class="file-button" for="pokemon-save-file">
        Choose Pokémon save
        <input
          bind:this={fileInput}
          bind:files
          class="sr-only"
          id="pokemon-save-file"
          type="file"
        />
      </label>
      <p class="mt-4 text-xs text-gray-500 dark:text-gray-400">
        The raw file is processed only for this import and is not stored.
        Parsing is powered by
        <a
          href="https://github.com/kwsch/PKHeX"
          rel="noreferrer"
          target="_blank">PKHeX.Core</a
        >.
      </p>
    </div>
  {:else if stage === 'parsing' || stage === 'catalogs'}
    <div class="relative h-56" role="status" aria-live="polite">
      <Loader class="!relative" />
      <p class="absolute bottom-4 left-1/2 -translate-x-1/2 text-sm italic text-gray-500">
        {stage === 'parsing' ? 'Reading save data…' : 'Matching encounters…'}
      </p>
    </div>
  {:else if review}
    <div class="review-scroll">
      <div class="mb-4 grid gap-3 rounded-xl bg-gray-100 p-4 text-sm dark:bg-gray-900 sm:grid-cols-3">
        <div>
          <span class="summary-label">Detected game</span>
          <strong>{parsedSave.save?.versionName || 'Unknown'}</strong>
        </div>
        <div>
          <span class="summary-label">Trainer</span>
          <strong>{parsedSave.save?.trainerName || 'Unknown'}</strong>
        </div>
        <div>
          <span class="summary-label">Pokémon found</span>
          <strong>{review.summary.total}</strong>
        </div>
      </div>

      {#if candidates.length > 1}
        <label class="mb-4 block text-sm font-bold" for="tracker-game">
          Tracker game
          <select id="tracker-game" bind:value={trackerGameId}>
            {#each candidates as candidate}
              <option value={candidate.id}>{candidate.title}</option>
            {/each}
          </select>
        </label>
      {/if}

      {#if parsedSave.warnings?.length}
        <div class="warning mb-4" role="status">
          <Icon icon={Error} class="mt-0.5 shrink-0 fill-current" />
          <ul>
            {#each parsedSave.warnings as warning}
              <li>{warning}</li>
            {/each}
          </ul>
        </div>
      {/if}

      {#if review.issues?.length}
        <div class="warning mb-4" role="alert">
          <Icon icon={Error} class="mt-0.5 shrink-0 fill-current" />
          <ul>
            {#each review.issues as issue}
              <li>{issue.message}</li>
            {/each}
          </ul>
        </div>
      {/if}

      {#if review.summary.ready}
        <details
          bind:open={showAutomaticMatches}
          class="mb-4 rounded-lg border border-gray-200 dark:border-gray-700"
        >
          <summary class="cursor-pointer px-4 py-3 text-sm font-bold">
            {review.summary.ready} encounters matched automatically — review or edit
          </summary>
          {#if showAutomaticMatches}
            <ul class="divide-y divide-gray-200 px-4 text-sm dark:divide-gray-700">
              {#each review.entries.filter((entry) => entry.reviewState === 'ready') as entry (entry.id)}
                {@const resolution = resolutions[entry.id] || {}}
                <li class="py-3">
                  <div class="flex items-center justify-between gap-3">
                    <span>{pokemonLabel(entry)} <small>({sourceLabel(entry)})</small></span>
                    <span class="flex gap-3">
                      {#if resolution.action !== 'skip'}
                        <button
                          class="text-xs font-bold text-orange-600 underline dark:text-orange-300"
                          type="button"
                          on:click={() => (activeEditorId = entry.id)}
                        >Edit</button>
                      {/if}
                      <button
                        class="text-xs font-bold text-orange-600 underline dark:text-orange-300"
                        type="button"
                        on:click={() =>
                          setAction(
                            entry,
                            resolution.action === 'skip' ? 'import' : 'skip'
                          )}
                      >
                        {resolution.action === 'skip' ? 'Restore' : 'Skip'}
                      </button>
                    </span>
                  </div>

                  {#if resolution.action === 'skip'}
                    <p class="mt-1 text-left text-xs italic text-gray-500">
                      This encounter will not be imported.
                    </p>
                  {:else if activeEditorId === entry.id}
                    <div class="mt-2 grid gap-2 sm:grid-cols-2">
                      <label>
                        Pokémon
                        <select
                          value={resolution.speciesAlias || entry.species.alias}
                          on:change={(event) =>
                            updateReadyMapping(entry, {
                              speciesAlias: event.currentTarget.value
                            })}
                        >
                          {#each review.options.pokemon as pokemon}
                            <option value={pokemon.alias}>{pokemon.name}</option>
                          {/each}
                        </select>
                      </label>
                      <label>
                        Encounter location
                        <select
                          value={resolution.locationKey || entry.location.key}
                          on:change={(event) =>
                            updateReadyMapping(entry, {
                              locationKey: event.currentTarget.value
                            })}
                        >
                          {#each review.options.routes as route}
                            <option value={route.key}>{route.name}</option>
                          {/each}
                        </select>
                      </label>
                      <button
                        class="text-left text-xs font-bold text-orange-600 underline sm:col-span-2 dark:text-orange-300"
                        type="button"
                        on:click={() => (activeEditorId = '')}
                      >Done editing</button>
                    </div>
                  {:else}
                    <p class="mt-1 text-left text-xs text-gray-500 dark:text-gray-400">
                      {resolutionLabel(entry, resolution)}
                    </p>
                  {/if}
                </li>
              {/each}
            </ul>
          {/if}
        </details>
      {/if}

      {#if review.summary.needsReview}
        <h2 class="mb-2 text-lg font-bold">
          Review {review.summary.needsReview} ambiguous encounters
        </h2>
        <p class="mb-3 text-sm text-gray-500 dark:text-gray-400">
          Every highlighted Pokémon must be mapped, placed at a custom location,
          or explicitly skipped.
        </p>

        <div class="flex flex-col gap-3">
          {#each review.entries.filter((entry) => entry.reviewState === 'needs-review') as entry (entry.id)}
            {@const resolution = resolutions[entry.id] || {}}
            <article class="review-card">
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 class="font-bold">{pokemonLabel(entry)}</h3>
                  <p class="text-xs text-gray-500 dark:text-gray-400">
                    {sourceLabel(entry)} · {encounterLocationLabel(entry)}
                  </p>
                </div>
                <div class="flex flex-wrap justify-end gap-1">
                  {#each entry.issues as issue}
                    <span class="issue">{issueLabel(issue)}</span>
                  {/each}
                </div>
              </div>

              {#if resolution.action && activeEditorId !== entry.id}
                <div class="mt-3 flex items-center justify-between gap-3 rounded-lg bg-white/70 px-3 py-2 text-sm dark:bg-gray-800">
                  <strong>{resolutionLabel(entry, resolution)}</strong>
                  <button
                    class="text-xs font-bold text-orange-600 underline dark:text-orange-300"
                    type="button"
                    on:click={() => (activeEditorId = entry.id)}
                  >Edit</button>
                </div>
              {:else}
              <div class="mt-3 grid gap-3 sm:grid-cols-2">
                <label>
                  Resolution
                  <select
                    value={resolution.action || ''}
                    on:change={(event) => setAction(entry, event.currentTarget.value)}
                  >
                    <option value="">Choose…</option>
                    <option value="import">Use a tracker route</option>
                    <option value="custom">Create a custom location</option>
                    <option value="skip">Skip this Pokémon</option>
                  </select>
                </label>

                {#if resolution.action === 'import' || resolution.action === 'custom'}
                  <label>
                    Pokémon
                    <select
                      value={resolution.speciesAlias || ''}
                      on:change={(event) =>
                        updateResolution(entry, {
                          speciesAlias: event.currentTarget.value
                        })}
                    >
                      <option value="">Choose Pokémon…</option>
                      {#each review.options.pokemon as pokemon}
                        <option value={pokemon.alias}>{pokemon.name}</option>
                      {/each}
                    </select>
                  </label>
                {/if}

                {#if resolution.action === 'import'}
                  <label class="sm:col-span-2">
                    Encounter location
                    <select
                      value={resolution.locationKey || ''}
                      on:change={(event) =>
                        updateResolution(entry, {
                          locationKey: event.currentTarget.value
                        })}
                    >
                      <option value="">Choose location…</option>
                      {#each review.options.routes as route}
                        <option value={route.key}>{route.name}</option>
                      {/each}
                    </select>
                  </label>
                {:else if resolution.action === 'custom'}
                  <label class="sm:col-span-2">
                    Custom location name
                    <input
                      maxlength="80"
                      value={resolution.locationName || ''}
                      on:input={(event) =>
                        updateResolution(entry, {
                          locationName: event.currentTarget.value
                        })}
                    />
                  </label>
                {/if}

                {#if resolution.action === 'import' || resolution.action === 'custom'}
                  <button
                    class="text-left text-xs font-bold text-orange-600 underline sm:col-span-2 dark:text-orange-300"
                    type="button"
                    on:click={() => (activeEditorId = '')}
                  >Done editing</button>
                {/if}
              </div>
              {/if}
            </article>
          {/each}
        </div>
      {/if}
    </div>

    {#if preparationError}
      <p
        class="mt-4 rounded-lg bg-yellow-100 px-4 py-2 text-sm text-yellow-900"
        role="status"
      >
        {preparationError}
      </p>
    {/if}

    {#if submitError}
      <p
        class="mt-4 rounded-lg bg-red-100 px-4 py-2 text-sm text-red-700"
        role="alert"
      >
        {submitError}
      </p>
    {/if}

    <div class="mt-5 flex flex-col-reverse justify-end gap-2 sm:flex-row">
      <Button rounded on:click={reset}>Choose another file</Button>
      <Button rounded solid disabled={!preparedRun} on:click={importSave}>
        Import {preparedEncounterCount} encounter{preparedEncounterCount === 1
          ? ''
          : 's'} ({preparedRun?.__team?.length || 0} in party)
      </Button>
    </div>
  {/if}

  {#if error}
    <div class="warning mt-4 !bg-red-100 !text-red-700" role="alert">
      <Icon icon={Error} class="mt-0.5 shrink-0 fill-current" />
      <p>{error}</p>
    </div>
  {/if}
</div>

<style lang="postcss">
  .sav-import {
    @apply w-full text-left text-gray-800;
  }

  :global(.dark) .sav-import {
    @apply text-gray-100;
  }

  .review-scroll {
    @apply max-h-[58vh] overflow-y-auto pr-1;
  }

  .file-button {
    @apply inline-flex h-10 cursor-pointer items-center rounded-lg border-2 border-gray-800 bg-gray-100 px-4 text-sm font-bold transition hover:border-orange-500 hover:text-orange-500 focus-within:border-orange-500 focus-within:text-orange-500 focus-within:ring-2 focus-within:ring-orange-300;
  }

  :global(.dark) .file-button {
    @apply border-gray-200 bg-gray-900;
  }

  .summary-label {
    @apply block text-xs uppercase tracking-wide text-gray-500;
  }

  :global(.dark) .summary-label,
  :global(.dark) small {
    @apply text-gray-400;
  }

  .warning {
    @apply flex gap-2 rounded-lg bg-yellow-100 px-4 py-3 text-sm text-yellow-900;
  }

  .warning ul {
    @apply list-disc pl-4;
  }

  .review-card {
    @apply rounded-xl border-2 border-orange-200 bg-orange-50 p-4;
  }

  :global(.dark) .review-card {
    @apply border-orange-900 bg-gray-900;
  }

  .issue {
    @apply rounded-full bg-orange-200 px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-orange-900;
  }

  label {
    @apply text-xs font-bold;
  }

  select,
  input {
    @apply mt-1 h-10 w-full rounded-lg border-2 border-gray-300 bg-white px-3 text-sm text-gray-900 outline-none transition focus:border-orange-400;
  }

  :global(.dark) select,
  :global(.dark) input {
    @apply border-gray-600 bg-gray-800 text-white;
  }

  code {
    @apply rounded bg-gray-200 px-1;
  }

  :global(.dark) code {
    @apply bg-gray-700;
  }

  small {
    @apply text-gray-500;
  }

  a {
    @apply underline transition hover:text-orange-500;
  }
</style>
