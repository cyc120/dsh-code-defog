import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { reviewNodeDefinition as review } from '../src/client/review-definition.ts'

function match(type, data) {
  const event = { type: 'code-defog/review/' + type, seq: 1, data: { reviewId: 'review-1', ...data } }
  return { event, location: { kind: 'session' }, ...review.match(event) }
}

const start = match('start', { title: '审查示例', workspace: 'demo' })
const state = review.start({}, start)

test('review nodes use the unique context key and need a start event', () => {
  assert.equal(review.match({ type: 'unrelated' }), null)
  assert.equal(start.id, 'review-1')
  assert.equal(start.role, 'start')
  assert.equal(review.buildViewNode({ state }), null)
  for (const key of ['first', 'second']) {
    const node = review.buildViewNode({ key, id: start.id, state, start })
    assert.equal(node.key, key)
    assert.equal(node.anchorSeq, start.event.seq)
    assert.equal(node.data.workspace, 'demo')
  }
})

test('replay replaces matching tasks, closes pending work and ignores late progress', () => {
  const progress = match('progress', { taskKey: 'test', taskTitle: '测试', status: 'complete' })
  const first = review.update({ state }, progress)
  const second = review.update({ state: first }, progress)
  assert.equal(second.tasks.length, 2)
  assert.equal(state.tasks.length, 1)
  const end = match('end', { status: 'error', summary: '异常' })
  const final = review.update({ state: second }, end)
  assert.equal(final.status, 'error')
  assert.equal(final.summary, '异常')
  assert.deepEqual(final.tasks.map(task => task.status), ['error', 'complete'])
  assert.equal(review.update({ state: final }, progress), final)
})
