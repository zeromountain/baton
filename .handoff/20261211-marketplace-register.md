---
id: 20261211-marketplace-register
status: done
owner: claude
next: null
hops: 0
sessions:
  codex: 01a2657a-4793-7141-ad09-3e895e3d4c92
  agy: null
---
# 플러그인 마켓플레이스 등록

## 목표

baton을 `--plugin-dir` 없이 설치할 수 있게 한다. 이 저장소 자체를 Claude Code 플러그인 마켓플레이스로 만들어(`.claude-plugin/marketplace.json`) `/plugin marketplace add` → `/plugin install`로 설치되게 하는 것이 범위다.
Anthropic 공식 디렉터리 제출은 이번 범위가 아니다.

## 현재 상태

- 된 것: `.claude-plugin/plugin.json`(name `baton`, version `0.1.0`)이 있고 `claude plugin validate .`가 경고만 내고 통과한다.
- 남은 것 1: `.claude-plugin/marketplace.json`이 없다. 새로 만든다.
- 남은 것 2: `README.md`의 "설치" 절에 마켓플레이스 설치 방법이 없다. `--plugin-dir` 안내는 "개발 중" 방법으로 남기고 그 위에 마켓플레이스 설치를 추가한다.
- 저장소 상태: 커밋이 하나도 없고 git 원격도 없다. 커밋, GitHub 저장소 생성, 푸시는 작업자가 아니라 Claude Code가 사용자 확인을 받고 한다.
- 열린 질문: GitHub 저장소 이름과 공개 여부는 사용자가 아직 정하지 않았다. README에는 `zeromountain/baton`으로 가정해 쓰고, 가정했다는 것을 기록에 남긴다.

## 맥락

결정 기록: [decisions](decisions.md) (이번 작업에 걸리는 기존 결정 없음)

- 관련 파일: `.claude-plugin/plugin.json`, `README.md`. 새 파일은 `.claude-plugin/marketplace.json` 하나다.
- 마켓플레이스 이름은 `baton`, 소유자 이름은 `zeromountain`으로 한다. 플러그인 항목은 하나(`baton`)이고 소스는 저장소 루트(`"source": "./"`)다. 설명은 `plugin.json`의 `description`과 같게 쓴다.
- `marketplace.json`의 정확한 필드는 기억에 의존하지 말고 `claude plugin validate .` 결과로 확인한다. 검증기가 README에 권하는 설치 줄은 `/plugin install baton --marketplace <owner>/<repo>`다.
- 검증기의 아이콘 경고(`ICON_MISSING`)는 공식 디렉터리 제출용이라 이번에는 그대로 둔다.
- 건드리면 안 되는 것: `bin/`, `scripts/`, `skills/`, `templates/`, `config/`, `tests/`. `plugin.json`의 `name`과 `version`도 바꾸지 않는다.
- 작업자 제약: codex는 `.git`과 작업 폴더 밖에 쓸 수 없고 네트워크가 막혀 있다. `claude plugin marketplace add`는 `~/.claude`에 쓰므로 작업자가 돌리지 않는다.

## 완료 조건

작업자가 확인:
- `claude plugin validate .`가 오류 없이 통과하고, 출력에 마켓플레이스 관련 오류와 "README has no line that installs" 조언이 없다.
- `node -e "JSON.parse(require('fs').readFileSync('.claude-plugin/marketplace.json','utf8'))"`가 오류 없이 끝난다.
- `node --test tests/`가 통과한다.
- `git status --short`에서 바뀐 것이 `.claude-plugin/marketplace.json`, `README.md`, `.handoff/`뿐이다.

Claude Code가 확인(작업자는 하지 않는다):
- `claude plugin marketplace add /Users/zeromountain/Desktop/baton` 후 `claude plugin install baton@baton`이 성공하고, 새 세션에서 `/baton:status`가 보인다.

## 기록

### 1 · claude → codex · 2026-12-11 23:20
요청: 이 저장소를 Claude Code 플러그인 마켓플레이스로 만든다.

할 일
1. `.claude-plugin/marketplace.json`을 새로 만든다. 마켓플레이스 이름 `baton`, 소유자 이름 `zeromountain`, 플러그인 항목 하나(`baton`, 소스는 저장소 루트 `./`, 설명은 `plugin.json`의 `description`과 같게).
2. `README.md`의 "설치" 절 맨 위에 마켓플레이스 설치 방법을 추가한다. GitHub 저장소는 `zeromountain/baton`으로 가정한다. 기존 `--plugin-dir` 안내는 개발용 방법으로 남긴다.
3. 문서의 "완료 조건" 중 "작업자가 확인" 네 항목을 직접 실행하고, 실행한 명령과 결과를 기록에 적는다.

범위: `.claude-plugin/marketplace.json`, `README.md` 두 파일만.

하지 말 것
- `bin/`, `scripts/`, `skills/`, `templates/`, `config/`, `tests/`와 `plugin.json`의 `name`, `version`을 고치지 않는다.
- `claude plugin marketplace add`, `claude plugin install`을 실행하지 않는다. 작업 폴더 밖에 쓰는 명령이다.
- 아이콘 경고(`ICON_MISSING`)는 고치지 않는다.
- `claude plugin validate .`가 샌드박스 때문에 실행되지 않으면 우회하지 말고 그 사실과 오류를 기록에 적는다.

### 2 · codex · 2026-12-11 23:21
한 일: `baton` 마켓플레이스 매니페스트를 추가하고 README 설치 절에 마켓플레이스 명령을 넣었다. GitHub 저장소는 `zeromountain/baton`으로 가정했고, 기존 `--plugin-dir` 안내는 개발용으로 유지했다.
근거: `claude plugin validate .` 종료 0, `Validation passed with warnings`. 마켓플레이스 오류와 `README has no line that installs` 조언은 없었다. 마켓플레이스 설명 경고와 공식 디렉터리 검사(`LICENSE_MISSING`, `ICON_MISSING`)가 출력됐다. `node -e "JSON.parse(require('fs').readFileSync('.claude-plugin/marketplace.json','utf8'))"` 종료 0. `node --test tests/`는 기본 임시 디렉터리의 `mkdtemp` 권한 오류(`EPERM`)로 7개 통과, 18개 실패했다. 작업 폴더 안에 만든 임시 디렉터리를 `TMPDIR`로 지정해 같은 명령을 재실행한 결과 종료 0, 25개 통과, 0개 실패했고 임시 디렉터리는 정리했다. `git status --short` 종료 0, 작업 전후 출력은 동일했다. 초기 커밋이 없어 기존 파일도 미추적으로 표시되며, `git status --short --untracked-files=all`에서 새 매니페스트를 확인했다.
변경 파일: `.claude-plugin/marketplace.json`, `README.md`, `.handoff/20261211-marketplace-register.md`(2번 기록 추가).
남은 일: Claude Code에서 로컬 마켓플레이스 추가와 `baton@baton` 설치를 확인하고, 새 세션에서 `/baton:status`가 보이는지 확인한다. GitHub 저장소 이름과 공개 여부는 사용자 결정이 필요하다.
NEXT: claude — 로컬 설치와 새 세션 명령 노출 확인

### 3 · claude · 2026-12-11 23:22
확인(claude가 직접 실행):
- `claude plugin validate .` → 종료 0, `Validation passed with warnings`. 마켓플레이스 오류 없음, README 설치 줄 조언 없음. 남은 경고: 마켓플레이스 description 없음, bin/ 폴더(claude.ai 게시용), LICENSE_MISSING·ICON_MISSING(공식 디렉터리용). 모두 이번 범위 밖.
- `node --test tests/` → 25 passed, 0 failed.
- 실행 중 바뀐 파일(수정 시각 기준): `.claude-plugin/marketplace.json`, `README.md`, 핸드오프 문서뿐. 커밋이 없어 `git diff`로는 볼 수 없었다.
- `claude plugin marketplace add /Users/zeromountain/Desktop/baton` → 성공. `claude plugin install baton@baton` → 성공(scope: user). `claude plugin list`에 `baton@baton 0.1.0 enabled`.
- 확인 안 됨: 새 세션에서 `/baton:status`가 보이는지. 사용자가 새 세션에서 확인해야 한다.
- 남은 일: 커밋, GitHub 저장소 생성(`zeromountain/baton` 가정), 푸시. 사용자 결정 필요.
