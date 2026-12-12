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
  approval_id: string | null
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
  result_ref: string | null
}

const CANONICAL_KEYS: readonly (keyof ToolRunRow)[] = [
  'run_id', 'case_id', 'chain_sequence', 'agent_id', 'approval_id', 'tool_name',
  'command_template', 'actual_argv', 'working_directory', 'policy_version',
  'input_sha256', 'output_sha256', 'exit_code', 'started_at', 'finished_at',
  'result_ref',
]
const SORTED_KEYS = [...CANONICAL_KEYS].sort()

export function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

/**
 * 构造与 Python 完全一致的 canonical JSON 字符串。
 * 键序 = SORTED_KEYS（按 Python sort_keys 的码点序），分隔符 \", \" / \": \"。
 */
export function canonicalJson(row: ToolRunRow): string {
  const pairs: string[] = []
  for (const key of SORTED_KEYS) {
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

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isRun(value: unknown): value is ToolRunRow & { chain_hash: string } {
  if (!isObject(value) || typeof value.chain_hash !== 'string') return false
  return CANONICAL_KEYS.every(key => {
    const field = value[key]
    if (key === 'chain_sequence') return Number.isSafeInteger(field)
    if (key === 'exit_code') return field === null || Number.isSafeInteger(field)
    if (key === 'approval_id' || key === 'result_ref') return field === null || typeof field === 'string'
    return typeof field === 'string'
  })
}

/** 检查 daemon 的 evidence 信封，区分缺失记录与合法的空列表。 */
export function verifyCaseEvidence(caseId: string, evidence: unknown): ChainVerdict {
  if (!caseId || !isObject(evidence) || !isObject(evidence.case) ||
      evidence.case.case_id !== caseId || !Array.isArray(evidence.tool_runs)) {
    return { ok: false, checked: 0, detail: 'missing or mismatched case evidence' }
  }
  const anchor = evidence.case.chain_anchor
  if (anchor != null && (typeof anchor !== 'string' || !/^[0-9a-f]{64}$/.test(anchor))) {
    return { ok: false, checked: 0, detail: 'invalid case anchor' }
  }
  return verifyToolChain(caseId, evidence.tool_runs, anchor ?? undefined)
}

/** 旧版记录允许无锚点。有锚点时即使所有记录被删除也必须校验。 */
export function verifyToolChain(
  caseId: string,
  runs: readonly unknown[],
  chainAnchor?: string,
): ChainVerdict {
  if (!runs.length) {
    return chainAnchor
      ? { ok: false, checked: 0, detail: 'case has a chain anchor but no tool runs' }
      : { ok: true, checked: 0, detail: 'no tool runs' }
  }
  let prev = caseId
  for (const [index, row] of runs.entries()) {
    const sequence = index + 1
    if (!isRun(row) || row.case_id !== caseId || row.chain_sequence !== sequence) {
      return {
        ok: false, checked: sequence, firstBadSequence: sequence,
        detail: `invalid tool run at sequence ${sequence}`,
      }
    }
    const expected = sha256(`${prev}|${canonicalJson(row)}`)
    if (expected !== row.chain_hash) {
      return {
        ok: false, checked: sequence, firstBadSequence: sequence,
        detail: `chain hash mismatch at sequence ${sequence}`,
      }
    }
    prev = expected
  }
  const anchorOk = !chainAnchor || chainAnchor === prev
  return {
    ok: anchorOk,
    checked: runs.length,
    terminalHash: prev,
    detail: anchorOk ? 'chain verified' : 'terminal chain hash does not match the case anchor',
  }
}
