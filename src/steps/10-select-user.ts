import { InlineKeyboard } from 'puregram'
import { BotSceneContext } from '../types/bot.js'
import { refreshUsers, users } from '../yougile.js'
import { BotPayload, isBotPayload } from '../bot-payload.js'
import { TelegramInlineKeyboardButton } from 'puregram/generated'

const MAX_USERS_ON_PAGE = 12

function generateUserSelectKeyboard(page: number = 0) {
  const maxPage = Math.ceil(users.length / MAX_USERS_ON_PAGE) - 1
  let paginationButtons: TelegramInlineKeyboardButton[] = []
  const visible = users.slice(
    page * MAX_USERS_ON_PAGE,
    (page + 1) * MAX_USERS_ON_PAGE
  )

  if (maxPage > 0) {
    paginationButtons = [
      InlineKeyboard.textButton({
        text: '⬅️',
        payload:
          page > 0 //
            ? BotPayload.SelectUserPagination + ':' + (page - 1)
            : 'noop'
      }),

      InlineKeyboard.textButton({
        text: `${page + 1} / ${maxPage + 1}`,
        payload: 'noop'
      }),

      InlineKeyboard.textButton({
        text: '➡️',
        payload:
          maxPage > page
            ? BotPayload.SelectUserPagination + ':' + (page + 1)
            : 'noop'
      })
    ]
  }

  return InlineKeyboard.keyboard([
    ...visible.map(user =>
      InlineKeyboard.textButton({
        text: user.realName || user.email,
        payload: BotPayload.SelectUser + ':' + user.id
      })
    ),
    paginationButtons
  ])
}

export async function selectUser(ctx: BotSceneContext): Promise<void> {
  if (
    ctx.is('callback_query') &&
    ctx.payload.data?.startsWith(BotPayload.GenerateAgain + ':')
  ) {
    return ctx.scene.step.go(2)
  }

  if (ctx.scene.step.firstTime || !ctx.is('callback_query')) {
    if (!users.length) {
      try {
        await refreshUsers()
      } catch {
        await ctx.send(
          'Не удалось загрузить сотрудников YouGile. Попробуйте /start позже.'
        )
        return ctx.scene.leave()
      }
    }

    const keyboard = generateUserSelectKeyboard()

    if (ctx.is('callback_query')) {
      await ctx.editText('[1/3] 👤 Выберите сотрудника:', {
        reply_markup: keyboard
      })
      return
    }

    await ctx.send('[1/3] 👤 Выберите сотрудника:', { reply_markup: keyboard })
    return
  }

  const [key, arg] = (ctx.payload.data ?? '').split(':')
  if (!isBotPayload(key)) return void ctx.answerCallbackQuery()

  if (key === BotPayload.SelectUserPagination && !Number.isNaN(arg)) {
    await ctx.editText('[1/3] 👤 Выберите сотрудника:', {
      reply_markup: generateUserSelectKeyboard(Number(arg))
    })
    return
  }

  if (key === BotPayload.SelectUser) {
    const userExists = users.some(e => e.id === arg)

    if (!userExists) return
    ctx.scene.state.userId = arg

    return ctx.scene.step.next()
  }

  return void ctx.answerCallbackQuery()
}
