# 키덕 (Keyduck)

키 입력·클릭·마우스 이동을 세는 Tauri 데스크톱 앱. 캐릭터(오리·강아지·고양이)가 타이핑에 반응한다. macOS·Windows만.

## 명령
- 빠른 검사: `pnpm check` (prettier, eslint, tsc, cargo fmt·clippy, vitest, cargo test)
- 화면 확인: `pnpm ui` (Playwright WebKit, 앱 빌드 없음, `src/dev-mock.ts`). 화면을 바꾸면 여기에 테스트를 남긴다
- 실제 앱 확인: `pnpm e2e --spec <spec>` (WebdriverIO). 관련 spec만, 꼭 필요할 때만
- 오너가 볼 빌드: `src-tauri/scripts/build-preview-macos.sh` (dev에 합친 뒤 메인 폴더에서). 배포용 `build-macos.sh`는 설치 파일 만들 때만
- 배포: `pnpm release <버전>` (scripts/release.mjs). 버전 태그를 올리면 GitHub Actions가 설치 파일을 만든다

## 폴더
- `src/` 화면: `main.ts` 대시보드, `overlay.ts` 화면 위 캐릭터, `panel.ts` 메뉴 막대 패널, `character/` 3D 캐릭터·모션·무기
- `src-tauri/src/` Rust: `input/`·`tracker.rs` 입력 수집, `stats.rs`·`db.rs` 집계·저장, `overlay.rs`·`placement.rs` 오버레이 창, `update.rs` 자동 업데이트
- `tests/` vitest, `ui/` Playwright, `e2e/specs/` WebdriverIO, `docs/DEVELOPMENT.md` 개발 안내

## 배포 때 볼 핵심 흐름
1. 키를 누르면 대시보드·메뉴 막대 숫자가 오르고, 자정에 0부터 다시 센다
2. 화면 위 캐릭터가 뜨고, 오른쪽 클릭 메뉴(무기·말풍선·설정·숨기기)가 동작한다
3. 이전 버전에서 자동 업데이트로 새 버전이 설치된다

## 금지
- Windows를 로컬에서 따로 확인하지 않는다(릴리스 CI에 맡김)
- 개발 서버에 1420 포트를 쓰지 않는다
- 입력 순서·정확한 시각·입력 내용은 저장하지 않는다(키별 1시간 합계까지만)
- 내부 식별자 `com.desktrace.app`을 바꾸지 않는다
- `pkill`·`kill`은 PID로만 쓴다
