<script>
  import { browser, dev } from '$app/environment'
  import { setContext, afterUpdate } from 'svelte'
  import { writable } from 'svelte/store'

  import { page } from '$app/stores'
  import { activeGame, createUser, parse, readdata, savedGames } from '$lib/store'

  import { Expanded as Games, RegionMap } from '$lib/data/games'
  import { GameHeading, NavHeading } from '$c/navs'
  import SoulLinkSync from '$lib/components/SoulLinkSync.svelte'

  import { fetchData, fetchLeague, fetchRoute } from '$utils/fetchers'
  import { normalise } from '$utils/string'

  import Modal from 'svelte-simple-modal'
  import deferStyles from '$lib/utils/defer-styles'

  let path
  $: path = $page.url.pathname

  const region = writable('unknown')
  setContext('region', region)

  afterUpdate(() => {
    const [, id, , game] = readdata()

    if (id === 'blazingem') deferStyles('/assets/pokemon-blazingem.css')
    if (id?.includes('radred')) deferStyles('/assets/pokemon-radicalred.css')
    if (browser) setTimeout(() => document.body.classList.add('lazy-pkm'), 0)
  })

  setContext('game', {
    getLeague: fetchLeague,
    getAllPkmn: () => fetchData().then((res) => Object.values(res.aliasMap)),
    getPkmn: (id) =>
      fetchData().then((p = {}) => {
        const nid = normalise(id)
        return p.idMap[nid] || p.aliasMap[nid] || p.nameMap[nid]
      }),
    getPkmns: (ids = []) =>
      fetchData().then((p = {}) => {
        let result = {}
        for (const id of ids) {
          const nid = normalise(id).trim()
          const res = p.idMap[nid] || p.aliasMap[nid] || p.nameMap[nid]

          if (!nid) continue
          if (!res) {
            console.error('Error reading ', nid)
            continue
          }

          result[res.alias] = res
        }
        return result
      })
  })

  const onresize = () => (document.body.height = window.innerHeight)

  let activeGameKey
  $: parse((games) => {
    activeGameKey = games[$activeGame]?.game
    region.set(RegionMap[activeGameKey] ?? 'unknown')
  })($savedGames)

  $: if (browser && activeGameKey) {
    fetchData()

    const pid = Games[activeGameKey]?.pid
    if (pid) fetchRoute(pid)
  }

  $: createUser()
</script>

<svelte:window on:resize={onresize} />
<svelte:head>
  <meta name="robots" content="follow, index" />
  <link
    rel="preload"
    as="image"
    href="https://img.nuzlocke.app/assets/pokemon-v6.png"
  />
</svelte:head>

<SoulLinkSync />

<Modal
  closeButton={false}
  styleBg={{ background: 'rgba(0, 0, 0, 0.8)', zIndex: 9999 }}
  classBg="modal-positioning overflow-y-scroll"
  classWindowWrap="!m-4"
  classWindow="!bg-transparent"
  classContent="!p-0 !overflow-visible"
>
  {#key $activeGame}
    {#if ['/game', '/box', '/graveyard', '/soullink'].includes(path)}
      <GameHeading />
    {:else}
      <NavHeading />
    {/if}
    <slot />
  {/key}
</Modal>
