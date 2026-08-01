<script>
  import { onMount } from 'svelte'

  import { activeGame, getGameStore } from '$lib/store'
  import {
    destroySoulLinkClient,
    getSoulLinkClient,
    loadSoulLinkMetadata
  } from '$lib/soullink/client'

  let activeRunId

  onMount(() => {
    const unsubscribe = activeGame.subscribe((runId) => {
      if (activeRunId && activeRunId !== runId) {
        destroySoulLinkClient(activeRunId)
      }
      activeRunId = runId

      if (!runId || !loadSoulLinkMetadata(runId)) return

      const client = getSoulLinkClient({
        runId,
        gameStore: getGameStore(runId)
      })

      // A temporary network failure should not prevent the rest of the app
      // from loading. The client keeps retrying while this run is active.
      client.restore().catch(() => {})
    })

    return () => {
      unsubscribe()
      if (activeRunId) destroySoulLinkClient(activeRunId)
    }
  })
</script>
