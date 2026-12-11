// 비밀값으로 보이는 문자열을 가린다. 완벽한 차단이 아니라 실수를 줄이는 장치다.

export const MASK = '[가림]';

const WHOLE = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\bsk-[A-Za-z0-9_-]{16,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{30,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g,
];

// 환경 변수식 대입: 이름은 남기고 값만 가린다. 예) OPENAI_API_KEY=abc… → OPENAI_API_KEY=[가림]
const ASSIGN = /\b([A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD)[A-Z0-9_]*)(\s*[=:]\s*)(["']?)([^\s"'`]{8,})\3/g;

export function redact(text) {
  let count = 0;
  let out = text;
  for (const re of WHOLE) {
    out = out.replace(re, () => {
      count += 1;
      return MASK;
    });
  }
  out = out.replace(ASSIGN, (all, name, sep, _q, value) => {
    if (value.startsWith(MASK)) return all;
    count += 1;
    return `${name}${sep}${MASK}`;
  });
  return { text: out, count };
}
