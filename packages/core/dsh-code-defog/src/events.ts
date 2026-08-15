/**
 * 可回放会话事件族（UI ConversationNode 的数据源）。
 *
 * 设计遵循 adding-a-conversation-node.md：
 *  - 每个事件携带稳定业务 id（reviewId / caseId）；
 *  - 增量事件必须可仅凭日志 seq 重放；
 *  - SessionEventMap 合并声明放在生产侧（本包），客户端只做 type-only 导入。
 */
import type { Branded } from '@deepseek-ai/dsh-brand'

export type ReviewId = Branded<'ReviewId'>
export type CaseId = Branded<'CaseId'>

export interface ReviewStartData {
  readonly reviewId: ReviewId
  readonly workspace: string
  readonly title: string
}

export interface ReviewProgressData {
  readonly reviewId: ReviewId
  readonly taskKey: string
  readonly taskTitle: string
  readonly status: 'running' | 'complete' | 'error' | 'skipped'
}

export interface ReviewEndData {
  readonly reviewId: ReviewId
  readonly status: 'complete' | 'error'
  readonly summary?: string
}

export interface CaseUpdatedData {
  readonly caseId: CaseId
  readonly status: string
  readonly updatedAt: string
}

declare module '@deepseek-ai/dsh-jobs' {
  interface JobKindMap {
    'code-defog-review': 'code-defog-review'
  }
}

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /** 一次全项目审查启动（唯一 start）。@mode emit */
    'code-defog/review/start': ReviewStartData
    /** 审查任务图进度增量（可重放）。@mode emit */
    'code-defog/review/progress': ReviewProgressData
    /** 审查结束。@mode emit */
    'code-defog/review/end': ReviewEndData
    /** Case 状态变化（供 Case 面板徽章）。@mode emit */
    'code-defog/case/updated': CaseUpdatedData
  }
}
