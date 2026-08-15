import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots'
import type {
  ClientContext, ChatConversationViewNode, ConversationMatch,
  ConversationNodeContext, ConversationNodeDefinition,
} from '@deepseek-ai/dsh-client-runtime/client'
import { NS, zhCN, en } from './locales.ts'
import type { ReviewChatData } from './ReviewNode.tsx'

export const name = 'dsh-code-defog-ui'
export const inject = ['slots', 'locale', 'conversationEvents']

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    'code-defog-ui': keyof typeof zhCN
  }
}

declare module '@deepseek-ai/dsh-client-ui-conversation/client' {
  interface ChatNodeDataMap {
    'code-defog-review': ReviewChatData
  }
}

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    'code-defog/review/start': { reviewId: string; workspace: string; title: string }
    'code-defog/review/progress': { reviewId: string; taskKey: string; taskTitle: string; status: string }
    'code-defog/review/end': { reviewId: string; status: 'complete' | 'error' }
  }
}

/** 审查状态：start 建态，progress/end 增量折叠（可仅凭日志重放）。 */
interface ReviewState extends ReviewChatData {
  readonly reviewId: string
}

function eventType(event: unknown): string {
  return (event as { type?: string }).type ?? ''
}

function eventData<T>(event: unknown): T {
  return (event as { data?: T }).data as T
}

/**
 * Chat 视图的最终业务节点：kind 派发到 conversation.chat.node 的键控渲染器。
 * v1 未注册键控渲染器时走通用节点回退；M4 补 inject 工厂与专属组件。
 */
function buildViewNode(
  context: ConversationNodeContext<ReviewState>,
): ChatConversationViewNode | null {
  if (!context.state) return null
  return {
    key: 'code-defog-review',
    kind: 'code-defog-review',
    id: context.id,
    target: 'chat',
    anchorSeq: context.start?.event.seq ?? 0,
    location: context.start?.location ?? { kind: 'unresolved' },
    visibility: 'visible',
    data: {
      reviewId: context.state.reviewId,
      workspace: context.state.workspace,
      status: context.state.status,
      tasks: context.state.tasks,
      ...(context.state.summary ? { summary: context.state.summary } : {}),
    } as ReviewChatData,
  }
}

const reviewNodeDefinition: ConversationNodeDefinition<ReviewState> = {
  kind: 'code-defog-review',
  target: 'chat',
  match(event) {
    const type = eventType(event)
    if (type === 'code-defog/review/start') {
      return { id: eventData<{ reviewId: string }>(event).reviewId, role: 'start' }
    }
    if (type === 'code-defog/review/progress' || type === 'code-defog/review/end') {
      return { id: eventData<{ reviewId: string }>(event).reviewId, role: 'update' }
    }
    return null
  },
  start(_context, match: ConversationMatch) {
    const data = eventData<{ reviewId: string; workspace: string; title: string }>(match.event)
    return {
      reviewId: data.reviewId,
      workspace: data.workspace,
      status: 'running',
      tasks: [{ task_key: 'overall', title: data.title, status: 'running' }],
    }
  },
  update(context, match: ConversationMatch) {
    const type = eventType(match.event)
    if (type === 'code-defog/review/end') {
      const data = eventData<{ status: 'complete' | 'error' }>(match.event)
      return { ...context.state, status: data.status }
    }
    const data = eventData<{ taskKey: string; taskTitle: string; status: string }>(match.event)
    const tasks = [...context.state.tasks]
    const index = tasks.findIndex((task) => task.task_key === data.taskKey)
    const next = { task_key: data.taskKey, title: data.taskTitle, status: data.status }
    if (index >= 0) tasks[index] = next
    else tasks.push(next)
    return { ...context.state, tasks }
  },
  publication() { return 'immediate' as const },
  buildViewNode,
}

export function apply(ctx: ClientContext): void {
  ctx.conversationEvents.register(reviewNodeDefinition)
  ctx.effect(() => ctx.locale.register(NS, { zh: zhCN, en }), 'code-defog-ui: dictionaries')

  // M4：键控 chat.node 渲染器（需 inject 工厂装配 ChatNodeOwnerProps）；
  //     工具卡片由宿主工具的 presentCall/presentResult 声明（数据意图）。
}
