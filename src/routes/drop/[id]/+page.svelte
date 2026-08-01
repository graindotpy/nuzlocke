<script>
  export let data

  import { updateGame, savedGames, IDS } from '$lib/store'
  import { uuid } from '$lib/utils/uuid'
  import { Loader } from '$c/core'
  import { onMount } from 'svelte'

  onMount(() => {
    const conflictsWithLocalRun =
      window.localStorage.getItem(IDS.game(data.save.id)) !== null ||
      window.localStorage.getItem(IDS.soulLink(data.save.id)) !== null
    const importedSave = {
      ...data.save,
      id: conflictsWithLocalRun ? uuid() : data.save.id
    }

    window.localStorage.setItem(
      IDS.game(importedSave.id),
      JSON.stringify(data.data)
    )
    savedGames.update(updateGame(importedSave))
    window.location = '/saves'
  })
</script>

<svelte:head>
  <meta name="robots" content="nofollow, noindex" />
</svelte:head>

<Loader />
