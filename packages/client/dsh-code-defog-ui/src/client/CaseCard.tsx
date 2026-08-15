import { createElement } from 'react'
import styles from './CaseCard.module.css'

/** Case 状态 → 语义色（仅使用 DSW 语义令牌，不发明新色）。 */
const STATUS_TONE: Record<string, 'muted' | 'running' | 'approval' | 'ok' | 'danger'> = {
  RECEIVED: 'muted', TRIAGED: 'running', DIAGNOSED: 'running',
  REPAIRING: 'running', VERIFYING: 'running',
  PLAN_APPROVAL: 'approval', RELEASE_APPROVAL: 'approval',
  PATCH_REJECTED: 'danger', ESCALATED: 'danger', ROLLED_BACK: 'danger',
  RELEASED: 'ok', CLOSED: 'ok',
}

export interface CaseCardData {
  readonly case_id: string
  readonly status: string
  readonly priority: string
  readonly risk_level: string
  readonly title?: string
  readonly base_commit?: string | null
  readonly patch_ref?: string | null
  readonly pending_action?: string | null
  readonly source_count?: number
}

/**
 * Case 卡片：工具调用/结果卡的共享视图（tool.call.toolview 注册）。
 * 纯展示；审批交互由 DSH 审批面板承载，不在卡片内实现。
 */
export function CaseCard(props: { data: CaseCardData }) {
  const { data } = props
  const tone = STATUS_TONE[data.status] ?? 'muted'
  return createElement(
    'div',
    { className: styles.card },
    createElement('div', { className: styles.row },
      createElement('span', { className: `${styles.badge} ${styles[tone]}` }, data.status),
      createElement('span', { className: styles.title }, data.title || data.case_id),
    ),
    createElement('div', { className: styles.meta },
      createElement('span', null, `优先级 ${data.priority} · 风险 ${data.risk_level}`),
      data.pending_action ? createElement('span', { className: styles.approval }, `待审批：${data.pending_action}`) : null,
    ),
    (data.base_commit || data.patch_ref) ? createElement('div', { className: styles.refs },
      data.base_commit ? createElement('span', { className: styles.mono }, `base ${data.base_commit.slice(0, 12)}`) : null,
      data.patch_ref ? createElement('span', { className: styles.mono }, `patch ${data.patch_ref.slice(0, 12)}`) : null,
    ) : null,
  )
}
