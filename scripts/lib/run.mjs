// 핸드오프 한 번의 실행 (설계 5.5).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { parseDoc, serializeDoc, splitLog, joinLog, entryHeader, validateDoc } from './doc.mjs';
import { redact } from './redact.mjs';
import { parseNext } from './next.mjs';
import { acquireLock } from './lock.mjs';
import { PLUGIN_ROOT } from './config.mjs';
import { codex } from './workers/codex.mjs';
import { agy } from './workers/agy.mjs';

export const ADAPTERS = { codex, agy };

export const EXIT = { OK: 0, ERROR: 1, BLOCKED: 2, HOP_LIMIT: 3, LOCKED: 4, AMBIGUOUS: 5 };

const CAPTURE_LIMIT = 2 * 1024 * 1024;

export function gitRoot(dir) {
  const r = spawnSync('git', ['-C', dir, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git 저장소가 아닙니다: ${dir}`);
  return r.stdout.trim();
}

function changedPaths(root) {
  const r = spawnSync('git', ['-C', root, 'status', '--porcelain', '-uall'], { encoding: 'utf8' });
  return new Set((r.stdout || '').split('\n').filter((l) => l && !l.slice(3).startsWith('.handoff/')));
}

function buildPrompt({ worker, docRel, entryNumber, notes }) {
  // 프롬프트는 템플릿과 문서 경로로만 만든다. 기록 본문은 넣지 않는다.
  const tpl = fs.readFileSync(path.join(PLUGIN_ROOT, 'templates/worker-prompt.md'), 'utf8');
  return tpl
    .replaceAll('{{WORKER}}', worker)
    .replaceAll('{{DOC}}', docRel)
    .replaceAll('{{NOTES}}', notes)
    .replaceAll('{{N}}', String(entryNumber));
}

function execWorker({ cmd, args, stdin, cwd, env, timeoutMs }) {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let child;
    try {
      child = spawn(cmd, args, { cwd, env, detached: true, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (error) {
      resolve({ error });
      return;
    }
    const killGroup = (sig) => {
      try {
        process.kill(-child.pid, sig);
      } catch {}
    };
    const timer = setTimeout(() => {
      timedOut = true;
      killGroup('SIGTERM');
      setTimeout(() => killGroup('SIGKILL'), 2000).unref();
    }, timeoutMs);
    child.stdout.on('data', (d) => {
      if (stdout.length < CAPTURE_LIMIT) stdout += d;
    });
    child.stderr.on('data', (d) => {
      stderr = (stderr + d).slice(-8192);
    });
    child.stdin.on('error', () => {});
    child.stdin.end(stdin ?? '');
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ error });
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal, stdout, stderr, timedOut });
    });
  });
}

// 한 번의 실행은 기록 항목 하나다. 작업자가 제목을 여러 번 쓰거나 번호를 틀려도 하나로 합친다.
// (실제 codex가 줄마다 `### 4 · codex · ` 를 붙여 쓴 적이 있다.)
function mergeAdded(added, n, worker) {
  if (!added.length) return added;
  const [first, ...rest] = added;
  const lines = [first.replace(/^### \d+/, `### ${n}`)];
  for (const e of rest) {
    const stripped = e.replace(/^### (?:\d+ · )?(?:[\w-]+ · )?/, '');
    const [head, ...body] = stripped.split('\n');
    if (!/^\d{4}-\d\d-\d\d( \d\d:\d\d)?$/.test(head.trim())) lines.push(head);
    lines.push(...body);
  }
  return [lines.join('\n')];
}

const tail = (text, n) => text.trimEnd().split('\n').slice(-n).join('\n');

// 결과: { code, summary }. summary 한 줄만 표준 출력으로 나간다.
export async function runWorker({ worker, docPath, user = false, fresh = false, config }) {
  const adapter = ADAPTERS[worker];
  if (!adapter) return { code: EXIT.ERROR, summary: `알 수 없는 작업자: ${worker} (codex | agy)` };

  const before = fs.readFileSync(docPath, 'utf8');
  const problems = validateDoc(before);
  if (problems.length) return { code: EXIT.ERROR, summary: `문서 검증 실패: ${problems.join('; ')}` };

  const { fm, body } = parseDoc(before);
  const { head, entries } = splitLog(body);
  if (fm.status === 'done') return { code: EXIT.ERROR, summary: `이미 닫힌 문서입니다: ${fm.id}` };
  if (fm.status === 'blocked' && !user) {
    return { code: EXIT.ERROR, summary: `blocked 상태입니다. 사용자가 직접 넘겨야 다시 열립니다: ${fm.id}` };
  }

  const hops = user ? 0 : fm.hops + 1;
  if (hops > config.maxHops) {
    return { code: EXIT.HOP_LIMIT, summary: `연속 한도 초과(${config.maxHops}회) · 실행하지 않음 · 사용자 확인 필요` };
  }

  const handoffDir = path.dirname(docPath);
  const root = gitRoot(handoffDir);
  const release = acquireLock(handoffDir, { worker, doc: path.basename(docPath), started: new Date().toISOString() });
  if (!release) return { code: EXIT.LOCKED, summary: '다른 핸드오프가 실행 중입니다 (.handoff/.lock)' };

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'baton-'));
  try {
    const n = entries.length + 1;
    const cfg = config.workers[worker] || {};
    const prompt = buildPrompt({ worker, docRel: path.relative(root, docPath), entryNumber: n, notes: adapter.notes(cfg) });
    const sessionId = fresh ? null : fm.sessions[worker];
    const job = adapter.build({ prompt, sessionId, tmpDir, cfg, timeoutMs: config.timeoutMs });
    const changedBefore = changedPaths(root);

    const res = await execWorker({
      ...job,
      cwd: root,
      env: { ...process.env, BATON_DOC: docPath },
      timeoutMs: config.timeoutMs,
    });

    if (res.error) {
      const missing = res.error.code === 'ENOENT';
      return {
        code: EXIT.ERROR,
        summary: missing
          ? `${job.cmd} 실행 파일을 찾지 못했습니다 · /baton:setup 으로 설치·로그인 상태를 확인하세요`
          : `${worker} 실행 실패: ${res.error.message}`,
      };
    }

    const failed = res.timedOut || res.code !== 0;
    const parsed = adapter.parse({ stdout: res.stdout, outFile: job.outFile });

    // 작업자가 쓴 새 기록만 받아들이고 나머지는 실행 전 내용으로 되돌린다.
    let added = [];
    let tampered = false;
    try {
      const after = fs.readFileSync(docPath, 'utf8');
      const a = parseDoc(after);
      const al = splitLog(a.body);
      added = al.entries.slice(entries.length);
      const kept = al.entries.slice(0, entries.length);
      const lastIdx = entries.length - 1;
      if (!added.length && lastIdx >= 0 && kept[lastIdx] !== entries[lastIdx] && kept[lastIdx]?.startsWith(entries[lastIdx])) {
        // 제목 없이 마지막 항목 뒤에 이어 쓴 경우: 덧붙인 부분을 새 항목으로 옮긴다.
        const extra = kept[lastIdx].slice(entries[lastIdx].length).trim();
        if (extra) added = [`${entryHeader(n, worker)}\n${extra}`];
        kept[lastIdx] = entries[lastIdx];
      }
      tampered = after.slice(0, after.length - a.body.length) !== before.slice(0, before.length - body.length)
        || al.head !== head
        || kept.some((e, i) => e !== entries[i]);
    } catch {
      tampered = true; // 문서가 깨졌거나 지워졌다
    }

    added = mergeAdded(added, n, worker);

    let formatFixed = false;
    if (!added.length && !failed) {
      formatFixed = true;
      const denied = parsed.denied?.length
        ? `허용되지 않은 동작(${parsed.denied.join(', ')})을 시도해 응답 없이 끝났다.`
        : '출력 없음';
      added = [`${entryHeader(n, worker)}\n${parsed.lastMessage || denied}`];
    }
    if (failed) {
      const why = res.timedOut
        ? `시간 초과 (${Math.round(config.timeoutMs / 1000)}초)`
        : `비정상 종료 (code=${res.code ?? 'null'}, signal=${res.signal ?? 'none'})`;
      const errTail = tail(res.stderr || parsed.lastMessage || '', 20) || '출력 없음';
      added.push(`${entryHeader(n + added.length, 'baton')}\n${worker} ${why}\n\n\`\`\`\n${errTail}\n\`\`\`\nNEXT: claude — 오류 확인 필요`);
    }

    let masked = 0;
    added = added.map((e) => {
      const r = redact(e);
      masked += r.count;
      return r.text;
    });

    const verdict = parseNext(added[added.length - 1]);
    const next = failed || formatFixed ? 'claude' : verdict.next;

    fm.status = failed ? 'blocked' : 'open';
    fm.owner = 'claude'; // 작업자가 끝나면 바통은 지휘자에게 돌아온다
    fm.next = next;
    fm.hops = hops;
    if (parsed.sessionId) fm.sessions[worker] = parsed.sessionId;
    fs.writeFileSync(docPath, serializeDoc(fm, joinLog(head, [...entries, ...added])));

    const changedAfter = changedPaths(root);
    const changed = [...changedAfter].filter((l) => !changedBefore.has(l)).length;
    const parts = [
      failed ? `${worker} ${res.timedOut ? '시간 초과' : '실패'} · status=blocked` : `${worker} 완료`,
      `기록 #${n}${added.length > 1 ? `–${n + added.length - 1}` : ''}`, // 실패하면 baton의 오류 항목이 하나 더 붙는다
      `변경 ${changed}개`,
      `가림 ${masked}건`,
      `next=${next}`,
      `hops=${hops}/${config.maxHops}`,
    ];
    if (formatFixed) parts.push('형식 보정(최종 메시지를 기록으로 저장)');
    else if (!failed && !verdict.valid) parts.push('NEXT 줄 무효 → claude');
    if (parsed.denied?.length) parts.push(`거부된 동작: ${parsed.denied.join(', ')}`);
    if (tampered) parts.push('문서 복구(기록 외 수정 되돌림)');
    return { code: failed ? EXIT.BLOCKED : EXIT.OK, summary: parts.join(' · ') };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    release();
  }
}
