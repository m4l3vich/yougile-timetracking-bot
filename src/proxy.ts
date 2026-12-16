import { socksDispatcher } from 'fetch-socks'
import { Telegram } from 'puregram'

const DEFAULT_SOCKS_PORT = 1080

export function applySocksDispatcher(telegram: Telegram) {
  const value = process.env.SOCKS5_PROXY

  if (!value) {
    console.log('SOCKS5_PROXY is not set, connecting to Telegram directly')
    return
  }

  let u: URL
  try {
    u = new URL(value)
  } catch {
    throw new Error(
      `SOCKS5_PROXY is not a valid URL: ${value}. ` +
        'Expected socks5://{user}:{pass}@{addr}:{port} or socks5://{addr}:{port}'
    )
  }

  if (!/^socks[45]h?:$/.test(u.protocol)) {
    throw new Error(
      `SOCKS5_PROXY has unsupported protocol "${u.protocol}", expected socks5:// or socks4://`
    )
  }

  const port = u.port ? Number(u.port) : DEFAULT_SOCKS_PORT
  const dispatcher = socksDispatcher({
    type: u.protocol.startsWith('socks4') ? 4 : 5,
    host: u.hostname,
    port,
    userId: u.username ? decodeURIComponent(u.username) : undefined,
    password: u.password ? decodeURIComponent(u.password) : undefined
  })

  // INFO: `onRequestIntercept` runs *after* puregram rebuilds `init` for media
  // uploads, `onBeforeRequest` runs before it — so hooking here guarantees the
  // dispatcher survives on every request, including `sendDocument` & friends
  telegram.useHook('onRequestIntercept', (context, next) => {
    Object.assign(context.init!, { dispatcher })
    return next()
  })

  console.log(
    `Routing Telegram traffic through SOCKS proxy ${u.hostname}:${port}`
  )
}
