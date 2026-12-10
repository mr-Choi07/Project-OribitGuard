import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildMessages } from '../src/services/ai.ts';

test('이전 대화 + 질문: user 로 시작하고 번갈아 나온다', () => {
  const m = buildMessages(
    [
      { role: 'assistant', content: '안녕하세요' }, // 첫 메시지가 assistant 면 버린다
      { role: 'user', content: '가장 위험한 이벤트는?' },
      { role: 'assistant', content: 'STARLINK-4429 건이에요' },
    ],
    '그건 왜 위험해?',
  );
  assert.deepEqual(
    m.map((x) => x.role),
    ['user', 'assistant', 'user'],
  );
  assert.equal(m[2]!.content, '그건 왜 위험해?');
});

test('같은 역할이 연속되면 한 메시지로 합친다', () => {
  const m = buildMessages([{ role: 'user', content: 'A' }], 'B');
  assert.equal(m.length, 1);
  assert.equal(m[0]!.content, 'A\nB');
});

test('history 가 비어 있으면 질문만 보낸다', () => {
  assert.deepEqual(buildMessages([], '질문'), [{ role: 'user', content: '질문' }]);
});
