import type { StepContext } from '@puregram/scenes'
import type { CallbackQueryUpdate, MessageUpdate } from 'puregram'

export type MainSceneState = Record<'userId' | 'dateStart' | 'dateEnd', string>
export type BotUpdate = MessageUpdate | CallbackQueryUpdate
export type BotSceneContext = StepContext<MainSceneState, BotUpdate>
