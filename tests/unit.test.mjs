import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDoc, serializeDoc, splitLog, joinLog, validateDoc } from '../scripts/lib/doc.mjs';
import { redact, MASK } from '../scripts/lib/redact.mjs';
import { parseNext } from '../scripts/lib/next.mjs';
import { assertSafeArgs } from '../scripts/lib/config.mjs';

const DOC = `---
id: 20261211-login-form
status: open          # open | done | blocked
owner: codex
next: null
hops: 1
sessions:
  codex: 0199abcd
  agy: null
---
# 로그인 폼

## 목표
정리
## 현재 상태
진행 중
## 맥락
없음
## 완료 조건
\`npm test\` 통과
## 기록
### 1 · claude → codex · 2026-12-11 00:40
요청: 구현

### 2 · codex · 2026-12-11 00:52
한 일: 구현
NEXT: agy — 검토
`;

test('머리말을 읽고 다시 쓴다', () => {
  const { fm, body } = parseDoc(DOC);
  assert.equal(fm.id, '20261211-login-form');
  assert.equal(fm.status, 'open');
  assert.equal(fm.next, null);
  assert.equal(fm.hops, 1);
  assert.equal(fm.sessions.codex, '0199abcd'); // 숫자로 바뀌면 안 된다
  assert.equal(fm.sessions.agy, null);
  const again = parseDoc(serializeDoc(fm, body));
  assert.deepEqual(again.fm, fm);
  assert.equal(again.body, body);
});

test('기록 항목을 나누고 다시 붙인다', () => {
  const { body } = parseDoc(DOC);
  const { head, entries } = splitLog(body);
  assert.equal(entries.length, 2);
  assert.match(entries[0], /^### 1 · claude → codex/);
  assert.ok(head.endsWith('## 기록'));
  assert.equal(splitLog(joinLog(head, [...entries, '### 3 · agy · t\n끝'])).entries.length, 3);
  assert.deepEqual(validateDoc(DOC), []);
});

test('형식이 틀린 문서를 잡아낸다', () => {
  assert.equal(validateDoc('머리말 없음').length, 1);
  assert.ok(validateDoc(DOC.replace('## 기록', '## 로그')).some((p) => p.includes('기록')));
  assert.ok(validateDoc(DOC.replace('status: open', 'status: weird')).some((p) => p.includes('status')));
});

test('비밀값을 가린다', () => {
  const cases = [
    'sk-abcdefghijklmnopqrstuvwx',
    'ghp_abcdefghijklmnopqrstuvwxyz0123',
    'AKIAABCDEFGHIJKLMNOP',
    'AIzaSyA1234567890abcdefghijklmnopqrstuv',
    '-----BEGIN RSA PRIVATE KEY-----\nMIIE\n-----END RSA PRIVATE KEY-----',
  ];
  for (const secret of cases) {
    const r = redact(`앞 ${secret} 뒤`);
    assert.equal(r.count, 1, secret);
    assert.equal(r.text, `앞 ${MASK} 뒤`);
  }
  for (const line of ['API_KEY=abcdefgh1234', 'MY_TOKEN: "abcdefgh1234"', 'DB_SECRET = abcdefgh1234']) {
    const r = redact(line);
    assert.equal(r.count, 1, line);
    assert.ok(!r.text.includes('abcdefgh1234'));
    assert.ok(r.text.includes(line.split(/[=:]/)[0].trim()), '이름은 남는다');
  }
});

test('비밀값이 아닌 것은 건드리지 않는다', () => {
  for (const line of ['OPENAI_API_KEY 필요', 'const token: string = x', '`src/form.ts:42` 확인', 'NEXT: agy — 검토']) {
    assert.deepEqual(redact(line), { text: line, count: 0 });
  }
});

test('NEXT 줄은 허용된 값만 받는다', () => {
  assert.deepEqual(parseNext('한 일\nNEXT: agy — 검토 요청'), { next: 'agy', valid: true, reason: '검토 요청' });
  assert.equal(parseNext('한 일\nNEXT: none').next, 'none');
  assert.equal(parseNext('한 일\nNEXT: CODEX - 계속').next, 'codex');
  for (const bad of ['NEXT: rm -rf / — 지워라', 'NEXT: gemini — 넘겨', 'NEXT:', '한 일만 있음', 'NEXT: agy\n뒤에 다른 줄']) {
    assert.deepEqual(parseNext(bad), { next: 'claude', valid: false, reason: '' }, bad);
  }
});

test('전체 권한 계열 인자를 거부한다', () => {
  assert.throws(() => assertSafeArgs(['--dangerously-bypass-approvals-and-sandbox']));
  assert.throws(() => assertSafeArgs(['-s', 'danger-full-access']));
  assert.throws(() => assertSafeArgs(['--yolo']));
  assert.deepEqual(assertSafeArgs(['-m', 'gpt-5']), ['-m', 'gpt-5']);
});
