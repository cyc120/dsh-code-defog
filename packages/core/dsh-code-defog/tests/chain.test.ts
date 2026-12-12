import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { canonicalJson, sha256, verifyCaseEvidence, verifyToolChain } from '../src/chain.ts'
import type { ToolRunRow } from '../src/chain.ts'

// 金样本：由真实 code-defog daemon（store.record_tool_run）生成，
// 经 Python json.dumps(sort_keys=True, ensure_ascii=False) 构造。
// 生成脚本见 code-defog 仓库 docs/dsh-path-c-integration.md §5.3 与
// 本仓库 scripts/generate-golden-sample.md。

const GOLDEN = {
  caseId: 'case-0d0e8f4dc684',
  row: {
    run_id: 'tool-69aa903bd568',
    case_id: 'case-0d0e8f4dc684',
    chain_sequence: 1,
    agent_id: 'repair',
    approval_id: 'apv-golden',
    tool_name: 'quality_gate',
    command_template: 'python quality_gate.py {sandbox}',
    actual_argv: 'python quality_gate.py /sandbox/x',
    working_directory: '/sandbox/x',
    policy_version: 'demo-quality-gate-v1',
    input_sha256: 'a'.repeat(64),
    output_sha256: 'b'.repeat(64),
    exit_code: 1,
    started_at: '2026-08-14T10:00:00Z',
    finished_at: '2026-08-15T05:16:28Z',
    result_ref: 'art-golden',
  } as ToolRunRow,
  canonical:
    '{"actual_argv": "python quality_gate.py /sandbox/x", "agent_id": "repair", ' +
    '"approval_id": "apv-golden", "case_id": "case-0d0e8f4dc684", ' +
    '"chain_sequence": 1, "command_template": "python quality_gate.py {sandbox}", ' +
    '"exit_code": 1, "finished_at": "2026-08-15T05:16:28Z", ' +
    '"input_sha256": "' + 'a'.repeat(64) + '", ' +
    '"output_sha256": "' + 'b'.repeat(64) + '", ' +
    '"policy_version": "demo-quality-gate-v1", "result_ref": "art-golden", ' +
    '"run_id": "tool-69aa903bd568", "started_at": "2026-08-14T10:00:00Z", ' +
    '"tool_name": "quality_gate", "working_directory": "/sandbox/x"}',
  chainHash: 'd985b23a070bbcbe0aad79a04ebcb68187ab17ca6e630f95f4137337dffce425',
}

test('canonical JSON matches Python json.dumps byte-for-byte', () => {
  assert.equal(canonicalJson(GOLDEN.row), GOLDEN.canonical)
})

test('chain hash matches the daemon-computed hash', () => {
  assert.equal(sha256(`${GOLDEN.caseId}|${GOLDEN.canonical}`), GOLDEN.chainHash)
})

test('verifyToolChain accepts the golden chain', () => {
  const verdict = verifyToolChain(GOLDEN.caseId, [{
    ...GOLDEN.row, chain_hash: GOLDEN.chainHash,
  }], GOLDEN.chainHash)
  assert.equal(verdict.ok, true)
  assert.equal(verdict.checked, 1)
})

test('verifyToolChain detects tampered argv', () => {
  const tampered = { ...GOLDEN.row, actual_argv: 'tampered' }
  const verdict = verifyToolChain(GOLDEN.caseId, [{
    ...tampered, chain_hash: GOLDEN.chainHash,
  }], GOLDEN.chainHash)
  assert.equal(verdict.ok, false)
  assert.equal(verdict.firstBadSequence, 1)
})

test('exit_code null normalizes to -1 like Python', () => {
  const withNull = { ...GOLDEN.row, exit_code: null }
  const withMinusOne = { ...GOLDEN.row, exit_code: -1 }
  assert.equal(canonicalJson(withNull), canonicalJson(withMinusOne))
})

const first = { ...GOLDEN.row, chain_hash: GOLDEN.chainHash }
const caseRow = { case_id: GOLDEN.caseId, chain_anchor: GOLDEN.chainHash }

test('evidence must contain the correct case and an explicit run list', () => {
  for (const bad of [undefined, null, {}, { case: caseRow }, { tool_runs: [] },
    { case: { case_id: 'other' }, tool_runs: [] },
    { case: caseRow, tool_runs: {} }, { case: caseRow, tool_runs: [null] },
    { case: { ...caseRow, chain_anchor: false }, tool_runs: [first] }]) {
    assert.equal(verifyCaseEvidence(GOLDEN.caseId, bad).ok, false)
  }
  assert.equal(verifyCaseEvidence(GOLDEN.caseId, { case: caseRow, tool_runs: [first] }).ok, true)
})

test('an empty chain is valid only without an anchor', () => {
  const evidence = { case: caseRow, tool_runs: [] }
  assert.equal(verifyCaseEvidence(GOLDEN.caseId, evidence).ok, false)
  const empty = { ...caseRow, chain_anchor: null }
  assert.equal(verifyCaseEvidence(GOLDEN.caseId, { ...evidence, case: empty }).ok, true)
})

test('sequence and case membership are checked independently of matching hashes', () => {
  for (const override of [{ chain_sequence: 4 }, { chain_sequence: 1 }, { case_id: 'other' }]) {
    const row = { ...GOLDEN.row, chain_sequence: 2, run_id: 'second', ...override }
    const hash = sha256(GOLDEN.chainHash + '|' + canonicalJson(row))
    const verdict = verifyToolChain(GOLDEN.caseId, [first, { ...row, chain_hash: hash }], hash)
    assert.equal(verdict.ok, false)
    assert.equal(verdict.firstBadSequence, 2)
    assert.equal(verdict.checked, 2)
  }
})

test('multiple rows support nullable daemon columns and detect truncation', () => {
  const row = { ...GOLDEN.row, run_id: 'second', chain_sequence: 2, result_ref: null, approval_id: null }
  const hash = sha256(GOLDEN.chainHash + '|' + canonicalJson(row))
  const valid = verifyToolChain(GOLDEN.caseId, [first, { ...row, chain_hash: hash }], hash)
  assert.equal(valid.ok, true)
  assert.equal(valid.terminalHash, hash)
  assert.equal(verifyToolChain(GOLDEN.caseId, [first], hash).ok, false)
})
