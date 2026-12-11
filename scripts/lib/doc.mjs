// 핸드오프 문서: 머리말(frontmatter) 파싱과 기록 항목 다루기.
// 머리말은 고정된 키만 쓰므로 YAML 전체가 아니라 필요한 만큼만 읽는다.

export const WORKERS = ['codex', 'agy'];
export const ACTORS = ['claude', ...WORKERS];
export const STATUSES = ['open', 'done', 'blocked'];

const FM_RE = /^---\n([\s\S]*?)\n---\n?/;
const LOG_HEADING_RE = /^## 기록[ \t]*$/m;

function scalar(raw) {
  const v = raw.replace(/\s+#.*$/, '').trim();
  if (v === '' || v === 'null' || v === '~') return null;
  return v.replace(/^(['"])(.*)\1$/, '$2');
}

export function parseDoc(text) {
  const m = FM_RE.exec(text);
  if (!m) throw new Error('머리말(frontmatter)이 없습니다');
  const fm = {};
  let parent = null;
  for (const line of m[1].split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const nested = /^\s+([\w-]+):\s*(.*)$/.exec(line);
    if (nested && parent) {
      fm[parent][nested[1]] = scalar(nested[2]);
      continue;
    }
    const top = /^([\w-]+):\s*(.*)$/.exec(line);
    if (!top) continue;
    const value = scalar(top[2]);
    if (value === null && top[1] === 'sessions') {
      fm.sessions = {};
      parent = 'sessions';
    } else {
      fm[top[1]] = value;
      parent = null;
    }
  }
  fm.hops = Number.isInteger(Number(fm.hops)) ? Number(fm.hops) : 0;
  fm.sessions = { codex: null, agy: null, ...(fm.sessions || {}) };
  return { fm, body: text.slice(m[0].length) };
}

const show = (v) => (v === null || v === undefined ? 'null' : String(v));

export function serializeDoc(fm, body) {
  const known = ['id', 'status', 'owner', 'next', 'hops', 'sessions'];
  const lines = ['---'];
  for (const k of known) {
    if (k === 'sessions') {
      lines.push('sessions:');
      for (const [w, id] of Object.entries(fm.sessions || {})) lines.push(`  ${w}: ${show(id)}`);
    } else {
      lines.push(`${k}: ${show(fm[k])}`);
    }
  }
  for (const [k, v] of Object.entries(fm)) {
    if (!known.includes(k)) lines.push(`${k}: ${show(v)}`);
  }
  lines.push('---');
  return lines.join('\n') + '\n' + body;
}

// 본문을 "기록" 제목까지의 머리 부분과 기록 항목 배열로 나눈다.
export function splitLog(body) {
  const m = LOG_HEADING_RE.exec(body);
  if (!m) throw new Error('"## 기록" 섹션이 없습니다');
  const cut = m.index + m[0].length;
  const rest = body.slice(cut);
  const first = rest.search(/^### /m);
  if (first === -1) return { head: body.slice(0, cut) + rest.trimEnd(), entries: [] };
  const head = body.slice(0, cut) + rest.slice(0, first).trimEnd();
  const entries = rest
    .slice(first)
    .split(/^(?=### )/m)
    .map((e) => e.trimEnd())
    .filter(Boolean);
  return { head, entries };
}

export function joinLog(head, entries) {
  const h = head.trimEnd();
  return entries.length ? `${h}\n\n${entries.join('\n\n')}\n` : `${h}\n`;
}

export function timestamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function entryHeader(n, who, to = null) {
  return `### ${n} · ${who}${to ? ` → ${to}` : ''} · ${timestamp()}`;
}

export function validateDoc(text) {
  const problems = [];
  let parsed;
  try {
    parsed = parseDoc(text);
  } catch (e) {
    return [e.message];
  }
  const { fm, body } = parsed;
  if (!fm.id) problems.push('id가 없습니다');
  if (!STATUSES.includes(fm.status)) problems.push(`status 값이 잘못됐습니다: ${fm.status}`);
  if (!ACTORS.includes(fm.owner)) problems.push(`owner 값이 잘못됐습니다: ${fm.owner}`);
  if (fm.next !== null && ![...ACTORS, 'none'].includes(fm.next)) problems.push(`next 값이 잘못됐습니다: ${fm.next}`);
  for (const h of ['## 목표', '## 현재 상태', '## 맥락', '## 완료 조건']) {
    if (!new RegExp(`^${h}[ \\t]*$`, 'm').test(body)) problems.push(`"${h}" 섹션이 없습니다`);
  }
  try {
    splitLog(body);
  } catch (e) {
    problems.push(e.message);
  }
  return problems;
}
