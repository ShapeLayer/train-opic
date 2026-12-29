import test from 'node:test'
import assert from 'node:assert/strict'
import { instructions, rubric } from '../src/analysis/assessment.ts'
import { bank } from '../src/questions/questions.ts'
import { practiceFor } from '../src/analysis/coaching.ts'

test('Practice cues cover the bank and alternative answers match unique prompts across all types', () => {
  for (const q of bank) assert.ok(practiceFor(q).cue)
  const examples = bank.filter(q => practiceFor(q).alternative)
  assert.equal(examples.length, 7)
  assert.equal(new Set(examples.map(q => q.topic + '/' + q.type)).size, examples.length)
  assert.deepEqual(new Set(examples.map(q => q.type)), new Set(bank.map(q => q.type)))
  for (const q of examples) assert.notEqual(practiceFor(q).alternative, q.sample)
})

test('Lecture advice stays optional in both assessment modes and outside the rubric', () => {
  assert.doesNotMatch(rubric, /오픽노잼/)
  for (const batch of [false, true]) {
    const prompt = instructions(batch)
    assert.match(prompt, /강사 개인의 의견/)
    assert.match(prompt, /사용 여부로 가감점하거나 등급을 제한하지 않는다/)
    assert.equal(prompt.includes('"rewrite"'), !batch)
  }
})
