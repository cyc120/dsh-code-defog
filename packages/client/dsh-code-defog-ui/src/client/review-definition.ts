import type { ChatConversationViewNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { ConversationNodeDefinition } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { ReviewChatData } from './ReviewNode.tsx'

declare module '@deepseek-ai/dsh-client-ui-chat/client' {
  interface ChatNodeDataMap {
    'code-defog-review': ReviewChatData
  }
}

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    'code-defog/review/start': { reviewId: string; workspace: string; title: string }
    'code-defog/review/progress': { reviewId: string; taskKey: string; taskTitle: string; status: string }
    'code-defog/review/end': { reviewId: string; status: 'complete' | 'error'; summary?: string }
  }
}

/** 审查状态：start 建态，progress/end 增量折叠（可仅凭日志重放）。 */
interface ReviewState extends ReviewChatData {
  readonly reviewId: string
}

export const reviewNodeDefinition: ConversationNodeDefinition<ReviewState> = {
  kind: 'code-defog-review',
  target: 'chat',
  match(event) {
    if (event.type === 'code-defog/review/start') {
      return { id: event.data.reviewId, role: 'start' }
    }
    if (event.type === 'code-defog/review/progress' || event.type === 'code-defog/review/end') {
      return { id: event.data.reviewId, role: 'update' }
    }
    return null
  },
  start(_context, { event }) {
    if (event.type !== 'code-defog/review/start') throw new Error('Missing review start event')
    const { reviewId, workspace, title } = event.data
    return {
      reviewId, workspace, status: 'running',
      tasks: [{ task_key: 'overall', title, status: 'running' }],
    }
  },
  update({ state }, { event }) {
    if (state.status !== 'running') return state
    if (event.type === 'code-defog/review/end') {
      const { status, summary } = event.data
      return {
        ...state, status, summary,
        tasks: state.tasks.map(task =>
          task.status === 'running' ? { ...task, status } : task),
      }
    }
    if (event.type !== 'code-defog/review/progress') return state
    const { taskKey, taskTitle, status } = event.data
    const tasks = [...state.tasks]
    const index = tasks.findIndex(task => task.task_key === taskKey)
    const next = { task_key: taskKey, title: taskTitle, status }
    if (index >= 0) tasks[index] = next
    else tasks.push(next)
    return { ...state, tasks }
  },
  buildViewNode(context): ChatConversationViewNode | null {
    if (!context.state || !context.start) return null
    return {
      key: context.key,
      kind: 'code-defog-review',
      id: context.id,
      target: 'chat',
      anchorSeq: context.start.event.seq,
      location: context.start.location,
      visibility: 'visible',
      data: context.state,
    }
  },
}
