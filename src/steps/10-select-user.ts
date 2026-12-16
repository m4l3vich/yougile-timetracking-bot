import { InlineKeyboard, type TelegramInlineKeyboardButton } from 'puregram'
import { BotSceneContext } from '../types/bot.js'
import { refreshUsers, users } from '../yougile.js'
import { BotPayload, isBotPayload } from '../bot-payload.js'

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

  const rows = visible.map(user => [
    InlineKeyboard.textButton({
      text: user.realName || user.email,
      payload: BotPayload.SelectUser + ':' + user.id
    })
  ])
  if (paginationButtons.length) rows.push(paginationButtons)
  return InlineKeyboard.keyboard(rows)
}

export async function selectUser(ctx: BotSceneContext): Promise<void> {
  if (
    ctx.kind === 'callback_query' &&
    ctx.data?.startsWith(BotPayload.GenerateAgain + ':')
  ) {
    return ctx.scene.step.go(2)
  }

  if (ctx.scene.step.firstTime || ctx.kind === 'message') {
    if (!users.length) {
      try {
        await refreshUsers()
      } catch {
        const error =
          'Не удалось загрузить сотрудников YouGile. Попробуйте /start позже.'
        if (ctx.kind === 'message') await ctx.send(error)
        else await ctx.edit(error)
        return ctx.scene.leave()
      }
    }

    const keyboard = generateUserSelectKeyboard()

    if (ctx.kind === 'callback_query') {
      await ctx.edit('[1/3] 👤 Выберите сотрудника:', {
        reply_markup: keyboard
      })
      return
    }

    await ctx.send('[1/3] 👤 Выберите сотрудника:', { reply_markup: keyboard })
    return
  }

  const [key, arg] = (ctx.data ?? '').split(':')
  if (!isBotPayload(key)) return

  if (key === BotPayload.SelectUserPagination && !Number.isNaN(arg)) {
    await ctx.edit('[1/3] 👤 Выберите сотрудника:', {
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
}
