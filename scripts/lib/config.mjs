// 설정: 플러그인 기본값 + 사용자 설정(~/.config/baton/config.json).
// 프로젝트 안(.handoff/)의 설정은 읽지 않는다. 작업자가 쓸 수 있는 위치라서
// 거기서 한도나 실행 인자를 바꿀 수 있게 두면 안전장치가 무력해진다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const FORBIDDEN_ARG = /danger|bypass|yolo|skip-permissions|full-access|full-auto/i;

export function assertSafeArgs(args) {
  const bad = args.find((a) => FORBIDDEN_ARG.test(a));
  if (bad) throw new Error(`전체 권한 계열 인자는 쓸 수 없습니다: ${bad}`);
  return args;
}

const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return {};
    throw new Error(`설정 파일을 읽지 못했습니다: ${file} (${e.message})`);
  }
};

export function loadConfig() {
  const base = readJson(path.join(PLUGIN_ROOT, 'config/defaults.json'));
  const home = process.env.BATON_CONFIG_HOME || path.join(os.homedir(), '.config/baton');
  const user = readJson(path.join(home, 'config.json'));
  const cfg = { ...base, ...user, workers: { ...base.workers } };
  for (const [w, v] of Object.entries(user.workers || {})) cfg.workers[w] = { ...cfg.workers[w], ...v };
  if (process.env.BATON_TIMEOUT_MS) cfg.timeoutMs = Number(process.env.BATON_TIMEOUT_MS);
  else cfg.timeoutMs = cfg.timeoutMinutes * 60 * 1000;
  for (const w of Object.values(cfg.workers)) assertSafeArgs(w.extraArgs || []);
  return cfg;
}
