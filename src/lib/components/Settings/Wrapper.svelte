<script>
  import { settingsDefault, getSetting } from './_data'
  import { parse, activeGame, savedGames } from '$lib/store'

  export let id, on = undefined, condition = true
  export let setting

  $: parse(saves => {
    const { settings } = saves[$activeGame] || {}
    setting = (settings || settingsDefault)[getSetting(id)]
  })($savedGames)
</script>

{#if !on || (+setting === +on && condition)}
  <slot setting={+setting} />
{:else}
  <slot setting={+setting} name=else />
{/if}
