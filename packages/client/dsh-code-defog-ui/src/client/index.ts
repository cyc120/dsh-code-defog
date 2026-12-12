import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-ui-chat/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots'
import { reviewNodeDefinition } from './review-definition.ts'
import { NS, zhCN, en } from './locales.ts'
import { ReviewNode } from './ReviewNode.tsx'

export const name = 'dsh-code-defog-ui'
export const inject = ['slots', 'locale', 'uiConversation']

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    'code-defog-ui': keyof typeof zhCN
  }
}

export function apply(ctx: ClientContext): void {
  ctx.uiConversation.events.register(reviewNodeDefinition)
  ctx.effect(() => ctx.locale.register(NS, { zh: zhCN, en }), 'code-defog-ui: dictionaries')

  ctx.slots.inject('conversation.chat.node', () => ctx.slots.register({
    name: 'conversation.chat.node', key: 'code-defog-review', locale: NS,
  }, ReviewNode))
}
