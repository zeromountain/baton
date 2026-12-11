// 한 번에 한 작업자만 작업 트리를 바꾸도록 .handoff/.lock 으로 막는다.
import fs from 'node:fs';
import path from 'node:path';

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
};

export function readLock(handoffDir) {
  try {
    const info = JSON.parse(fs.readFileSync(path.join(handoffDir, '.lock'), 'utf8'));
    return Number.isInteger(info.pid) && alive(info.pid) ? info : null;
  } catch {
    return null;
  }
}

// 성공하면 해제 함수를, 다른 실행이 살아 있으면 null을 돌려준다.
export function acquireLock(handoffDir, info) {
  const file = path.join(handoffDir, '.lock');
  if (readLock(handoffDir)) return null;
  fs.rmSync(file, { force: true }); // 죽은 프로세스가 남긴 잠금 회수
  try {
    fs.writeFileSync(file, JSON.stringify({ pid: process.pid, ...info }) + '\n', { flag: 'wx' });
  } catch (e) {
    if (e.code === 'EEXIST') return null;
    throw e;
  }
  return () => fs.rmSync(file, { force: true });
}
