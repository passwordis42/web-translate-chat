import {
  GROUP_COOKIE,
  isLang,
  normalizeStored,
  readCodeFromCookie,
  type ChatMessage,
  type Lang,
} from "./logic";

const UI_KEY = "wtc_ui_lang";
const TR_KEY = "wtc_tr_lang";
const NAME_KEY = "wtc_display_name";
const MEMBER_KEY = "wtc_member_id";

export function historyKey(groupId: string): string {
  return `wtc_history_${groupId}`;
}

export function cursorKey(groupId: string): string {
  return `wtc_cursor_${groupId}`;
}

export function epochKey(groupId: string): string {
  return `wtc_clear_${groupId}`;
}

export function ownKey(groupId: string): string {
  return `wtc_own_${groupId}`;
}

export function readUiLang(): Lang | null {
  try {
    const value = localStorage.getItem(UI_KEY);
    return isLang(value) ? value : null;
  } catch {
    return null;
  }
}

export function saveUiLang(lang: Lang) {
  localStorage.setItem(UI_KEY, lang);
}

export function readTrLang(): Lang | null {
  try {
    const value = localStorage.getItem(TR_KEY);
    return isLang(value) ? value : null;
  } catch {
    return null;
  }
}

export function saveTrLang(lang: Lang) {
  localStorage.setItem(TR_KEY, lang);
}

/**
 * 昵称只记在这个标签页的 sessionStorage 里：关掉网页再打开要重新填。
 * 旧版本曾把昵称存进 localStorage，读的时候顺手删掉，不再沿用。
 */
export function readDisplayName(): string | null {
  try {
    localStorage.removeItem(NAME_KEY);
  } catch {
    // 存储不可用时没有旧昵称可删。
  }
  try {
    const value = sessionStorage.getItem(NAME_KEY)?.trim();
    return value ? value : null;
  } catch {
    return null;
  }
}

export function saveDisplayName(name: string) {
  try {
    sessionStorage.setItem(NAME_KEY, name.trim());
  } catch {
    // 存不下时只在页面内存里用这次填的名字。
  }
}

/** 这台浏览器在群成员表里的随机 ID。不是账号，清掉浏览器数据就换一个。 */
export function readMemberId(): string {
  try {
    const saved = localStorage.getItem(MEMBER_KEY);
    if (saved && /^[A-Za-z0-9_-]{8,80}$/.test(saved)) return saved;
    const fresh = crypto.randomUUID();
    localStorage.setItem(MEMBER_KEY, fresh);
    return fresh;
  } catch {
    return crypto.randomUUID();
  }
}

export function loadMessages(groupId: string): ChatMessage[] {
  try {
    const raw = localStorage.getItem(historyKey(groupId));
    if (!raw) return [];
    return normalizeStored(JSON.parse(raw) as unknown);
  } catch {
    return [];
  }
}

export function saveMessages(groupId: string, messages: ChatMessage[]) {
  localStorage.setItem(historyKey(groupId), JSON.stringify(messages));
}

export function readGroupCookie(): string | null {
  return readCodeFromCookie(document.cookie);
}

export function writeGroupCookie(code: string) {
  document.cookie = `${GROUP_COOKIE}=${encodeURIComponent(code)}; Path=/; Max-Age=31536000; SameSite=Lax`;
}

export function clearGroupCookie() {
  document.cookie = `${GROUP_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
}

export function readCursor(groupId: string): number | null {
  try {
    const value = localStorage.getItem(cursorKey(groupId));
    if (value == null || value === "") return null;
    const seq = Number(value);
    return Number.isInteger(seq) && seq >= 0 ? seq : null;
  } catch {
    return null;
  }
}

export function saveCursor(groupId: string, seq: number) {
  localStorage.setItem(cursorKey(groupId), String(seq));
}

export function readOwnIds(groupId: string): string[] {
  try {
    const raw = localStorage.getItem(ownKey(groupId));
    if (!raw) return [];
    const data = JSON.parse(raw) as unknown;
    return Array.isArray(data) ? data.filter((item) => typeof item === "string") : [];
  } catch {
    return [];
  }
}

export function addOwnId(groupId: string, id: string) {
  const ids = readOwnIds(groupId);
  if (!ids.includes(id)) {
    localStorage.setItem(ownKey(groupId), JSON.stringify([...ids, id]));
  }
}

export function readClearEpoch(groupId: string): number | null {
  try {
    const value = localStorage.getItem(epochKey(groupId));
    if (value == null || value === "") return null;
    const epoch = Number(value);
    return Number.isInteger(epoch) && epoch >= 0 ? epoch : null;
  } catch {
    return null;
  }
}

export function saveClearEpoch(groupId: string, epoch: number) {
  localStorage.setItem(epochKey(groupId), String(epoch));
}

/**
 * 管理员清空后：本地聊天记录只留 keep（通常为空），接收位置归零，记下新的清空次数。
 * 云端序号不重置，从 0 往后拉只会拿到清空之后的新行；就算以后重置了序号，从 0 拉也对。
 * 留下的记录再拉到时按消息 ID 合并，不会重复。
 * 自己发过的消息 ID 留着，清空后刚发出的那条从云端拉回来时仍认得是自己的。
 */
export function resetAfterClear(groupId: string, epoch: number, keep: ChatMessage[]) {
  saveMessages(groupId, keep);
  saveCursor(groupId, 0);
  saveClearEpoch(groupId, epoch);
}
