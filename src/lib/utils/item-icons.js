const BASE = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items'

export const ITEM_FALLBACK = `${BASE}/poke-ball.png`

const normalizeItemName = (name = '') =>
  name
    .toLowerCase()
    .replace(/--held$/u, '')
    .replace(/berry$/u, '-berry')

export const itemIconUrl = (name = '') => {
  const normalized = normalizeItemName(name)
  return normalized ? `${BASE}/${normalized}.png` : ITEM_FALLBACK
}
