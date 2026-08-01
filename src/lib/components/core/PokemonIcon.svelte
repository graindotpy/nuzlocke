<script>
  import { itemIconUrl, ITEM_FALLBACK } from '$lib/utils/item-icons'

  export let name = 'unknown-pokemon2',
    className = '',
    type = 'm'
</script>

{#if type === 'item'}
  <span class="pkitem-wrapper {$$restProps.class || ''} {className}">
    <img
      class="pkitem-icon"
      src={itemIconUrl(name)}
      alt={name}
      width="18"
      height="18"
      loading="lazy"
      on:error={(event) => {
        if (event.currentTarget.src !== ITEM_FALLBACK) {
          event.currentTarget.src = ITEM_FALLBACK
        }
      }}
    />
    <slot />
  </span>
{:else}
  <span class="pk{type}-wrapper {$$restProps.class || ''} {className}">
    <i
      class:pkm-sevii={name?.includes('sevii')}
      class:pkm-hoennian={name?.includes('-hoenn')}
      class="pk{type} pk{type}-{name}"
    />
    <slot />
  </span>
{/if}

<style>
  .pkitem-icon {
    display: inline-block;
    vertical-align: middle;
    image-rendering: pixelated;
  }
</style>
