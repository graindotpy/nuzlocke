export const SPRITE = 'https://img.nuzlocke.app/sprites'
export const CUSTOM = 'https://img.nuzlocke.app/sprites'
export const IMG = 'https://img.nuzlocke.app'
export const SHARE = 'https://share.nuzlocke.app'

export const DATA = '/api'

// These were previously served through Vercel rewrites in production. Use the
// upstream URLs directly so the same build also works on Render/adapter-node.
export const QRCODE =
  'https://cdn.jsdelivr.net/gh/davidshimjs/qrcodejs@gh-pages/qrcode.min.js'

export const INSTASCAN =
  'https://cdn.jsdelivr.net/gh/schmich/instascan-builds@master/instascan.min.js'

export const UNOWN = 'https://img.nuzlocke.app/sprites/unown.png?v=1'

export const createImgUrl = (p, { ext = 'webp', shiny = false } = {}) => {
  if (!p) return UNOWN
  if (p.imgUrl) return `${CUSTOM}${p.imgUrl}.${ext}`

  const normalId = ('' + (p.imgId || p.sprite || ''))
    .replace('.png', '')
    .replace('.webp', '')

  if (!normalId) return UNOWN

  if (shiny) return `${SPRITE}/shiny/${normalId}.${ext}`
  return `${SPRITE}/base/${normalId}.${ext}`
}
