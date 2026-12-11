// 가짜 codex, agy를 PATH 앞에 두고 CLI 전체를 돌려 본다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseDoc, splitLog } from '../scripts/lib/doc.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(HERE, '../scripts/baton.mjs');
const FAKE_BIN = path.join(HERE, 'fixtures/bin');

function setup(t) {
  const repo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'baton-test-')));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  spawnSync('git', ['init', '-q', repo]);
  const argsLog = path.join(repo, '..', `${path.basename(repo)}-args.log`);
  t.after(() => fs.rmSync(argsLog, { force: true }));
  const baton = (args, { env = {}, input = '' } = {}) =>
    spawnSync(process.execPath, [CLI, ...args], {
      cwd: repo,
      input,
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${FAKE_BIN}:${process.env.PATH}`,
        BATON_CONFIG_HOME: path.join(repo, 'no-such-config'),
        FAKE_ARGS_LOG: argsLog,
        ...env,
      },
    });
  const created = baton(['new', 'login-form', '--title', '로그인 폼']);
  assert.equal(created.status, 0, created.stderr);
  const doc = created.stdout.trim();
  assert.equal(baton(['log', '--to', 'codex'], { input: '요청: 검증 로직 정리' }).status, 0);
  const read = () => {
    const { fm, body } = parseDoc(fs.readFileSync(doc, 'utf8'));
    return { fm, body, entries: splitLog(body).entries };
  };
  const args = () => (fs.existsSync(argsLog) ? fs.readFileSync(argsLog, 'utf8').trim().split('\n') : []);
  return { repo, doc, baton, read, args };
}

test('new: 문서, 결정 기록, 잠금 제외 파일을 만든다', (t) => {
  const { repo, doc, read } = setup(t);
  assert.match(path.basename(doc), /^\d{8}-login-form\.md$/);
  assert.ok(fs.existsSync(path.join(repo, '.handoff/decisions.md')));
  assert.equal(fs.readFileSync(path.join(repo, '.handoff/.gitignore'), 'utf8'), '.lock\n');
  const { fm, entries } = read();
  assert.equal(fm.status, 'open');
  assert.match(entries[0], /^### 1 · claude → codex · \d{4}-\d\d-\d\d \d\d:\d\d\n요청: 검증 로직 정리$/);
});

test('run: 기록을 받아 머리말을 갱신하고 한 줄만 출력한다', (t) => {
  const { baton, read, args, repo } = setup(t);
  const promptLog = path.join(repo, '..', `${path.basename(repo)}-prompt.log`);
  t.after(() => fs.rmSync(promptLog, { force: true }));
  const r = baton(['run', 'codex', '--user'], { env: { FAKE_PROMPT_LOG: promptLog } });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim().split('\n').length, 1);
  assert.match(r.stdout, /^codex 완료 · 기록 #2 · 변경 1개 · 가림 0건 · next=agy · hops=0\/3\n$/);
  const { fm, entries } = read();
  assert.equal(entries.length, 2);
  assert.equal(fm.next, 'agy');
  assert.equal(fm.owner, 'claude');
  assert.equal(fm.hops, 0);
  assert.equal(fm.sessions.codex, 'fake-thread-1');
  assert.ok(!fs.existsSync(path.join(repo, '.handoff/.lock')), '잠금이 풀려야 한다');

  const line = args()[0];
  assert.match(line, /^exec -c sandbox_mode="workspace-write" /);
  assert.match(line, /exclude_slash_tmp=true/);
  assert.doesNotMatch(line, /danger|bypass|full-access/);

  const prompt = fs.readFileSync(promptLog, 'utf8');
  assert.match(prompt, /\.handoff\/\d{8}-login-form\.md/);
  assert.ok(!prompt.includes('검증 로직 정리'), '기록 본문은 프롬프트에 들어가지 않는다');
});

test('run: 같은 작업자에게 다시 넘기면 세션을 잇고, --fresh면 새로 시작한다', (t) => {
  const { baton, args } = setup(t);
  baton(['run', 'codex', '--user'], { env: { FAKE_MODE: 'noformat' } });
  baton(['run', 'codex', '--user'], { env: { FAKE_MODE: 'noformat' } });
  baton(['run', 'codex', '--user', '--fresh'], { env: { FAKE_MODE: 'noformat' } });
  const lines = args();
  assert.match(lines[0], /^exec -c /);
  assert.match(lines[1], /^exec resume fake-thread-1 -c sandbox_mode="workspace-write" /);
  assert.match(lines[2], /^exec -c /);
});

test('run: 비밀값을 가리고, 허용되지 않은 NEXT는 claude로 둔다', (t) => {
  const { baton, read, doc } = setup(t);
  const r = baton(['run', 'codex', '--user'], { env: { FAKE_MODE: 'secret' } });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /가림 2건 · next=claude/);
  assert.match(r.stdout, /NEXT 줄 무효/);
  const text = fs.readFileSync(doc, 'utf8');
  assert.ok(!text.includes('sk-abcdefghijklmnop'));
  assert.ok(!text.includes('supersecretvalue123'));
  assert.ok(text.includes('OPENAI_API_KEY=[가림]'));
  assert.equal(read().fm.next, 'claude');
});

test('run: 기록 형식을 어기면 최종 메시지를 기록으로 저장한다', (t) => {
  const { baton, read } = setup(t);
  const r = baton(['run', 'codex', '--user'], { env: { FAKE_MODE: 'noformat' } });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /next=claude .*형식 보정/);
  const { fm, entries } = read();
  assert.match(entries[1], /^### 2 · codex · .*\n형식 없이 끝낸 최종 메시지$/);
  assert.equal(fm.next, 'claude');
});

test('run: 출력이 전혀 없으면 "출력 없음"으로 기록한다', (t) => {
  const { baton, read } = setup(t);
  baton(['run', 'codex', '--user'], { env: { FAKE_MODE: 'empty' } });
  assert.match(read().entries[1], /\n출력 없음$/);
});

test('run: 제목 없이 이어 쓴 내용은 새 항목으로 옮긴다', (t) => {
  const { baton, read } = setup(t);
  const r = baton(['run', 'codex', '--user'], { env: { FAKE_MODE: 'inline' } });
  assert.match(r.stdout, /next=codex/);
  const { entries } = read();
  assert.equal(entries.length, 2);
  assert.match(entries[0], /요청: 검증 로직 정리$/);
  assert.match(entries[1], /^### 2 · codex · .*\n이어 쓴 내용\nNEXT: codex — 계속$/);
});

test('run: 제목을 여러 번 쓰거나 번호를 틀려도 항목 하나로 합친다', (t) => {
  const { baton, read } = setup(t);
  const r = baton(['run', 'codex', '--user'], { env: { FAKE_MODE: 'split' } });
  assert.match(r.stdout, /^codex 완료 · 기록 #2 · .*next=agy/);
  const { entries } = read();
  assert.equal(entries.length, 2);
  assert.equal(entries[1], '### 2 · codex · 2026-12-11 00:52\n한 일: 구현\n근거: `a.ts:1`\n남은 일: 없음\nNEXT: agy — 검토');
});

test('run: 작업자가 머리말이나 다른 섹션을 고치면 되돌린다', (t) => {
  const { baton, read } = setup(t);
  const r = baton(['run', 'codex', '--user'], { env: { FAKE_MODE: 'tamper' } });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /문서 복구/);
  const { fm, body, entries } = read();
  assert.equal(fm.hops, 0);
  assert.ok(!body.includes('작업자가 고친 줄'));
  assert.equal(entries.length, 2);
  assert.equal(fm.next, 'none');
});

test('run: 연속 한도를 넘으면 실행하지 않는다', (t) => {
  const { baton, read, args } = setup(t);
  for (let i = 1; i <= 3; i++) {
    const r = baton(['run', 'codex'], { env: { FAKE_MODE: 'noformat' } });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(read().fm.hops, i);
  }
  const before = read().entries.length;
  const r = baton(['run', 'codex'], { env: { FAKE_MODE: 'noformat' } });
  assert.equal(r.status, 3);
  assert.match(r.stdout, /연속 한도 초과\(3회\)/);
  assert.equal(args().length, 3, '작업자를 부르지 않는다');
  assert.equal(read().entries.length, before);
  // 사용자가 직접 넘기면 0으로 돌아간다
  assert.equal(baton(['run', 'codex', '--user'], { env: { FAKE_MODE: 'noformat' } }).status, 0);
  assert.equal(read().fm.hops, 0);
});

test('run: 다른 핸드오프가 실행 중이면 멈춘다', (t) => {
  const { baton, repo, args } = setup(t);
  fs.writeFileSync(path.join(repo, '.handoff/.lock'), JSON.stringify({ pid: process.pid, worker: 'agy' }));
  const r = baton(['run', 'codex', '--user']);
  assert.equal(r.status, 4);
  assert.equal(args().length, 0);
  // 죽은 프로세스의 잠금은 회수한다
  fs.writeFileSync(path.join(repo, '.handoff/.lock'), JSON.stringify({ pid: 2 ** 22 + 12345, worker: 'agy' }));
  assert.equal(baton(['run', 'codex', '--user']).status, 0);
});

test('run: 비정상 종료하면 blocked로 바꾸고 오류 끝부분을 남긴다', (t) => {
  const { baton, read } = setup(t);
  const r = baton(['run', 'codex', '--user'], { env: { FAKE_MODE: 'fail' } });
  assert.equal(r.status, 2);
  assert.match(r.stdout, /^codex 실패 · status=blocked/);
  const { fm, entries } = read();
  assert.equal(fm.status, 'blocked');
  assert.equal(fm.next, 'claude');
  assert.match(entries[1], /^### 2 · baton · /);
  assert.match(entries[1], /code=7/);
  assert.match(entries[1], /boom: something broke/);
  // blocked 문서는 이어 넘기기로는 열리지 않고, 사용자가 넘기면 다시 열린다
  assert.equal(baton(['run', 'codex']).status, 1);
  assert.equal(baton(['run', 'codex', '--user'], { env: { FAKE_MODE: 'noformat' } }).status, 0);
  assert.equal(read().fm.status, 'open');
});

test('run: 시간 제한을 넘기면 작업자를 끝내고 blocked로 둔다', (t) => {
  const { baton, read } = setup(t);
  const started = Date.now();
  const r = baton(['run', 'codex', '--user'], { env: { FAKE_MODE: 'sleep', BATON_TIMEOUT_MS: '300' } });
  assert.ok(Date.now() - started < 10000, '30초 sleep을 기다리지 않는다');
  assert.equal(r.status, 2);
  assert.match(r.stdout, /^codex 시간 초과 · status=blocked/);
  assert.equal(read().fm.status, 'blocked');
});

test('run: agy는 대화 ID를 저장하고 다음 실행에서 잇는다', (t) => {
  const { baton, read, args } = setup(t);
  const r = baton(['run', 'agy', '--user']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^agy 완료 · 기록 #2 · .*next=none/);
  assert.equal(read().fm.sessions.agy, 'conv-9');
  const r2 = baton(['run', 'agy', '--user'], { env: { FAKE_MODE: 'noformat' } });
  assert.match(r2.stdout, /형식 보정/);
  assert.match(read().entries[2], /agy가 표준 출력으로만 답함$/);
  // 프롬프트가 인자로 들어가 로그가 여러 줄이므로 전체에서 찾는다
  assert.equal(args().join('\n').match(/--conversation conv-9$/gm)?.length, 1);
  const all = args().join('\n');
  assert.doesNotMatch(all, /--dangerously|--yolo/);
  assert.match(all, /--output-format json --mode accept-edits --sandbox --print-timeout 900s/);
  assert.doesNotMatch(all, /--settings/, '셸 명령은 기본으로 허용하지 않는다');
  assert.match(all, /셸 명령은 쓸 수 없다/);
});

test('run: agy가 거부된 동작으로 응답 없이 끝나면 그 사실을 기록한다', (t) => {
  const { baton, read } = setup(t);
  const r = baton(['run', 'agy', '--user'], { env: { FAKE_MODE: 'denied' } });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /next=claude .*형식 보정.*거부된 동작: command/);
  assert.match(read().entries[1], /허용되지 않은 동작\(command\)을 시도해 응답 없이 끝났다\.$/);
});

test('run: allowCommands를 켜면 agy에 명령 허용 설정을 넘긴다', (t) => {
  const { baton, args, repo } = setup(t);
  const home = path.join(repo, '..', `${path.basename(repo)}-cfg`);
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.mkdirSync(home);
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ workers: { agy: { allowCommands: true } } }));
  assert.equal(baton(['run', 'agy', '--user'], { env: { BATON_CONFIG_HOME: home } }).status, 0);
  assert.match(args().join('\n'), /--sandbox --settings \{"permissions":\{"allow":\["command\(\*\)"\]\}\}/);
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ workers: { agy: { extraArgs: ['--dangerously-skip-permissions'] } } }));
  const bad = baton(['run', 'agy', '--user'], { env: { BATON_CONFIG_HOME: home } });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /전체 권한 계열 인자/);
});

test('run: CLI가 없으면 문서를 건드리지 않고 setup을 안내한다', (t) => {
  const { baton, doc } = setup(t);
  const before = fs.readFileSync(doc, 'utf8');
  const r = baton(['run', 'codex', '--user'], { env: { PATH: '/usr/bin:/bin' } });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /baton:setup/);
  assert.equal(fs.readFileSync(doc, 'utf8'), before);
});

test('status, close, 문서 선택', (t) => {
  const { baton, read } = setup(t);
  assert.match(baton(['status']).stdout, /login-form · open · owner=claude · next=null · hops=0\n  1 · claude → codex/);
  assert.equal(baton(['validate']).status, 0);
  assert.equal(baton(['new', 'second']).status, 0);
  const ambiguous = baton(['run', 'codex', '--user']);
  assert.equal(ambiguous.status, 5);
  assert.match(ambiguous.stderr, /열린 문서가 2개/);
  const id = read().fm.id;
  assert.equal(baton(['close', id]).status, 0);
  assert.equal(read().fm.status, 'done');
  assert.equal(baton(['run', 'codex', id, '--user']).status, 1);
  assert.doesNotMatch(baton(['status']).stdout, /login-form/);
  assert.match(baton(['status', '--all']).stdout, /login-form · done/);
});
