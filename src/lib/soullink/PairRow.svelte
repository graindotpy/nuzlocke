<script>
  import { PIcon } from '$lib/components/core'
  import { NuzlockeStates } from '$lib/data/states'
  import { capitalise, regionise, unslugify } from '$lib/utils/string'

  export let pair
  export let playerAName = 'Player 1'
  export let playerBName = 'Player 2'
  export let role = null
  export let numbered = false

  const pokemonName = (encounter) =>
    regionise(capitalise(unslugify(encounter?.pokemon || 'Unknown')))

  const encounterLabel = (encounter) =>
    encounter?.nickname
      ? `${encounter.nickname} the ${pokemonName(encounter)}`
      : pokemonName(encounter)
</script>

<article
  class:opacity-60={!pair.living && pair.complete}
  class="overflow-hidden rounded-lg border-2 border-gray-200 bg-white shadow-sm dark:border-gray-700 dark:bg-gray-900"
>
  <header
    class="flex min-h-[2.75rem] items-center justify-between gap-3 border-b border-gray-200 bg-gray-50 px-3 py-2 dark:border-gray-700 dark:bg-gray-800"
  >
    <div class="min-w-0">
      <span class="block truncate font-bold">
        {#if numbered && pair.partyIndex >= 0}{pair.partyIndex + 1}.
        {/if}{pair.location}
      </span>
      {#if !pair.complete}
        <small class="text-orange-600 dark:text-orange-300"
          >Waiting for the matching encounter</small
        >
      {:else if !pair.living}
        <small class="text-gray-500 dark:text-gray-400"
          >This pair cannot join the party</small
        >
      {/if}
    </div>
    <slot name="actions" />
  </header>

  <div class="grid grid-cols-2 divide-x divide-gray-200 dark:divide-gray-700">
    <div class="min-w-0 p-3">
      <p
        class="mb-2 truncate text-xs font-bold text-gray-500 dark:text-gray-400"
      >
        {playerAName}{role === 'a' ? ' (you)' : ''}
      </p>
      {#if pair.a}
        <div class="flex items-center gap-3">
          <PIcon name={pair.a.pokemon} className="block shrink-0 scale-150" />
          <div class="min-w-0">
            <p class="truncate text-sm font-bold">{encounterLabel(pair.a)}</p>
            <small class="text-gray-500 dark:text-gray-400">
              {NuzlockeStates[Number(pair.a.status)]?.state || 'Planned'}
            </small>
          </div>
        </div>
      {:else}
        <p class="py-2 text-sm italic text-gray-400">No encounter yet</p>
      {/if}
    </div>

    <div class="min-w-0 p-3">
      <p
        class="mb-2 truncate text-xs font-bold text-gray-500 dark:text-gray-400"
      >
        {playerBName}{role === 'b' ? ' (you)' : ''}
      </p>
      {#if pair.b}
        <div class="flex items-center gap-3">
          <PIcon name={pair.b.pokemon} className="block shrink-0 scale-150" />
          <div class="min-w-0">
            <p class="truncate text-sm font-bold">{encounterLabel(pair.b)}</p>
            <small class="text-gray-500 dark:text-gray-400">
              {NuzlockeStates[Number(pair.b.status)]?.state || 'Planned'}
            </small>
          </div>
        </div>
      {:else}
        <p class="py-2 text-sm italic text-gray-400">No encounter yet</p>
      {/if}
    </div>
  </div>
</article>
