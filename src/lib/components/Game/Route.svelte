<script>
  import { afterUpdate, getContext, onDestroy } from 'svelte'
  import { fade } from 'svelte/transition'
  import {
    patch,
    addlocation,
    removelocation,
    hidelocation,
    read
  } from '$lib/store'

  import { toDbLocation } from '$utils/link'
  import { insertList } from '$utils/arr'
  import { shortuuid } from '$utils/uuid'
  import { slugify } from '$utils/string'
  import { NuzlockeGroups } from '$lib/data/states'

  import { Tooltip } from '$lib/components/core'
  import CustomLocation from './CustomLocation.svelte'
  import StarterType from '$lib/components/starter-type.svelte'
  import GymCard from '$lib/components/gym-card.svelte'
  import PokemonSelector from '$lib/components/pokemon-selector.svelte'

  import {
    hideRouteF,
    isRoute,
    isGym,
    isStarter,
    isCustom,

    showStarterRoute,
    showRoute,
    showGym,
    showCustom
  } from './_predicates'
  import { filterEntry } from './_filters'

  export let route,
    game,
    filters,
    search,
    progress = '',
    className = ''
  let store, key, data = {}
  $: ({ store, key, data = {} } = game || {})

  const { getPkmns } = getContext('game')

  let starter = data.__starter || 'fire'

  /** Custom route handlers & Empty routes */
  let custom = [],
    hiddenLocations = [],
    bossTeamIds = [],
    team = [],
    hiddenLength = 0,
    currentData = {},
    dupelines = new Set(),
    misslines = new Set(),
    hideRoute = (_) => false
  let subscribedStore
  let unsubscribeStore = () => {}
  let evolineRequest = 0

  const getStateMons = (state, group) =>
    Object.values(state)
      .filter((p) => p && (!p.status || group.includes(p?.status)))
      .map((p) => p.pokemon)
      .filter((i) => i)

  const toEvolineSet = (group) =>
    new Set(Object.values(group).map((p) => p?.evoline).filter((i) => i))

  const updateDupes = async (state) => {
    const request = ++evolineRequest
    const [dupes, misses] = await Promise.all([
      getPkmns(getStateMons(state, NuzlockeGroups.Dupes)),
      getPkmns(getStateMons(state, NuzlockeGroups.MissDupes))
    ])

    if (request !== evolineRequest) return

    dupelines = toEvolineSet(dupes)
    misslines = toEvolineSet(misses)
  }

  $: if (store && store !== subscribedStore) {
    unsubscribeStore()
    subscribedStore = store
    unsubscribeStore = store.subscribe(
      read((state) => {
        currentData = state
        starter = state.__starter || 'fire'
        custom = state.__custom || []
        hiddenLocations = state.__hidden || []
        hiddenLength = hiddenLocations.length
        team = state.__team || []
        bossTeamIds = (state.__teams || []).map((i) => i.id)
        hideRoute = hideRouteF(state)
        updateDupes(state)
      })
    )
  }

  onDestroy(() => unsubscribeStore())

  const onnewlocation = (e) => {
    const index = e.detail.id + 1
    const loc = { type: 'custom', name: '', id: shortuuid(), index }
    store.update(addlocation(loc))
  }

  const ondeletelocation = (e) => {
    const id = e.detail.id
    store.update(removelocation(id))
  }

  const onhidelocation = (e) => {
    const id = e.detail.id
    store.update(hidelocation(id))
  }

  /** Event Handlers */
  const setstarter = (e) => {
    starter = e.detail.value
    game.store.update(patch({ __starter: starter }))
  }

  export const setnav = (e) =>
    setloc(`boss-${e.detail.value}`, e.detail.value + 20)

  export const setroute =
    ({ name, id }) =>
    () =>
      setloc(`route-${name}`, id + 10)

  let scroll, ulRef
  const scrollToItem = (id) => {
    document.getElementById(id).scrollIntoView({
      behavior: 'smooth',
      block: 'center'
    })
  }

  const setloc = (id, i) => {
    document.getElementById(id) ? scrollToItem(id) : (scroll = id)
  }

  const locid = (p, i) => {
    return p.type === 'custom'
      ? slugify(`${p.type}-${p.name}-${p.id}`)
      : slugify(`${p.type}-${p.name}-${p.origPos}`)
  }

  afterUpdate(() => {
    if (!scroll) return
    setTimeout(scrollToItem.bind({}, scroll))
    scroll = null
  })

  $: routeList = insertList(route, custom)
</script>

<ul bind:this={ulRef} class="flex flex-col gap-y-0 lg:gap-y-2 {className}">
  {#each routeList as p, id (locid(p, id))}
    {@const isHidden = !filterEntry(filters, search, currentData, progress - 1)(p)}

  {#if isStarter(p)}
      <li
        class="flex items-center gap-x-2"
        id="route-{p.name}"
        in:fade
        out:fade={{ duration: 100 }}
        class:hidden={isHidden || !showStarterRoute(p, filters, hideRoute)}
      >
        <PokemonSelector
          {id}
          {store}
          value={currentData.Starter}
          {team}
          {dupelines}
          {misslines}
          {hiddenLength}
          encounters={p.encounters}
          type="starter"
          location="Starter"
          locationName="Starter"
          on:new={onnewlocation}
        >
          <div
            slot="location"
            class="-mr-1 flex flex-row-reverse items-center gap-x-2 lg:-ml-6 lg:flex-row"
          >
            <StarterType {key} on:select={setstarter} bind:starter />
            <p>
              Starter* <Tooltip
                >Selecting a starter type modifies Rival encounters.</Tooltip
              >
            </p>
          </div>
        </PokemonSelector>
      </li>
    {:else if isRoute(p)}
      <li
        class="location"
        id="route-{p.name}"
        in:fade
        out:fade={{ duration: 100 }}
        class:hidden={isHidden || !showRoute(p, filters, hideRoute)}
      >
        <PokemonSelector
          {id}
          {store}
          value={currentData[p.name]}
          {team}
          {dupelines}
          {misslines}
          {hiddenLength}
          infolink={toDbLocation(key, p.name)}
          location={p.name}
          encounters={p.encounters}
          on:hide={onhidelocation}
          on:new={onnewlocation}
        />
      </li>
    {:else if isCustom(p)}
      <li
        class="location flex items-center gap-x-2"
        id="custom-{p.index}"
        in:fade
        out:fade={{ duration: 100 }}
        class:hidden={isHidden || !showCustom(p, filters, hideRoute)}
      >
        <PokemonSelector
          type="custom"
          locationName={p.name}
          location={p.id}
          {id}
          {store}
          value={currentData[p.id]}
          {team}
          {dupelines}
          {misslines}
          {hiddenLength}
          on:new={onnewlocation}
          on:delete={ondeletelocation}
        >
          <svelte:fragment slot="location">
            <CustomLocation {store} id={p.id} />
          </svelte:fragment>
        </PokemonSelector>
      </li>
    {:else if isGym(p)}
      <li
        class="boss -mb-4 md:my-2"
        class:hidden={isHidden || !showGym(p, filters)}
        id="boss-{id}"
        in:fade
        out:fade={{ duration: 100 }}
      >
        <GymCard
          forceVs
          {starter}
          game={key}
          id={p.value}
          defeated={bossTeamIds.includes(p.value)}
          location={p.name}
          type={p.group}
        />
      </li>
    {/if}
  {/each}
</ul>

<style>
  li {
    scroll-margin-top: 28px;
    @apply snap-start;
  }

  @media (min-width: theme('screens.md')) {
    li.location {
      scroll-margin-top: 32px;
    }
  }
</style>
