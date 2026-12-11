# baton

Claude Code가 지휘하고 Codex CLI와 Antigravity CLI(agy)가 작업을 이어받는 핸드오프 플러그인이다. 작업 하나를 여러 모델이 이어받을 때 필요한 맥락을 핸드오프 문서 한 장(`.handoff/<id>.md`)에 담아 전달한다. 작업자끼리는 서로를 직접 부르지 않고, 다음 담당을 문서에 적으면 Claude Code가 넘긴다.

설계 문서: [docs/superpowers/specs/2026-12-11-baton-design.md](docs/superpowers/specs/2026-12-11-baton-design.md)

## 필요한 것

- macOS, git, Node 18 이상 (fnm·nvm으로 설치한 Node도 `bin/baton`이 찾아 쓴다)
- Codex CLI, 로그인된 상태 (`codex login`)
- agy는 선택이다. `brew install --cask antigravity-cli` 후 터미널에서 한 번 로그인한다.

## 설치

### 마켓플레이스에서 설치

Claude Code 세션에서 아래 명령을 순서대로 실행한다.

```text
/plugin marketplace add zeromountain/baton
/plugin install baton --marketplace zeromountain/baton
```

### 개발 중

개발 중에는 세션마다 폴더를 지정해 불러온다.

```sh
claude --plugin-dir ~/Desktop/baton
```

플러그인을 고친 뒤에는 세션 안에서 `/reload-plugins`를 실행한다.

## 쓰는 법

| 명령 | 하는 일 |
|---|---|
| `/baton:setup` | codex와 agy의 설치·로그인 상태를 확인하고 시험 호출한다 |
| `/baton:start <작업 설명>` | 핸드오프 문서를 만들고 목표, 현재 상태, 맥락, 완료 조건을 채운다 |
| `/baton:pass <codex\|agy> [추가 지시]` | 문서를 작업자에게 넘기고 결과를 보고한다. 다음 담당이 지정되면 한도 안에서 이어 넘긴다 |
| `/baton:status` | 열린 핸드오프 목록 |

"이건 codex한테 넘겨 줘"처럼 말로 요청해도 된다.

스킬은 `bin/baton`을 부른다. 직접 써도 된다.

```
baton new <이름> [--title <제목>]
baton log [문서] [--to <codex|agy>]     # 표준 입력을 claude 기록 항목으로 덧붙인다
baton run <codex|agy> [문서] [--user] [--fresh]
baton close [문서]
baton validate [문서]
baton status [--all]
baton doctor
```

`run`은 한 줄만 출력한다. 예: `codex 완료 · 기록 #2 · 변경 1개 · 가림 0건 · next=agy · hops=0/3`

종료 코드: 0 완료, 1 실행 못 함, 2 작업자 실패 또는 시간 초과(`blocked`), 3 연속 한도 초과, 4 다른 핸드오프 실행 중, 5 열린 문서가 여럿.

## 안전장치

- 작업자는 작업 폴더 안 쓰기까지만 할 수 있다. 전체 권한 계열 인자는 설정에 넣어도 거부한다.
  - codex: `workspace-write` 샌드박스로 실행하고 `/tmp`와 `$TMPDIR` 쓰기도 제외한다. `.git`에 쓸 수 없어 커밋하지 못하고, 네트워크도 막힌다.
  - agy: `--mode accept-edits --sandbox`로 실행한다. 작업 폴더 안 파일을 읽고 편집할 수 있고, 셸 명령은 쓰지 못한다. 그래서 agy는 테스트를 직접 돌리지 못한다.
- 연속 핸드오프는 3회까지, 시간 제한은 15분이다. 사용자가 직접 넘기면(`--user`) 횟수가 0으로 돌아간다.
- 작업자에게 주는 프롬프트는 템플릿과 문서 경로로만 만든다. `NEXT:` 줄은 `claude`, `codex`, `agy`, `none`만 받아들이고 그 밖에는 `claude`로 둔다.
- 문서에서 작업자가 쓸 수 있는 것은 새 기록 항목뿐이다. 머리말이나 다른 섹션, 이전 기록을 고치면 실행 전 내용으로 되돌린다.
- 새 기록에서 키·토큰으로 보이는 문자열을 `[가림]`으로 바꾼다. 실수를 줄이는 장치이지 완벽한 차단은 아니다.
- 작업은 Claude Code가 완료 조건을 직접 확인하고 사용자가 동의해야 닫힌다.

## 설정

기본값은 `config/defaults.json`에 있다. 바꾸려면 `~/.config/baton/config.json`에 같은 모양으로 쓴다. 대상 프로젝트 안의 설정은 읽지 않는다. 작업자가 쓸 수 있는 위치라서다.

```json
{ "maxHops": 3, "timeoutMinutes": 15, "workers": { "agy": { "allowCommands": true } } }
```

`workers.agy.allowCommands`를 켜면 agy가 샌드박스 안에서 셸 명령을 쓸 수 있다. 작업 폴더 밖 쓰기와 `.git` 쓰기는 여전히 막히지만 **네트워크는 막히지 않는다**(agy 1.5.29에서 확인). 작업 폴더의 내용이 밖으로 나갈 수 있다는 뜻이니 감수할 수 있을 때만 켠다.

## 테스트

```sh
node --test tests/
```

가짜 `codex`, `agy`(`tests/fixtures/bin/`)를 PATH 앞에 두고 CLI 전체를 돌린다. 실제 호출은 하지 않는다.

## 아직 안 된 것

- 스킬 네 개는 `--plugin-dir`로 불러와 실행해 보지 않았다. 스크립트는 실제 codex 0.166.0, agy 1.5.29로 한 바퀴 돌려 확인했다.
- Codex나 agy에서 시작하는 흐름, 여러 작업자의 동시 실행, MCP 서버, 훅은 v1 범위 밖이다.
