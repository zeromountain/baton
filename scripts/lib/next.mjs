// 기록 항목의 마지막 줄 `NEXT: <claude|codex|agy|none> — 이유`를 읽는다.
// 허용된 값 하나만 받아들이고 그 밖에는 모두 claude로 둔다. 이유는 보여 주기만 한다.

const ALLOWED = ['claude', 'codex', 'agy', 'none'];

export function parseNext(entry) {
  const lines = entry.trimEnd().split('\n');
  const last = lines[lines.length - 1].trim();
  const m = /^NEXT:\s*(\S+)(.*)$/.exec(last);
  if (!m) return { next: 'claude', valid: false, reason: '' };
  const value = m[1].toLowerCase();
  if (!ALLOWED.includes(value)) return { next: 'claude', valid: false, reason: '' };
  return { next: value, valid: true, reason: m[2].replace(/^[\s—–-]+/, '').trim() };
}
