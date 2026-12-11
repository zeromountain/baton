#!/usr/bin/env node
// baton: new, log, run, close, validate, status, doctor
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseDoc, serializeDoc, splitLog, joinLog, entryHeader, validateDoc, WORKERS } from './lib/doc.mjs';
import { redact } from './lib/redact.mjs';
import { readLock } from './lib/lock.mjs';
import { loadConfig, PLUGIN_ROOT } from './lib/config.mjs';
import { runWorker, gitRoot, ADAPTERS, EXIT } from './lib/run.mjs';

const USAGE = `사용법: baton <명령>
  new <이름> [--title <제목>]          핸드오프 문서를 만든다
  log [문서] [--to <codex|agy>]        표준 입력의 글을 claude 기록 항목으로 덧붙인다
  run <codex|agy> [문서] [--user] [--fresh]
                                       작업자에게 넘긴다 (--user: 사용자가 직접 요청, hops 초기화)
  close [문서]                         status: done 으로 닫는다
  validate [문서]                      문서 형식을 검사한다
  status [--all]                       핸드오프 목록
  doctor                               node, codex, agy 상태 확인`;

class Fail extends Error {
  constructor(message, code = EXIT.ERROR) {
    super(message);
    this.code = code;
  }
}

function parseArgs(argv) {
  const pos = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--title' || a === '--to') flags[a.slice(2)] = argv[++i];
    else if (a.startsWith('--')) flags[a.slice(2)] = true;
    else pos.push(a);
  }
  return { pos, flags };
}

const handoffDir = () => path.join(gitRoot(process.cwd()), '.handoff');

function listDocs(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.md') && f !== 'decisions.md')
    .map((f) => {
      const file = path.join(dir, f);
      try {
        const { fm, body } = parseDoc(fs.readFileSync(file, 'utf8'));
        const { entries } = splitLog(body);
        return { file, fm, last: entries.at(-1)?.split('\n')[0] ?? '(기록 없음)', mtime: fs.statSync(file).mtimeMs };
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => b.mtime - a.mtime);
}

// 문서를 지정하지 않으면 열린 문서가 하나일 때만 그것을 쓴다.
function resolveDoc(arg) {
  const dir = handoffDir();
  if (arg) {
    for (const c of [path.resolve(arg), path.join(dir, arg), path.join(dir, `${arg}.md`)]) {
      if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
    }
    throw new Fail(`문서를 찾지 못했습니다: ${arg}`);
  }
  const open = listDocs(dir).filter((d) => d.fm.status !== 'done');
  if (open.length === 0) throw new Fail('열린 핸드오프 문서가 없습니다. /baton:start 로 시작하세요.');
  if (open.length > 1) {
    throw new Fail(
      `열린 문서가 ${open.length}개입니다. 어느 것인지 지정하세요:\n${open.map((d) => `  ${d.fm.id}`).join('\n')}`,
      EXIT.AMBIGUOUS,
    );
  }
  return open[0].file;
}

function readStdin() {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

const commands = {
  new({ pos, flags }) {
    const slug = (pos[0] || '').toLowerCase().replace(/[^a-z0-9가-힣]+/g, '-').replace(/^-+|-+$/g, '');
    if (!slug) throw new Fail('이름이 필요합니다: baton new <이름> [--title <제목>]');
    const dir = handoffDir();
    fs.mkdirSync(dir, { recursive: true });
    const d = new Date();
    const id = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${slug}`;
    const file = path.join(dir, `${id}.md`);
    if (fs.existsSync(file)) throw new Fail(`이미 있습니다: ${file}`);
    const tpl = (name) => fs.readFileSync(path.join(PLUGIN_ROOT, 'templates', name), 'utf8');
    fs.writeFileSync(file, tpl('handoff.md').replaceAll('{{ID}}', id).replaceAll('{{TITLE}}', flags.title || slug));
    const decisions = path.join(dir, 'decisions.md');
    if (!fs.existsSync(decisions)) fs.writeFileSync(decisions, tpl('decisions.md'));
    const ignore = path.join(dir, '.gitignore');
    if (!fs.existsSync(ignore)) fs.writeFileSync(ignore, '.lock\n');
    console.log(file);
  },

  log({ pos, flags }) {
    const file = resolveDoc(pos[0]);
    if (flags.to && !WORKERS.includes(flags.to)) throw new Fail(`--to 는 codex 또는 agy 입니다: ${flags.to}`);
    if (readLock(path.dirname(file))) throw new Fail('작업자가 실행 중입니다 (.handoff/.lock)', EXIT.LOCKED);
    const text = readStdin().trim();
    if (!text) throw new Fail('기록할 내용을 표준 입력으로 주세요');
    const { fm, body } = parseDoc(fs.readFileSync(file, 'utf8'));
    const { head, entries } = splitLog(body);
    const n = entries.length + 1;
    const r = redact(`${entryHeader(n, 'claude', flags.to || null)}\n${text}`);
    fs.writeFileSync(file, serializeDoc(fm, joinLog(head, [...entries, r.text])));
    console.log(`기록 #${n} 추가 · 가림 ${r.count}건 · ${path.basename(file)}`);
  },

  async run({ pos, flags }) {
    const [worker, docArg] = pos;
    if (!WORKERS.includes(worker)) throw new Fail('사용법: baton run <codex|agy> [문서] [--user] [--fresh]');
    const res = await runWorker({
      worker,
      docPath: resolveDoc(docArg),
      user: Boolean(flags.user),
      fresh: Boolean(flags.fresh),
      config: loadConfig(),
    });
    console.log(res.summary);
    return res.code;
  },

  close({ pos }) {
    const file = resolveDoc(pos[0]);
    if (readLock(path.dirname(file))) throw new Fail('작업자가 실행 중입니다 (.handoff/.lock)', EXIT.LOCKED);
    const { fm, body } = parseDoc(fs.readFileSync(file, 'utf8'));
    fm.status = 'done';
    fm.owner = 'claude';
    fm.next = null;
    fs.writeFileSync(file, serializeDoc(fm, body));
    console.log(`닫음 · ${fm.id}`);
  },

  validate({ pos }) {
    const file = resolveDoc(pos[0]);
    const problems = validateDoc(fs.readFileSync(file, 'utf8'));
    if (problems.length) throw new Fail(`${path.basename(file)}\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    console.log(`OK · ${path.basename(file)}`);
  },

  status({ flags }) {
    const dir = handoffDir();
    const docs = listDocs(dir).filter((d) => flags.all || d.fm.status !== 'done');
    const lock = readLock(dir);
    if (lock) console.log(`실행 중: ${lock.worker} · ${lock.doc} · ${lock.started} 시작`);
    if (!docs.length) return console.log(flags.all ? '핸드오프 문서가 없습니다.' : '열린 핸드오프가 없습니다.');
    for (const d of docs) {
      console.log(`${d.fm.id} · ${d.fm.status} · owner=${d.fm.owner} · next=${d.fm.next ?? 'null'} · hops=${d.fm.hops}`);
      console.log(`  ${d.last.replace(/^### /, '')}`);
    }
  },

  doctor() {
    const cfg = loadConfig();
    const probe = (cmd, args) => {
      const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 15000 });
      if (r.error) return null;
      return `${r.stdout}${r.stderr}`.trim().split('\n')[0];
    };
    const nodeOk = Number(process.versions.node.split('.')[0]) >= 18;
    console.log(`node   ${nodeOk ? 'OK ' : '실패'} ${process.version}${nodeOk ? '' : ' (18 이상 필요)'}`);
    let ok = nodeOk;
    for (const w of WORKERS) {
      const v = probe(w, ADAPTERS[w].versionArgs);
      if (v === null) {
        const hint = w === 'agy'
          ? '미설치 → brew install --cask antigravity-cli 후 터미널에서 agy 를 한 번 실행해 로그인'
          : '미설치 → Codex CLI 설치 후 codex login';
        console.log(`${w.padEnd(6)} 없음 ${hint}`);
        if (w === 'codex') ok = false;
        continue;
      }
      const login = w === 'codex' ? probe('codex', ['login', 'status']) : `셸 명령 ${cfg.workers.agy?.allowCommands ? '허용(네트워크 열림)' : '거부(읽기·편집만)'} · 로그인은 시험 호출로 확인`;
      console.log(`${w.padEnd(6)} OK  ${v} · ${login}`);
    }
    console.log(`설정   연속 한도 ${cfg.maxHops}회 · 시간 제한 ${cfg.timeoutMinutes}분`);
    return ok ? EXIT.OK : EXIT.ERROR;
  },
};

const [name, ...rest] = process.argv.slice(2);
if (!name || name === 'help' || name === '--help' || !commands[name]) {
  console.log(USAGE);
  process.exit(name && !['help', '--help'].includes(name) ? EXIT.ERROR : EXIT.OK);
}
try {
  process.exitCode = (await commands[name](parseArgs(rest))) ?? EXIT.OK;
} catch (e) {
  console.error(`baton: ${e.message}`);
  process.exitCode = e instanceof Fail ? e.code : EXIT.ERROR;
}
