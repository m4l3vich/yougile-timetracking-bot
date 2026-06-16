import { socksDispatcher } from 'fetch-socks'
import { Telegram } from 'puregram'

export function applySocksDispatcher(telegram: Telegram) {
  if (!process.env.SOCKS5_PROXY) return

  const u = new URL(process.env.SOCKS5_PROXY)
  const dispatcher = socksDispatcher({
    type: u.protocol.startsWith('socks4') ? 4 : 5,
    host: u.hostname,
    port: Number(u.port),
    userId: u.username ? decodeURIComponent(u.username) : undefined,
    password: u.password ? decodeURIComponent(u.password) : undefined
  })

  telegram.onBeforeRequest(context => {
    context.init.dispatcher = dispatcher
    return context
  })
}
