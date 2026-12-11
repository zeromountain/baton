// Antigravity CLI(agy) 어댑터. agy 1.5.29에서 확인한 내용:
// - `--mode accept-edits --sandbox`: 작업 폴더 안 파일 편집은 되고, 작업 폴더 밖 편집과 셸 명령은 거부된다.
// - 비대화형에서는 거부된 동작이 하나라도 있으면 응답 없이 끝난다(response가 비고 denied_actions가 채워진다).
// - 셸 명령을 허용하면(permissions.allow에 command(*)) 샌드박스가 작업 폴더 밖 쓰기와 .git 쓰기는 막지만
//   네트워크는 막지 않는다. 그래서 기본은 꺼 두고 workers.agy.allowCommands 로만 켠다.
// - JSON 출력: {"conversation_id":…,"status":…,"response":…,"denied_actions":[{"action":…,"display_name":…}]}
// - 이 버전에서는 다른 프로그램이 호출해도 표준 출력이 나온다. 사라지면 workers.agy.pty 를 true 로 둔다.

const ALLOW_COMMANDS = JSON.stringify({ permissions: { allow: ['command(*)'] } });

export const agy = {
  name: 'agy',
  versionArgs: ['--version'],

  notes(cfg) {
    return cfg.allowCommands
      ? '셸 명령은 샌드박스 안에서 실행된다. 작업 폴더 밖 쓰기와 `.git` 쓰기는 막혀 있다. 네트워크는 쓰지 않는다.'
      : '셸 명령은 쓸 수 없다. 한 번이라도 시도하면 실행 전체가 응답 없이 중단되니 시도하지 않는다. 파일 읽기·검색·편집 도구만 쓴다. 테스트나 명령 실행이 필요하면 직접 하지 말고 "남은 일"에 적는다.';
  },

  build({ prompt, sessionId, cfg, timeoutMs }) {
    const args = ['-p', prompt, '--output-format', 'json', '--mode', 'accept-edits', '--sandbox'];
    if (cfg.allowCommands) args.push('--settings', ALLOW_COMMANDS);
    if (timeoutMs) args.push('--print-timeout', `${Math.ceil(timeoutMs / 1000)}s`);
    args.push(...(cfg.extraArgs || []));
    if (sessionId) args.push('--conversation', sessionId);
    if (cfg.pty) return { cmd: 'script', args: ['-q', '/dev/null', 'agy', ...args], stdin: null, outFile: null };
    return { cmd: 'agy', args, stdin: null, outFile: null };
  },

  parse({ stdout }) {
    const raw = stdout.trim();
    let data = null;
    try {
      data = JSON.parse(raw);
    } catch {
      // 앞뒤에 다른 출력이 섞였으면 마지막으로 파싱되는 줄을 쓴다.
      for (const line of raw.split('\n').reverse()) {
        try {
          data = JSON.parse(line);
          break;
        } catch {}
      }
    }
    if (!data || typeof data !== 'object') return { sessionId: null, lastMessage: raw, denied: [] };
    const denied = Array.isArray(data.denied_actions)
      ? data.denied_actions.map((d) => String(d?.action ?? d?.display_name ?? '?')).slice(0, 10)
      : [];
    return {
      sessionId: typeof data.conversation_id === 'string' ? data.conversation_id : null,
      lastMessage: typeof data.response === 'string' ? data.response.trim() : raw,
      denied,
    };
  },
};
