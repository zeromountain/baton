---
name: setup
description: baton 작업자(codex, agy)의 설치·로그인 상태를 확인하고 시험 호출한다. baton을 처음 쓰거나, 핸드오프가 "실행 파일을 찾지 못했습니다"로 실패했을 때 쓴다.
disable-model-invocation: true
---

# baton 설정 확인

1. 상태를 확인한다.

   ```sh
   "${CLAUDE_PLUGIN_ROOT}/bin/baton" doctor
   ```

2. 결과를 표로 사용자에게 보여 준다. 없는 것이 있으면 설치 방법을 그대로 안내하고, 설치와 로그인은 사용자가 직접 하게 한다.
   - codex: 설치 후 `codex login`
   - agy: `brew install --cask antigravity-cli` 후 터미널에서 `agy`를 한 번 실행해 로그인. 비대화형 실행은 저장된 로그인 정보를 쓴다.

3. 설치된 작업자는 한 번씩 시험 호출한다. 시험 호출은 각 구독 한도를 조금 쓰므로 먼저 사용자에게 해도 되는지 묻는다. 동의하면 임시 git 저장소에서 다음을 실행하고, 끝나면 저장소를 지운다.

   ```sh
   T=$(mktemp -d) && cd "$T" && git init -q
   "${CLAUDE_PLUGIN_ROOT}/bin/baton" new setup-check --title "설정 확인"
   printf '요청: 이 문서에 형식에 맞는 기록 항목 하나만 덧붙여라. 다른 파일은 만들지 않는다.' | "${CLAUDE_PLUGIN_ROOT}/bin/baton" log --to <작업자>
   "${CLAUDE_PLUGIN_ROOT}/bin/baton" run <작업자> --user
   ```

4. 요약 한 줄과 문서의 새 기록 항목을 보고 작업자별로 보고한다.
   - `완료`이고 `형식 보정`이 없으면 정상이다.
   - `형식 보정`이 붙으면 작업자가 문서에 직접 쓰지 못한 것이다. 권한 설정을 확인하라고 알린다.
   - `거부된 동작: command`가 붙으면 agy가 셸 명령을 시도해 응답 없이 끝난 것이다. agy는 기본으로 파일 읽기와 편집만 할 수 있다고 알린다.
   - agy에서 `출력 없음`이 나오면 표준 출력 유실 버그일 수 있다. `~/.config/baton/config.json`에 `{"workers":{"agy":{"pty":true}}}`를 넣고 다시 시험해 보자고 제안한다.

agy에 셸 명령을 허용하는 설정(`workers.agy.allowCommands`)은 사용자가 먼저 묻지 않으면 권하지 않는다. 켜면 네트워크가 열린 채로 명령이 실행된다. 사용자가 원하면 이 점을 알리고 사용자가 직접 설정 파일을 고치게 한다. 전체 권한 계열 플래그는 쓰지 않는다.
