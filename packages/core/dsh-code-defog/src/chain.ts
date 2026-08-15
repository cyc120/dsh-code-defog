/**
 * 哈希链校验（纯函数，无 DSH 依赖）。

 * 必须与 code-defog daemon/store.py `record_tool_run` / `verify_tool_chain` 的
 * canonical 构造逐字节一致：Python `json.dumps(sort_keys=True, ensure_ascii=False)`
 * 使用 `", "` / `": "` 分隔符；本模块手工构造相同输出，并用真实 daemon 金样本
 * （tests/chain.test.ts）锁定跨语言一致性。
 */

import { createHash } from 'node:crypto'

/** 与 Python tool_runs 行对齐的字段（缺失即空串，exit_code 可空归一为 -1）。 */
export interface ToolRunRow {
  run_id: string
  case_id: string
  chain_sequence: number
  agent_id: string
  approval_id: string
  tool_name: string
  command_template: string
  actual_argv: string
  working_directory: string
  policy_version: string
  input_sha256: string
  output_sha256: string
  exit_code: number | null
  started_at: string
  finished_at: string
  result_ref: string
}

const CANONICAL_KEYS: readonly (keyof ToolRunRow)[] = [
  'run_id', 'case_id', 'chain_sequence', 'agent_id', 'approval_id', 'tool_name',
  'command_template', 'actual_argv', 'working_directory', 'policy_version',
  'input_sha256', 'output_sha256', 'exit_code', 'started_at', 'finished_at',
  'result_ref',
]

export function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

/**
 * 构造与 Python 完全一致的 canonical JSON 字符串。
 * 键序 = CANONICAL_KEYS（按 Python sort_keys 的码点序），分隔符 \", \" / \": \"。
 */
export function canonicalJson(row: ToolRunRow): string {
  const pairs: string[] = []
  // Python sort_keys=True 按码点排序键——必须同序。
  const sortedKeys = [...CANONICAL_KEYS].sort() as (keyof ToolRunRow)[]
  for (const key of sortedKeys) {
    const value = row[key]
    if (key === 'exit_code') {
      const normalized = value === null || value === undefined ? -1 : value
      pairs.push(`\"exit_code\": ${normalized}`)
    } else if (key === 'chain_sequence') {
      pairs.push(`\"chain_sequence\": ${row.chain_sequence}`)
    } else {
      pairs.push(`\"${key}\": ${JSON.stringify(value ?? '')}`)
    }
  }
  return `{${pairs.join(', ')}}`
}

export interface ChainVerdict {
  ok: boolean
  checked: number
  firstBadSequence?: number
  detail: string
  terminalHash?: string
}

/**
 * 从 evidence（GET /api/cases/{id}/evidence）重算整条链。
 * 首条记录锚定 case_id；后续锚定前一条 chain_hash；末端可对比 cases.chain_anchor。
 */
export function verifyToolChain(
  caseId: string,
  runs: readonly ToolRunRow[],
  chainAnchor?: string,
): ChainVerdict {
  if (!runs.length) return { ok: true, checked: 0, detail: 'no tool runs' }
  let prev = caseId
  let terminal = ''
  for (const row of runs) {
    const expected = sha256(`${prev}|${canonicalJson(row)}`)
    if (expected !== (row as { chain_hash?: string }).chain_hash) {
      return {
        ok: false,
        checked: row.chain_sequence,
        firstBadSequence: row.chain_sequence,
        detail: `chain hash mismatch at sequence ${row.chain_sequence}`,
      }
    }
    prev = (row as { chain_hash?: string }).chain_hash ?? ''
    terminal = prev
  }
  const anchorOk = !chainAnchor || chainAnchor === terminal
  return {
    ok: anchorOk,
    checked: runs.length,
    terminalHash: terminal,
    detail: anchorOk ? 'chain verified' : 'terminal chain hash does not match the case anchor',
  }
}
