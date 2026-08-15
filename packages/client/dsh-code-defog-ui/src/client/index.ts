import { createElement } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import type {
  ClientContext, ConversationNodeDefinition,
} from '@deepseek-ai/dsh-client-runtime/client'
import type { ChatNodeViewProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import { CaseCard } from './CaseCard.tsx'
import type { CaseCardData } from './CaseCard.tsx'
import { ReviewNode } from './ReviewNode.tsx'
import type { ReviewChatData } from './ReviewNode.tsx'
import { NS, zhCN, en } from './locales.ts'

export const name = 'dsh-code-defog-ui'

declare module '@deepseek-ai/dsh-client-ui-conversation/client' {
  interface ChatNodeDataMap {
    'code-defog-review': ReviewChatData
  }
}

declare module '@deepseek-ai/dsh-client-runtime/client' {
  interface ConversationStepDataMap {
    'code-defog-review': ReviewChatData
  }
}

/**
 * 审查会话节点：把 code-defog/review/* 事件族折叠成单一业务行。
 * match 只读当前事件；进度增量可仅凭日志重放。
 */
const reviewNodeDefinition: ConversationNodeDefinition = {
  key: 'code-defog-review',
  match(event) {
    const type = (event as { type?: string }).type ?? ''
    return type.startsWith('code-defog/review/')
  },
  // 状态折叠（incremental：progress 覆盖任务图；end 收尾）
  fold(state: ReviewChatData | undefined, event: { type: string; data?: Record<string, unknown> }) {
    if (event.type === 'code-defog/review/start') {
      const d = (event.data ?? {}) as { reviewId?: string; workspace?: string; title?: string }
      return { reviewId: d.reviewId ?? '', workspace: d.workspace ?? '', status: 'running' as const, tasks: [] }
    }
    if (!state) return state
    if (event.type === 'code-defog/review/progress') {
      const d = (event.data ?? {}) as { taskKey?: string; taskTitle?: string; status?: string }
      const tasks = [...state.tasks]
      const index = tasks.findIndex((t) => t.task_key === d.taskKey)
      const next = { task_key: d.taskKey ?? '', title: d.taskTitle ?? '', status: d.status ?? 'running' }
      if (index >= 0) tasks[index] = next
      else tasks.push(next)
      return { ...state, tasks }
    }
    if (event.type === 'code-defog/review/end') {
      const d = (event.data ?? {}) as { status?: 'complete' | 'error'; summary?: string }
      return { ...state, status: d.status ?? 'complete', summary: d.summary }
    }
    return state
  },
}

export function apply(ctx: ClientContext) {
  // i18n 命名空间（跟随 DSH locale 系统）
  ctx.slots.register({ name: 'locale.namespace', key: NS }, { zhCN, en } as never)

  // 1) 审查会话节点
  ctx.slots.register({ name: 'conversation.chat.node', key: 'code-defog-review', locale: NS }, (
    props: ChatNodeViewProps<ReviewChatData>,
  ) => createElement(ReviewNode, props))

  // 2) 工具卡片：code_defog_case_evidence / list_cases / approve 的结果视图
  const caseCard = (props: { data: CaseCardData }) => createElement(CaseCard, props)
  ctx.slots.register({ name: 'tool.call.toolview', key: 'code_defog_case_evidence', locale: NS }, caseCard)
  ctx.slots.register({ name: 'tool.call.toolview', key: 'code_defog_approve', locale: NS }, caseCard)

  // 3) 审查启动卡片：展示 workspace + scope
  ctx.slots.register({ name: 'tool.call.toolview', key: 'code_defog_review_run', locale: NS }, (
    props: { data: { workspace?: string; scope?: string } },
  ) => createElement('div', { style: undefined }, [
    `全项目审查：${props.data?.workspace ?? ''}（${props.data?.scope ?? 'fast'}）`,
  ]))

  // 4) 定义注册（M0 对齐：Definition 的宿主注册 API 以发行版为准）
  ctx.conversationNodes?.register?.(reviewNodeDefinition)
}
