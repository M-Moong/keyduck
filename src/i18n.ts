export type Lang = "ko" | "en";

const en = {
  appName: "Desktrace",
  counting: "Counting",
  stopped: "Stopped",
  start: "Start",
  stop: "Stop",
  settings: "Settings",
  back: "Back",
  keys: "Key presses",
  clicks: "Mouse clicks",
  distance: "Mouse moved",
  byHour: "Today by hour (keys + clicks)",
  left: "Left",
  right: "Right",
  middle: "Middle",
  language: "Language",
  milestones: "Milestone notifications",
  milestoneHint: "Show a message every 10,000 key presses.",
  onbTitle: "One permission and you're set",
  onbWhy: "Desktrace needs Input Monitoring access to count your key presses and mouse clicks.",
  onbPrivacy: "Counts only, never which keys.",
  openSettings: "Open System Settings",
  waiting: "Waiting for permission…",
  milestoneToast: "🎉 {n} keys milestone!",
};

export type Key = keyof typeof en;

const ko: Record<Key, string> = {
  appName: "Desktrace",
  counting: "집계 중",
  stopped: "중지됨",
  start: "시작",
  stop: "중지",
  settings: "설정",
  back: "뒤로",
  keys: "키 입력",
  clicks: "마우스 클릭",
  distance: "마우스 이동",
  byHour: "시간대별 오늘 (키 + 클릭)",
  left: "왼쪽",
  right: "오른쪽",
  middle: "가운데",
  language: "언어",
  milestones: "마일스톤 알림",
  milestoneHint: "키 입력 10,000타마다 알림을 보여줍니다.",
  onbTitle: "권한 하나만 허용하면 끝",
  onbWhy: "키 입력과 마우스 클릭을 세려면 입력 모니터링 권한이 필요합니다.",
  onbPrivacy: "개수만 셉니다. 어떤 키인지는 기록하지 않습니다.",
  openSettings: "시스템 설정 열기",
  waiting: "권한을 기다리는 중…",
  milestoneToast: "🎉 키보드 {n}타 돌파!",
};

export const DICT: Record<Lang, Record<Key, string>> = { en, ko };
