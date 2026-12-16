import 'dotenv/config'
import './config.js'

import { Telegram } from 'puregram'
import { session } from '@puregram/session'
import { scenes, StepScene } from '@puregram/scenes'

import type { BotUpdate, MainSceneState } from './types/bot.js'
import * as sceneSteps from './steps/index.js'

import dayjs from 'dayjs'
import 'dayjs/locale/ru.js'
import customParseFormat from 'dayjs/plugin/customParseFormat.js'
import { BotPayload } from './bot-payload.js'
import { applySocksDispatcher } from './proxy.js'
import { syncInBackground } from './yougile.js'
dayjs.locale('ru')
dayjs.extend(customParseFormat)

const telegram = Telegram.fromToken(process.env.TG_TOKEN, {
  autoAnswerCallbackQuery: true
})
applySocksDispatcher(telegram)

const whitelist = process.env.TG_WHITELIST
  ? new Set(process.env.TG_WHITELIST.split(','))
  : undefined

telegram.use(
  (ctx, next) => {
    if (!ctx.is('message') && !ctx.is('callback_query')) return
    if (!ctx.from || (whitelist && !whitelist.has(String(ctx.from.id)))) return
    return next()
  },
  { priority: 'high' }
)

const main = new StepScene<MainSceneState, BotUpdate>('main', [
  sceneSteps.selectUser,
  sceneSteps.selectDateSpan,
  sceneSteps.selectReportFormat
])

const bot = telegram.extend(session()).extend(
  scenes({
    scenes: [main],
    passthrough: ctx =>
      (ctx.is('message') && !!ctx.text?.startsWith('/start')) ||
      (ctx.is('callback_query') &&
        !!ctx.data?.startsWith(BotPayload.GenerateAgain + ':'))
  })
)

bot.onMessage(ctx => {
  if (ctx.text?.startsWith('/start')) return ctx.scene.enter('main')
})

bot.onCallbackQuery(ctx => {
  if (!ctx.data?.startsWith(BotPayload.GenerateAgain + ':')) return
  const [, userId, dateStart, dateEnd, format] = ctx.data.split(':')
  if (!userId || !dateStart || !dateEnd || !['count', 'xlsx'].includes(format))
    return

  const state: MainSceneState = {
    userId: userId.replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5'),
    dateStart: dayjs(dateStart, 'YYYYMMDD').format('YYYY-MM-DD'),
    dateEnd: dayjs(dateEnd, 'YYYYMMDD').format('YYYY-MM-DD')
  }
  return ctx.scene.enter('main', { state })
})

bot.catch((error, ctx) => {
  console.error(`Telegram update ${ctx.raw.update_id} failed:`, error.message)
})

void syncInBackground()
await bot.startPolling({
  allowedUpdates: ['message', 'callback_query'],
  sequentializeBy: raw =>
    (raw.message?.from ?? raw.callback_query?.from)?.id.toString()
})
console.log('Bot running')
