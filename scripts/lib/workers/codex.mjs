// Codex CLI 어댑터. codex-cli 0.166.0에서 확인한 내용:
// - `exec resume`에는 -s/-C가 없다. 그래서 새 실행과 재개 모두 -c 설정과 cwd로 통일한다.
// - workspace-write는 기본으로 /tmp와 $TMPDIR 쓰기를 허용하므로 둘 다 제외한다.
// - 세션 ID는 --json 출력 첫머리의 {"type":"thread.started","thread_id":…}에서 얻는다.
// - 샌드박스가 .git 쓰기를 막으므로 작업자는 커밋할 수 없다.
import fs from 'node:fs';
import path from 'node:path';

const SANDBOX = [
  '-c', 'sandbox_mode="workspace-write"',
  '-c', 'sandbox_workspace_write.exclude_slash_tmp=true',
  '-c', 'sandbox_workspace_write.exclude_tmpdir_env_var=true',
];

export const codex = {
  name: 'codex',
  versionArgs: ['--version'],

  notes() {
    return '셸 명령은 샌드박스 안에서 실행된다. 작업 폴더 밖 쓰기, `.git` 쓰기, 네트워크는 막혀 있다.';
  },

  build({ prompt, sessionId, tmpDir, cfg }) {
    const outFile = path.join(tmpDir, 'last-message.txt');
    const head = sessionId ? ['exec', 'resume', sessionId] : ['exec'];
    return {
      cmd: 'codex',
      args: [...head, ...SANDBOX, ...(cfg.extraArgs || []), '--json', '-o', outFile, '-'],
      stdin: prompt,
      outFile,
    };
  },

  parse({ stdout, outFile }) {
    let sessionId = null;
    for (const line of stdout.split('\n')) {
      if (!line.includes('thread.started')) continue;
      try {
        const ev = JSON.parse(line);
        if (ev.type === 'thread.started' && ev.thread_id) sessionId = String(ev.thread_id);
      } catch {}
      break;
    }
    let lastMessage = '';
    try {
      lastMessage = fs.readFileSync(outFile, 'utf8').trim();
    } catch {}
    return { sessionId, lastMessage };
  },
};
