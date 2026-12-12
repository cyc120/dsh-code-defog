import { createElement } from 'react'
import type { ChatNodeViewProps } from '@deepseek-ai/dsh-client-ui-chat/client'
import styles from './ReviewNode.module.css'

/**
 * 审查进度节点：展示一次全项目审查的任务图状态。
 * 纯展示组件——数据经 ChatNodeDataMap 注入，不订阅、不写会话。
 */
export interface ReviewChatData {
  readonly reviewId?: string
  readonly workspace: string
  readonly status: 'running' | 'complete' | 'error'
  readonly tasks: { task_key: string; title: string; status: string }[]
  readonly summary?: string
}

export function ReviewNode(props: Pick<ChatNodeViewProps<'code-defog-review'>, 'node'>) {
  const data = props.node.data
  const badgeClass = data.status === 'complete' ? styles.badgeOk
    : data.status === 'error' ? styles.badgeError : styles.badgeRunning
  return createElement(
    'div',
    { className: styles.node },
    createElement('div', { className: styles.header },
      createElement('span', { className: `${styles.badge} ${badgeClass}` }, data.status),
      createElement('span', { className: styles.workspace }, data.workspace),
    ),
    createElement('ul', { className: styles.tasks },
      data.tasks.map((task) =>
        createElement('li', { key: task.task_key, className: styles.task },
          createElement('span', { className: styles.taskTitle }, task.title),
          createElement('span', {
            className: `${styles.taskStatus} ${task.status === 'complete' ? styles.taskOk : task.status === 'error' ? styles.taskError : ''}`,
          }, task.status),
        ),
      ),
    ),
    data.summary ? createElement('p', { className: styles.summary }, data.summary) : null,
  )
}
