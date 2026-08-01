const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "img-src * data: blob:",
  "media-src *",
  "font-src 'self' fonts.gstatic.com",
  "style-src 'self' 'unsafe-inline'",
  "frame-src 'self' https://nuzlocke.vercel.app",
  "worker-src 'self' blob:",
  "connect-src 'self' *.ingest.sentry.io *.googletagmanager.com *.google-analytics.com *.nuzlocke.app cdn.statically.io c.bin.com fonts.gstatic.com raw.githubusercontent.com",
  "script-src 'self' 'unsafe-eval' 'unsafe-inline' cdn.jsdelivr.net *.googletagmanager.com *.google-analytics.com"
].join('; ')

const LEGACY_GUIDE_REDIRECTS = {
  vi: 'violet',
  sc: 'scarlet',
  sw: 'sword',
  sh: 'shield',
  usun: 'ultra-sun',
  umoon: 'ultra-moon',
  bl2: 'black-2',
  wh2: 'white-2',
  bl2c: 'black-2-challenge',
  wh2c: 'white-2-challenge',
  bl: 'black',
  wh: 'white',
  bd: 'brilliant-diamond',
  sp: 'shining-pearl',
  radred: 'radical-red',
  renplat: 'renegade-platinum',
  pt: 'platinum',
  d: 'diamond',
  p: 'pearl',
  or: 'omega-ruby',
  as: 'alpha-sapphire',
  em: 'emerald',
  incem: 'inclement-emerald',
  saph: 'sapphire',
  stormsilv: 'storm-silver',
  sacredgold: 'sacred-gold',
  hg: 'heart-gold',
  ss: 'soul-silver',
  silv: 'silver',
  crys: 'crystal',
  fr: 'fire-red',
  lg: 'leaf-green',
  yel: 'yellow'
}

export async function handle({ event, resolve }) {
  const guideAlias = /^\/guides\/([^/]+)$/.exec(event.url.pathname)?.[1]
  const guideDestination = LEGACY_GUIDE_REDIRECTS[guideAlias]
  const response =
    event.url.pathname === '/index.html'
      ? new Response(null, { status: 307, headers: { location: '/' } })
      : guideDestination
      ? new Response(null, {
          status: 308,
          headers: { location: `/guides/${guideDestination}` }
        })
      : await resolve(event)

  response.headers.set('content-security-policy', CONTENT_SECURITY_POLICY)
  response.headers.set('x-content-type-options', 'nosniff')
  response.headers.set('x-frame-options', 'DENY')
  response.headers.set('referrer-policy', 'strict-origin')
  response.headers.set(
    'permissions-policy',
    'camera=(self), geolocation=(), microphone=()'
  )
  return response
}
