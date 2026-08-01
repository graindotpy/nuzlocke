<script>
  import { goto } from '$app/navigation'
  import { onDestroy, onMount } from 'svelte'

  import { Button, Input, Loader } from '$lib/components/core'
  import { getGameStore, readdata } from '$lib/store'
  import PairRow from '$lib/soullink/PairRow.svelte'
  import { deriveSoulLinkPairs, getSoulLinkClient } from '$lib/soullink/client'

  let client
  let unsubscribe = () => {}
  let runId
  let game
  let run
  let state = {
    status: 'disconnected',
    session: null,
    metadata: null,
    error: '',
    syncing: false
  }

  let mode = 'create'
  let sessionName = ''
  let playerName = ''
  let creationKey = ''
  let joinCode = ''
  let copied = false

  $: session = state.session
  $: role = state.metadata?.role
  $: pairs = deriveSoulLinkPairs(session)
  $: pairMap = new Map(pairs.map((pair) => [pair.key, pair]))
  $: party = (session?.party || [])
    .map((key) => pairMap.get(key))
    .filter(Boolean)
  $: playerAName = session?.players?.a?.name || 'Player 1'
  $: playerBName = session?.players?.b?.name || 'Player 2'

  onMount(() => {
    const [, gameKey, activeRunId, activeRun] = readdata()
    if (!activeRunId || !activeRun) {
      goto('/')
      return
    }

    runId = activeRunId
    game = gameKey
    run = activeRun
    sessionName = `${activeRun.name} SoulLink`
    client = getSoulLinkClient({
      runId,
      gameStore: getGameStore(runId)
    })
    unsubscribe = client.subscribe((value) => (state = value))
    client.restore().catch(() => {})
  })

  onDestroy(() => unsubscribe())

  const createSession = () => {
    if (!sessionName.trim() || !playerName.trim()) return
    client
      .create({
        name: sessionName.trim(),
        game,
        playerName: playerName.trim(),
        creationKey
      })
      .then(() => (creationKey = ''))
      .catch(() => {})
  }

  const joinSession = () => {
    if (!joinCode.trim() || !playerName.trim()) return
    client
      .join({
        code: joinCode.trim(),
        game,
        playerName: playerName.trim()
      })
      .catch(() => {})
  }

  const retry = () => client.restore().catch(() => {})

  const disconnect = () => {
    if (
      window.confirm(
        'Disconnect this run from SoulLink on this device? The other player will remain linked.'
      )
    ) {
      client.disconnect()
    }
  }

  const endSession = () => {
    const confirmation = window.prompt(
      `This permanently ends the session for both players. Type ${session.code} to continue.`
    )
    if (confirmation?.trim().toUpperCase() !== session.code) return
    client.endSession().catch(() => {})
  }

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(session.code)
      copied = true
      setTimeout(() => (copied = false), 1500)
    } catch (_) {
      window.prompt('Copy this SoulLink code', session.code)
    }
  }

  const addPair = (pair) => {
    if (!pair.living || session.party.length >= 6) return
    client.setParty([...session.party, pair.key])
  }

  const removePair = (key) => {
    client.setParty(session.party.filter((partyKey) => partyKey !== key))
  }

  const movePair = (index, change) => {
    const nextIndex = index + change
    if (nextIndex < 0 || nextIndex >= session.party.length) return

    const next = [...session.party]
    ;[next[index], next[nextIndex]] = [next[nextIndex], next[index]]
    client.setParty(next)
  }
</script>

<svelte:head>
  <title>Nuzlocke Tracker | SoulLink</title>
</svelte:head>

<div class="container mx-auto min-h-screen px-4 pb-32 pt-24 sm:pt-16">
  <main class="mx-auto flex w-full max-w-4xl flex-col gap-6">
    {#if state.status === 'connecting'}
      <div
        class="flex min-h-[24rem] flex-col items-center justify-center gap-3"
      >
        <Loader />
        <p class="text-sm text-gray-500 dark:text-gray-400">
          Connecting this run to SoulLink…
        </p>
      </div>
    {:else if state.metadata && !session}
      <section
        class="rounded-lg border-2 border-orange-300 bg-white p-6 shadow-sm dark:border-orange-700 dark:bg-gray-900"
      >
        <h1 class="text-2xl font-bold">SoulLink could not reconnect</h1>
        <p class="mt-2 text-sm text-gray-600 dark:text-gray-300">
          {state.error || 'The linked session is temporarily unavailable.'}
        </p>
        <div class="mt-5 flex flex-wrap gap-2">
          <Button rounded on:click={retry}>Try again</Button>
          <Button rounded on:click={disconnect}>Disconnect locally</Button>
        </div>
      </section>
    {:else if !session}
      <section
        class="rounded-lg border-2 border-gray-200 bg-white p-5 shadow-sm dark:border-gray-700 dark:bg-gray-900 sm:p-7"
      >
        <div class="mb-6">
          <p
            class="text-sm font-bold uppercase tracking-wider text-orange-600 dark:text-orange-300"
          >
            Shared run
          </p>
          <h1 class="text-3xl font-bold">Start a SoulLink</h1>
          <p class="mt-2 max-w-2xl text-sm text-gray-600 dark:text-gray-300">
            Link this save with one other player. Matching encounters share a
            party slot, party order and fate.
          </p>
        </div>

        <div
          class="mb-5 grid grid-cols-2 rounded-lg bg-gray-100 p-1 dark:bg-gray-800"
          role="tablist"
          aria-label="SoulLink setup"
        >
          <button
            role="tab"
            aria-selected={mode === 'create'}
            class:active={mode === 'create'}
            class="rounded-md px-3 py-2 text-sm font-bold transition-colors"
            on:click={() => (mode = 'create')}>Create a session</button
          >
          <button
            role="tab"
            aria-selected={mode === 'join'}
            class:active={mode === 'join'}
            class="rounded-md px-3 py-2 text-sm font-bold transition-colors"
            on:click={() => (mode = 'join')}>Join with a code</button
          >
        </div>

        <form
          class="flex flex-col gap-4"
          on:submit|preventDefault={mode === 'create'
            ? createSession
            : joinSession}
        >
          <div>
            <label for="soullink-player" class="mb-1 block text-sm font-bold">
              Your name
            </label>
            <Input
              name="soullink-player"
              rounded
              maxlength={26}
              placeholder="Player name"
              bind:value={playerName}
            />
          </div>

          {#if mode === 'create'}
            <div>
              <label for="soullink-name" class="mb-1 block text-sm font-bold">
                Session name
              </label>
              <Input
                name="soullink-name"
                rounded
                maxlength={40}
                placeholder="SoulLink name"
                bind:value={sessionName}
              />
            </div>
            <div>
              <label
                for="soullink-creation-key"
                class="mb-1 block text-sm font-bold"
              >
                Server creation key
              </label>
              <input
                id="soullink-creation-key"
                type="password"
                maxlength="128"
                autocomplete="off"
                spellcheck="false"
                placeholder="Private server key"
                class="h-10 w-full rounded-lg border-2 border-gray-200 bg-white px-3 text-sm text-gray-800 shadow-sm outline-none ring-2 ring-transparent transition-colors focus:border-orange-400 focus:ring-orange-200 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100 dark:focus:ring-orange-700"
                bind:value={creationKey}
              />
              <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">
                This is the private key configured by the server owner. The
                second player only needs the invite code.
              </p>
            </div>
          {:else}
            <div>
              <label for="soullink-code" class="mb-1 block text-sm font-bold">
                Invite code
              </label>
              <input
                id="soullink-code"
                maxlength="8"
                autocomplete="off"
                spellcheck="false"
                placeholder="ABCD2345"
                class="h-10 w-full rounded-lg border-2 border-gray-200 bg-white px-3 text-center font-mono text-xl uppercase tracking-[0.25em] text-gray-800 shadow-sm outline-none ring-2 ring-transparent transition-colors focus:border-orange-400 focus:ring-orange-200 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100 dark:focus:ring-orange-700"
                bind:value={joinCode}
              />
            </div>
          {/if}

          {#if state.error}
            <p
              role="alert"
              class="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900 dark:text-red-200"
            >
              {state.error}
            </p>
          {/if}

          <Button
            rounded
            solid
            disabled={!playerName.trim() ||
              (mode === 'create'
                ? !sessionName.trim() || creationKey.length < 16
                : !joinCode.trim())}
            className="w-full"
          >
            {mode === 'create' ? 'Create SoulLink' : 'Join SoulLink'}
          </Button>
        </form>
      </section>
    {:else}
      <section
        class="rounded-lg border-2 border-gray-200 bg-white p-5 shadow-sm dark:border-gray-700 dark:bg-gray-900"
      >
        <div
          class="flex flex-col justify-between gap-4 sm:flex-row sm:items-start"
        >
          <div>
            <div class="flex flex-wrap items-center gap-2">
              <h1 class="text-3xl font-bold">{session.name}</h1>
              <span
                class="rounded-full bg-green-100 px-2 py-0.5 text-xs font-bold text-green-800 dark:bg-green-900 dark:text-green-100"
              >
                {state.syncing ? 'Syncing…' : 'Linked'}
              </span>
            </div>
            <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">
              {run?.name} · {playerAName} &amp; {session.players.b
                ? playerBName
                : 'waiting for player 2'}
            </p>
          </div>

          <div class="flex flex-wrap gap-2">
            <Button rounded on:click={copyCode}>
              {copied ? 'Copied!' : `Code: ${session.code}`}
            </Button>
            <Button rounded on:click={disconnect}>Disconnect</Button>
            <button class="end-button" on:click={endSession}>
              End for both players
            </button>
          </div>
        </div>

        {#if state.error}
          <p
            role="status"
            class="mt-4 rounded-md bg-orange-50 px-3 py-2 text-sm text-orange-800 dark:bg-orange-900 dark:text-orange-100"
          >
            Changes are saved locally and will retry: {state.error}
          </p>
        {/if}

        {#if !session.players.b}
          <div
            class="mt-5 rounded-lg border border-dashed border-orange-400 bg-orange-50 p-4 text-sm dark:bg-orange-900"
          >
            Give <b>{session.code}</b> to the other player. They can join this session
            from the SoulLink page of a save for the same game.
          </div>
        {/if}
      </section>

      <section class="flex flex-col gap-3">
        <div class="flex items-end justify-between gap-4">
          <div>
            <h2 class="text-2xl font-bold">Shared party</h2>
            <p class="text-sm text-gray-500 dark:text-gray-400">
              One pair per slot. Reordering either side reorders both players.
            </p>
          </div>
          <span class="shrink-0 text-sm font-bold">{party.length}/6 pairs</span>
        </div>

        {#if party.length}
          {#each party as pair, index (pair.key)}
            <PairRow {pair} {role} {playerAName} {playerBName} numbered>
              <div slot="actions" class="flex shrink-0 gap-1">
                <button
                  class="party-action"
                  disabled={index === 0}
                  aria-label="Move {pair.location} up"
                  title="Move up"
                  on:click={() => movePair(index, -1)}>↑</button
                >
                <button
                  class="party-action"
                  disabled={index === party.length - 1}
                  aria-label="Move {pair.location} down"
                  title="Move down"
                  on:click={() => movePair(index, 1)}>↓</button
                >
                <button
                  class="party-action remove"
                  aria-label="Remove {pair.location} from the party"
                  title="Remove pair"
                  on:click={() => removePair(pair.key)}>×</button
                >
              </div>
            </PairRow>
          {/each}
        {:else}
          <div
            class="rounded-lg border-2 border-dashed border-gray-300 px-5 py-10 text-center text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400"
          >
            No linked pairs are in the party yet. Add a complete living pair
            below.
          </div>
        {/if}
      </section>

      <section class="flex flex-col gap-3">
        <div>
          <h2 class="text-2xl font-bold">Encounter pairs</h2>
          <p class="text-sm text-gray-500 dark:text-gray-400">
            Encounters are paired by their shared location. If either partner
            dies, both are marked dead and removed from the party.
          </p>
          <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">
            This first version matches built-in locations by their location
            key. Custom locations created independently on each save remain
            unmatched.
          </p>
        </div>

        {#if pairs.length}
          {#each pairs as pair (pair.key)}
            <PairRow {pair} {role} {playerAName} {playerBName}>
              <div slot="actions" class="shrink-0">
                {#if pair.inParty}
                  <button
                    class="pair-button"
                    on:click={() => removePair(pair.key)}>Remove</button
                  >
                {:else}
                  <button
                    class="pair-button"
                    disabled={!pair.living || session.party.length >= 6}
                    title={!pair.complete
                      ? 'Both players need an encounter here first'
                      : !pair.living
                      ? 'Only living pairs can join the party'
                      : session.party.length >= 6
                      ? 'The party already has six pairs'
                      : 'Add pair to party'}
                    on:click={() => addPair(pair)}>Add pair</button
                  >
                {/if}
              </div>
            </PairRow>
          {/each}
        {:else}
          <div
            class="rounded-lg border-2 border-dashed border-gray-300 px-5 py-12 text-center text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400"
          >
            Encounters from both saves will appear here as they are recorded.
          </div>
        {/if}
      </section>
    {/if}
  </main>
</div>

<style lang="postcss">
  [role='tab'].active {
    @apply bg-white text-orange-600 shadow-sm dark:bg-gray-900 dark:text-orange-300;
  }

  .party-action {
    @apply flex h-8 w-8 items-center justify-center rounded border border-gray-300 bg-white font-bold transition-colors hover:border-orange-400 hover:text-orange-600 disabled:cursor-default disabled:opacity-25 dark:border-gray-600 dark:bg-gray-900 dark:hover:text-orange-300;
  }

  .party-action.remove {
    @apply hover:border-red-400 hover:text-red-600 dark:hover:text-red-300;
  }

  .pair-button {
    @apply rounded border border-gray-300 bg-white px-2 py-1 text-xs font-bold transition-colors hover:border-orange-400 hover:text-orange-600 disabled:cursor-default disabled:opacity-30 dark:border-gray-600 dark:bg-gray-900 dark:hover:text-orange-300;
  }

  .end-button {
    @apply h-10 rounded-lg border-2 border-red-600 bg-white px-4 text-sm font-bold text-red-700 ring-2 ring-transparent transition-colors hover:bg-red-600 hover:text-white focus:ring-red-200 dark:bg-gray-900 dark:text-red-300 dark:focus:ring-red-800;
  }
</style>
