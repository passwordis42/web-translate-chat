"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import {
  COPY,
  GROUP_NAMES,
  OPTION_LABEL,
  emojiName,
  optionSubtitle,
  phrasesFor,
  reactionLabel,
  translatedLabel,
  type Copy,
} from "@/lib/i18n";
import {
  GROUPS,
  LANGS,
  ADMIN_CODE,
  COMMON_EMOJI,
  QUICK_REACTIONS,
  applyReactionToggle,
  applyTranslation,
  clearedSince,
  groupByCode,
  groupById,
  isBlank,
  isCommonEmoji,
  isEmojiOnly,
  chatShellFrame,
  keepAfterClear,
  readCodeEntry,
  showsEmptyState,
  mergeRelayMessages,
  messagesForViewerLanguage,
  shouldRequestTranslation,
  shouldShowUiLanguageModal,
  speakerName,
  wantsThirdDigit,
  type ChatMessage,
  type Lang,
  type Member,
  type RemoteMessage,
} from "@/lib/logic";
import {
  pollDelay,
  openEventStream,
  STREAM_SAFETY_POLL_MS,
  clearAllChats,
  joinGroup,
  leaveGroup,
  markCursor,
  pollMessages,
  postMessage,
  postReaction,
  translateOnServer,
} from "@/lib/relay";
import {
  addOwnId,
  clearGroupCookie,
  loadMessages,
  readClearEpoch,
  readCursor,
  readDisplayName,
  readGroupCookie,
  readMemberId,
  readOwnIds,
  readTrLang,
  readUiLang,
  resetAfterClear,
  saveClearEpoch,
  saveCursor,
  saveDisplayName,
  saveMessages,
  saveTrLang,
  saveUiLang,
  writeGroupCookie,
} from "@/lib/storage";
import {
  exportBrowserHistory,
  type ExportDelivery,
} from "@/lib/export-local";
import { GlobeIcon, LanternIcon, LockIcon, LogoMark } from "./icons";
import { Scenery } from "./scenery";

const HTML_LANG: Record<Lang, string> = {
  zh: "zh-CN",
  ja: "ja",
  en: "en",
};

/**
 * 日文群名里的「一」在手写字体里和长音「ー」长得一样，「グループ一に入る」会被读成「グループーに入る」。
 * 所以日文标题不带群名，群名和编号单独显示在标题上方。
 */
function enterHeading(lang: Lang, name: string) {
  if (lang === "en") return `Enter ${name}`;
  if (lang === "ja") return "グループに入る";
  return `进入${name}`;
}

function groupName(lang: Lang, id: string) {
  const index = GROUPS.findIndex((group) => group.id === id);
  return index >= 0 ? GROUP_NAMES[lang][index] : "";
}

function Phrased({ lang, field, text }: { lang: Lang; field: keyof Copy; text: string }) {
  const phrases = phrasesFor(lang, field);
  if (!phrases) return <>{text}</>;
  return (
    <>
      {phrases.map((phrase, index) => (
        <span key={index} className="phrase">
          {phrase}
        </span>
      ))}
    </>
  );
}

function initialOf(name: string) {
  return (Array.from(name.trim())[0] ?? "?").toUpperCase();
}

function toneOf(name: string) {
  let sum = 0;
  for (const char of name) sum = (sum * 31 + (char.codePointAt(0) ?? 0)) % 997;
  return sum % 5;
}

function dayKey(stamp: number) {
  const date = new Date(stamp);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function clock(stamp: number, lang: Lang) {
  return new Date(stamp).toLocaleTimeString(HTML_LANG[lang], {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function dayLabel(stamp: number, lang: Lang, today: string) {
  const date = new Date(stamp);
  const now = new Date();
  const same =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (same) return today;
  return date.toLocaleDateString(HTML_LANG[lang], {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function exportStatus(result: ExportDelivery): string {
  switch (result.kind) {
    case "shared":
      return "已打开分享，可以存储到文件。Shared.";
    case "cancelled":
      return "已取消。Cancelled.";
    case "downloaded":
      return result.copied
        ? "已下载。若手机没有保存文件，内容也已复制，可粘贴到备忘录。Downloaded and copied."
        : "已下载。Downloaded.";
    case "copied":
      return "已复制，粘贴到备忘录即可保存。Copied.";
    case "failed":
      return "没能导出。请再试一次。Could not export.";
  }
}

/** 临时测试入口。不选界面语言、不进群也能点。只读本地记录。 */
function LocalExportButton() {
  const [status, setStatus] = useState("");
  const busy = useRef(false);
  async function onExport() {
    if (busy.current) return;
    busy.current = true;
    try {
      setStatus(exportStatus(await exportBrowserHistory()));
    } catch {
      setStatus("没能导出。请再试一次。Could not export.");
    } finally {
      busy.current = false;
    }
  }
  return (
    <div className="export-slot">
      <button
        type="button"
        className="export-local"
        data-testid="export-local"
        aria-label="导出这台浏览器里的聊天记录，不删除也不改写。Export local history"
        onClick={() => void onExport()}
      >
        导出本机记录
      </button>
      <p className="export-local-status" role="status" data-testid="export-local-status">
        {status || "只读导出，不改、不删本机记录。Read only."}
      </p>
    </div>
  );
}

function MemberFaces({ members, me }: { members: Member[]; me: string }) {
  return (
    <ul className="member-list">
      {members.map((member, index) => (
        <li
          key={`${member.name}-${index}`}
          className={member.you ? "member is-you" : "member"}
          data-testid="member"
        >
          <span className={`member-face tone-${toneOf(member.name)}`} aria-hidden="true">
            {initialOf(member.name)}
          </span>
          <span className="member-name">{member.name}</span>
          {member.you ? <span className="member-you">{me}</span> : null}
        </li>
      ))}
    </ul>
  );
}

function useDialogFocus<T extends HTMLElement>(open: boolean) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!open) return;
    const root = ref.current;
    if (!root) return;
    const items = () =>
      Array.from(
        root.querySelectorAll<HTMLElement>("button, input, [href], [tabindex]:not([tabindex='-1'])"),
      ).filter((node) => !node.hasAttribute("disabled"));
    const preferred = root.querySelector<HTMLElement>("[data-autofocus]");
    (preferred ?? items()[0])?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Tab") return;
      const list = items();
      if (list.length === 0) return;
      const first = list[0];
      const last = list[list.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  return ref;
}

export default function TranslateChat() {
  const [ready, setReady] = useState(false);
  const [uiLang, setUiLang] = useState<Lang>("zh");
  const [uiOpen, setUiOpen] = useState(shouldShowUiLanguageModal());
  // 第一次界面语言弹窗还在时不拉取、不翻译，避免一打开就把本机记录写回去。
  const [holdInitialSync, setHoldInitialSync] = useState(true);
  const [trLang, setTrLang] = useState<Lang | null>(null);
  const [draftTr, setDraftTr] = useState<Lang>("zh");
  const [trOpen, setTrOpen] = useState(false);
  const [screen, setScreen] = useState<"list" | "code" | "chat" | "admin">("list");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [codeFor, setCodeFor] = useState<string | null>(null);
  const [digits, setDigits] = useState<[string, string, string]>(["", "", ""]);
  const [adminConfirm, setAdminConfirm] = useState(false);
  const [adminState, setAdminState] = useState<"idle" | "clearing" | "done" | "failed" | "unsupported">("idle");
  const [remember, setRemember] = useState(true);
  const [codeError, setCodeError] = useState("");
  const [byGroup, setByGroup] = useState<Record<string, ChatMessage[]>>({});
  const [draft, setDraft] = useState("");
  const [displayName, setDisplayName] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState("");
  const [nameOpen, setNameOpen] = useState(false);
  const [nameMode, setNameMode] = useState<"first" | "reset">("first");
  const [nameError, setNameError] = useState("");
  const [membersByGroup, setMembersByGroup] = useState<Record<string, Member[] | null>>({});
  const gatePassed = useRef(false);
  const nameRef = useRef<string | null>(null);
  const joinedKeys = useRef(new Set<string>());
  const noticeIds = useRef(new Map<string, string>());
  const joinInflight = useRef(false);
  const joinUnsupported = useRef(false);
  const pullNow = useRef<(() => void) | null>(null);
  const streamUnsupported = useRef(false);
  const [receiveMode, setReceiveMode] = useState<"push" | "poll">("poll");
  const nameConfirmed = useRef(false);
  const secondDigit = useRef<HTMLInputElement>(null);
  const thirdDigit = useRef<HTMLInputElement>(null);
  const rejoinGroups = useRef(new Set<string>());
  const composing = useRef(false);
  const scroller = useRef<HTMLDivElement>(null);
  const draftRef = useRef<HTMLInputElement>(null);
  const caretRef = useRef({ start: 0, end: 0 });
  const fineHover = useRef(false);
  const reactionEpoch = useRef(new Map<string, number>());
  const [narrow, setNarrow] = useState(false);
  const [membersOpen, setMembersOpen] = useState(false);
  const [picker, setPicker] = useState<null | { mode: "insert" } | { mode: "react"; messageId: string }>(null);
  const [quickFor, setQuickFor] = useState<string | null>(null);
  const [quickPinned, setQuickPinned] = useState(false);
  const messagesRef = useRef<ChatMessage[]>([]);
  const inflight = useRef(new Set<string>());
  const uiDialog = useDialogFocus<HTMLDivElement>(uiOpen);
  const trDialog = useDialogFocus<HTMLDivElement>(trOpen);
  const nameDialog = useDialogFocus<HTMLFormElement>(nameOpen);
  const clearDialog = useDialogFocus<HTMLDivElement>(adminConfirm);
  const showThird = wantsThirdDigit(digits[0] + digits[1]) || digits[2] !== "";

  useEffect(() => {
    if (showThird) thirdDigit.current?.focus();
  }, [showThird]);

  useEffect(() => {
    const savedUi = readUiLang();
    if (savedUi) setUiLang(savedUi);
    const savedTr = readTrLang();
    setTrLang(savedTr);
    setDisplayName(readDisplayName());
    const code = readGroupCookie();
    const group = code ? groupByCode(code) : null;
    if (group) {
      setActiveId(group.id);
      setScreen("chat");
      setByGroup((prev) => ({ ...prev, [group.id]: prev[group.id] ?? loadMessages(group.id) }));
    }
    setUiOpen(true);
    setReady(true);
  }, []);

  useEffect(() => {
    document.documentElement.lang = HTML_LANG[uiLang];
    document.title = COPY[uiLang].appName;
  }, [uiLang]);

  const messages = useMemo(
    () => (activeId ? (byGroup[activeId] ?? []) : []),
    [activeId, byGroup],
  );
  messagesRef.current = messages;
  const members = activeId ? (membersByGroup[activeId] ?? null) : null;
  const empty = showsEmptyState(messages, members);

  // 滚到最新一条。字体晚到、反应行变高时，如果当时贴着底部，就继续贴着底部。
  useLayoutEffect(() => {
    const node = scroller.current;
    if (!node) return;
    let stick = true;
    const pin = () => {
      if (!stick) return;
      node.scrollTop = node.scrollHeight;
    };
    const onScroll = () => {
      stick = node.scrollHeight - node.scrollTop - node.clientHeight < 80;
    };
    pin();
    const observer = new ResizeObserver(pin);
    for (const child of node.children) observer.observe(child);
    node.addEventListener("scroll", onScroll);
    void document.fonts?.ready.then(pin);
    return () => {
      observer.disconnect();
      node.removeEventListener("scroll", onScroll);
    };
  }, [messages, screen, trOpen]);

  useEffect(() => {
    const narrowQuery = window.matchMedia("(max-width: 899px)");
    const hoverQuery = window.matchMedia("(hover: hover) and (pointer: fine)");
    const sync = () => {
      setNarrow(narrowQuery.matches);
      fineHover.current = hoverQuery.matches;
    };
    sync();
    narrowQuery.addEventListener("change", sync);
    hoverQuery.addEventListener("change", sync);
    return () => {
      narrowQuery.removeEventListener("change", sync);
      hoverQuery.removeEventListener("change", sync);
    };
  }, []);

  useEffect(() => {
    if (!picker && !quickFor) return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest(".picker-pop, .picker-sheet, .emoji-btn, .quickbar, .reactions")) return;
      setPicker(null);
      setQuickFor(null);
      setQuickPinned(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setPicker(null);
      setQuickFor(null);
      setQuickPinned(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [picker, quickFor]);

  // 聊天壳每帧贴住可视区域：上沿是顶栏，下沿是键盘。输入行在壳底，所以贴着键盘，
  // 不再按估算的键盘高度单独平移（那个估算在内置浏览器里会把输入行甩到顶上或甩出屏幕）。
  useEffect(() => {
    if (screen !== "chat") return;
    const root = document.documentElement;
    const viewport = window.visualViewport;
    let frame = 0;
    let shellHeight = 0;
    const sync = () => {
      const height = viewport ? viewport.height : window.innerHeight;
      const offsetTop = viewport ? viewport.offsetTop : 0;
      const node = scroller.current;
      const atBottom = node ? node.scrollHeight - node.scrollTop - node.clientHeight < 80 : false;
      const next = chatShellFrame(window.innerHeight, height, offsetTop, shellHeight);
      shellHeight = next.height;
      root.style.setProperty("--vv-top", `${next.top}px`);
      root.style.setProperty("--vv-h", `${next.height}px`);
      root.dataset.keyboard = next.keyboardOpen ? "open" : "closed";
      // 键盘打开时顶栏只留退出和群名，成员浮层一起收掉。高度计算仍走原来的壳，不另平移输入行。
      if (next.keyboardOpen) setMembersOpen(false);
      if (window.scrollY !== 0) window.scrollTo(0, 0);
      if (atBottom && node) node.scrollTop = node.scrollHeight;
    };
    const onViewport = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(sync);
    };
    sync();
    viewport?.addEventListener("resize", onViewport);
    viewport?.addEventListener("scroll", onViewport);
    window.addEventListener("resize", onViewport);
    return () => {
      cancelAnimationFrame(frame);
      viewport?.removeEventListener("resize", onViewport);
      viewport?.removeEventListener("scroll", onViewport);
      window.removeEventListener("resize", onViewport);
      root.style.removeProperty("--vv-h");
      root.style.removeProperty("--vv-top");
      delete root.dataset.keyboard;
    };
  }, [screen]);

  useEffect(() => {
    setMembersOpen(false);
  }, [activeId, screen]);

  useEffect(() => {
    if (!membersOpen) return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest(".members-slot")) return;
      setMembersOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setMembersOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [membersOpen]);

  const pendingKey = messages
    .filter((message) => shouldRequestTranslation(message) && message.targetLang === trLang)
    .map((message) => `${message.id}:${message.targetLang}`)
    .join(",");

  useEffect(() => {
    if (holdInitialSync) return;
    if (screen !== "chat" || !activeId || !trLang || !pendingKey) return;
    for (const message of messagesRef.current) {
      if (shouldRequestTranslation(message) && message.targetLang === trLang) {
        void runTranslate(activeId, message);
      }
    }
    // runTranslate is stable enough for this list of pending ids.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [holdInitialSync, pendingKey, screen, activeId, trLang]);

  useEffect(() => {
    if (holdInitialSync) return;
    if (screen !== "chat" || !activeId || !trLang) return;
    const group = groupById(activeId);
    if (!group) return;
    const currentGroup = group;
    const targetLang = trLang;
    let stopped = false;
    let timer = 0;
    let closeStream: (() => void) | null = null;
    let streamLive = false;
    let streamReadyOnce = false;
    let streamFailures = 0;
    let streamAfter = 0;
    let reconnectTimer = 0;

    const memberId = readMemberId();

    function mergeIncoming(incoming: RemoteMessage[]) {
      if (incoming.length === 0) return;
      const own = new Set(readOwnIds(currentGroup.id));
      // 接收位置马上记下，不等 React 渲染：紧接着重开的推送流要从这里接着收。
      const top = incoming.reduce((max, item) => Math.max(max, item.seq), incoming[0].seq);
      const known = readCursor(currentGroup.id);
      if (known != null && top > known) saveCursor(currentGroup.id, top);
      setByGroup((prev) => {
        const merged = mergeRelayMessages(prev[currentGroup.id] ?? [], incoming, own, targetLang);
        saveMessages(currentGroup.id, merged.messages);
        return { ...prev, [currentGroup.id]: merged.messages };
      });
    }

    // 进群提示由云函数写进消息表，和普通消息走同一个序号，所以要在记下接收位置之后再报到。
    async function join() {
      const name = nameRef.current;
      if (!name || joinUnsupported.current || joinInflight.current) return;
      const key = `${currentGroup.id}:${name}`;
      if (joinedKeys.current.has(key)) return;
      let noticeId = noticeIds.current.get(key);
      if (!noticeId) {
        noticeId = crypto.randomUUID();
        noticeIds.current.set(key, noticeId);
      }
      const rejoin = rejoinGroups.current.has(currentGroup.id);
      joinInflight.current = true;
      try {
        const result = await joinGroup(currentGroup.code, memberId, name, noticeId, rejoin);
        if (!result.ok) {
          if (result.unsupported) joinUnsupported.current = true;
          return;
        }
        joinedKeys.current.add(key);
        rejoinGroups.current.delete(currentGroup.id);
        if (stopped) return;
        setMembersByGroup((prev) => ({ ...prev, [currentGroup.id]: result.members }));
        const notice = result.notice;
        if (notice) {
          setByGroup((prev) => {
            const merged = mergeRelayMessages(prev[currentGroup.id] ?? [], [notice], new Set(), targetLang);
            saveMessages(currentGroup.id, merged.messages);
            return { ...prev, [currentGroup.id]: merged.messages };
          });
        }
      } finally {
        joinInflight.current = false;
      }
    }

    async function pull() {
      if (stopped || document.visibilityState !== "visible") return;
      let cursor = readCursor(currentGroup.id);
      if (cursor == null) {
        const marked = await markCursor(currentGroup.code);
        if (stopped || !marked.ok) return;
        if (readCursor(currentGroup.id) == null) {
          saveCursor(currentGroup.id, marked.seq);
          if (marked.clearEpoch != null) {
            // 没有接收位置却有本地记录（清空功能上线前留下的），也按清空时间去掉旧的。
            if (readClearEpoch(currentGroup.id) == null && marked.clearEpoch > 0) {
              const kept = keepAfterClear(loadMessages(currentGroup.id), marked.clearedAt);
              saveMessages(currentGroup.id, kept);
              setByGroup((prev) => ({ ...prev, [currentGroup.id]: kept }));
            }
            saveClearEpoch(currentGroup.id, marked.clearEpoch);
          }
        }
        cursor = readCursor(currentGroup.id);
        if (cursor == null) return;
      }
      const knownEpoch = readClearEpoch(currentGroup.id);
      await join();
      if (stopped || document.visibilityState !== "visible") return;
      const page = await pollMessages(currentGroup.code, cursor, targetLang, memberId);
      if (stopped || !page.ok) return;
      // 同时在跑的另一次拉取已经按清空重置过，这一页是按旧位置拉的，丢掉。
      if (readClearEpoch(currentGroup.id) !== knownEpoch) return;
      if (page.clearEpoch != null && clearedSince(knownEpoch, page.clearEpoch)) {
        // 记过清空次数的，整群清掉；没记过的（清空功能上线前打开过），按清空时间只去掉之前的记录。
        const kept =
          knownEpoch == null ? keepAfterClear(messagesRef.current, page.clearedAt) : [];
        resetAfterClear(currentGroup.id, page.clearEpoch, kept);
        for (const key of [...joinedKeys.current]) {
          if (key.startsWith(`${currentGroup.id}:`)) {
            joinedKeys.current.delete(key);
            noticeIds.current.delete(key);
          }
        }
        rejoinGroups.current.add(currentGroup.id);
        setByGroup((prev) => ({ ...prev, [currentGroup.id]: kept }));
        setMembersByGroup((prev) => ({ ...prev, [currentGroup.id]: page.members }));
        stopStream();
        loop();
        void pull();
        return;
      }
      if (page.clearEpoch != null && knownEpoch == null) saveClearEpoch(currentGroup.id, page.clearEpoch);
      if (page.members) {
        const members = page.members;
        setMembersByGroup((prev) => ({ ...prev, [currentGroup.id]: members }));
      }
      mergeIncoming(page.messages);
    }

    function stopStream() {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = 0;
      closeStream?.();
      closeStream = null;
      streamLive = false;
      setReceiveMode("poll");
    }

    // 推送流：对方一发，原文马上到；译文照旧另外请求。流按时收尾（bye）时保持“在线”状态直接重连；
    // 出错才退回每 500 毫秒轮询，并在重连前补拉一次。云函数没有 /events（旧版本）就一直用轮询。
    function openStream() {
      if (stopped || streamUnsupported.current || closeStream || reconnectTimer) return;
      if (document.visibilityState !== "visible" || typeof EventSource === "undefined") return;
      const cursor = readCursor(currentGroup.id);
      if (cursor == null) return;
      streamAfter = Math.max(streamAfter, cursor);
      closeStream = openEventStream(currentGroup.code, streamAfter, targetLang, memberId, {
        onReady() {
          streamReadyOnce = true;
          streamFailures = 0;
          if (!streamLive) {
            streamLive = true;
            setReceiveMode("push");
            loop();
          }
        },
        onMessages(incoming) {
          for (const message of incoming) streamAfter = Math.max(streamAfter, message.seq);
          mergeIncoming(incoming);
        },
        onReactions(messageId, reactions) {
          setByGroup((prev) => {
            const list = prev[currentGroup.id] ?? [];
            const current = list.find((item) => item.id === messageId);
            if (!current || JSON.stringify(current.reactions ?? []) === JSON.stringify(reactions)) return prev;
            const updated = list.map((item) => (item.id === messageId ? { ...item, reactions } : item));
            saveMessages(currentGroup.id, updated);
            return { ...prev, [currentGroup.id]: updated };
          });
        },
        onState(state) {
          if (state.members) {
            const members = state.members;
            setMembersByGroup((prev) => ({ ...prev, [currentGroup.id]: members }));
          }
          if (state.clearEpoch != null && clearedSince(readClearEpoch(currentGroup.id), state.clearEpoch)) {
            stopStream();
            streamAfter = 0;
            loop();
            void pull();
          }
        },
        onBye() {
          closeStream = null;
          openStream();
        },
        onError() {
          closeStream = null;
          streamLive = false;
          setReceiveMode("poll");
          streamFailures += 1;
          if (!streamReadyOnce && streamFailures >= 3) streamUnsupported.current = true;
          loop();
          if (stopped || streamUnsupported.current) return;
          void pull();
          reconnectTimer = window.setTimeout(() => {
            reconnectTimer = 0;
            openStream();
          }, Math.min(500 * 2 ** (streamFailures - 1), 5000));
        },
      });
    }

    const kick = () => {
      void pull().then(openStream);
    };
    pullNow.current = kick;
    kick();
    function loop() {
      window.clearTimeout(timer);
      const visibleDelay = pollDelay(document.visibilityState);
      if (visibleDelay == null) return;
      const delay = streamLive ? STREAM_SAFETY_POLL_MS : visibleDelay;
      timer = window.setTimeout(async () => {
        await pull();
        if (stopped) return;
        openStream();
        loop();
      }, delay);
    }
    loop();
    const onVisible = () => {
      if (document.visibilityState === "visible") kick();
      else stopStream();
      loop();
    };
    window.addEventListener("online", kick);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      if (pullNow.current === kick) pullNow.current = null;
      window.clearTimeout(timer);
      stopStream();
      window.removeEventListener("online", kick);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [holdInitialSync, screen, activeId, trLang]);

  /** 先选界面语言，这个标签页还没有昵称就接着问一次，之后才回到记住的群或停在选群页。 */
  function confirmUi() {
    saveUiLang(uiLang);
    setHoldInitialSync(false);
    setUiOpen(false);
    if (gatePassed.current) return;
    gatePassed.current = true;
    const name = readDisplayName() ?? displayName;
    if (!name) {
      openNameStep("first");
      return;
    }
    resumeRememberedGroup(name);
  }

  function resumeRememberedGroup(name: string) {
    const code = readGroupCookie();
    const group = code ? groupByCode(code) : null;
    if (group) enterGroup(group.id, !readTrLang(), name);
  }

  function openNameStep(mode: "first" | "reset") {
    setNameMode(mode);
    setNameDraft(mode === "reset" ? (displayName ?? "") : "");
    setNameError("");
    setNameOpen(true);
  }

  function retargetChat(groupId: string, lang: Lang) {
    setByGroup((prev) => {
      const list = messagesForViewerLanguage(prev[groupId] ?? [], lang);
      saveMessages(groupId, list);
      return { ...prev, [groupId]: list };
    });
  }

  function enterGroup(id: string, askTr: boolean, knownName?: string) {
    const name = knownName ?? readDisplayName() ?? displayName;
    nameRef.current = name;
    nameConfirmed.current = Boolean(name);
    setActiveId(id);
    setCodeFor(null);
    setScreen("chat");
    setByGroup((prev) => ({ ...prev, [id]: prev[id] ?? loadMessages(id) }));
    if (askTr) {
      setDraftTr(readTrLang() ?? "zh");
      setNameOpen(false);
      setTrOpen(true);
      return;
    }
    const lang = readTrLang();
    if (lang) retargetChat(id, lang);
    if (!name) openNameStep("first");
  }

  function confirmTr() {
    const next = draftTr;
    setTrLang(next);
    saveTrLang(next);
    setTrOpen(false);
    if (activeId) retargetChat(activeId, next);
    if (!nameConfirmed.current) openNameStep("first");
  }

  function confirmName() {
    if (isBlank(nameDraft)) {
      setNameError(COPY[uiLang].nameEmpty);
      return;
    }
    const name = nameDraft.trim();
    saveDisplayName(name);
    setDisplayName(name);
    setNameError("");
    setNameOpen(false);
    if (screen === "chat") {
      nameRef.current = name;
      nameConfirmed.current = true;
      pullNow.current?.();
      return;
    }
    if (nameMode === "first") resumeRememberedGroup(name);
  }

  /**
   * 退出：回到五个群的选群页，从成员表删掉自己，并忘掉记住的群码，下次要重新输码。
   * 这个标签页的昵称留着，再进群不用重填。本地聊天记录和接收位置都留着；
   * 成员 ID 是这台浏览器在所有群共用的，不跟群走，也留着。
   */
  function leaveChat() {
    if (!activeId) return;
    const id = activeId;
    const group = groupById(id);
    nameRef.current = null;
    nameConfirmed.current = false;
    for (const key of [...joinedKeys.current]) {
      if (key.startsWith(`${id}:`)) {
        joinedKeys.current.delete(key);
        noticeIds.current.delete(key);
      }
    }
    rejoinGroups.current.delete(id);
    setMembersByGroup((prev) => ({ ...prev, [id]: null }));
    clearGroupCookie();
    setNameOpen(false);
    setTrOpen(false);
    setMembersOpen(false);
    if (group) void leaveGroup(group.code, readMemberId());
    setCodeFor(null);
    setDigits(["", "", ""]);
    setCodeError("");
    setScreen("list");
  }

  function openCode(id: string) {
    setCodeFor(id);
    setDigits(["", "", ""]);
    setCodeError("");
    setRemember(true);
    setScreen("code");
  }

  function submitCode() {
    if (!codeFor) return;
    const typed = digits.join("");
    const verdict = readCodeEntry(codeFor, typed);
    const copy = COPY[uiLang];
    if (verdict === "admin") {
      setCodeFor(null);
      setDigits(["", "", ""]);
      setCodeError("");
      setAdminConfirm(false);
      setAdminState("idle");
      setScreen("admin");
      return;
    }
    if (verdict === "short") {
      setCodeError(copy.codeShort);
      return;
    }
    if (verdict === "wrong") {
      setCodeError(copy.codeWrong);
      return;
    }
    if (remember) writeGroupCookie(typed);
    else clearGroupCookie();
    enterGroup(codeFor, !readTrLang());
  }

  function updateMessage(groupId: string, id: string, next: ChatMessage) {
    setByGroup((prev) => {
      const list = prev[groupId] ?? [];
      const updated = list.map((item) => (item.id === id ? next : item));
      saveMessages(groupId, updated);
      return { ...prev, [groupId]: updated };
    });
  }

  async function runTranslate(groupId: string, message: ChatMessage) {
    const group = groupById(groupId);
    if (!group || message.mine || message.delivery !== "sent") return;
    const key = `${message.id}:${message.targetLang}`;
    if (inflight.current.has(key)) return;
    inflight.current.add(key);
    try {
      const result = await translateOnServer(group.code, message.id, message.targetLang);
      const latest = messagesRef.current.find((item) => item.id === message.id) ?? message;
      const remote = result.ok ? result.message.translation : null;
      const applied =
        remote && remote.status === "ok" && remote.text
          ? applyTranslation(latest, {
              ok: true,
              sourceLang: remote.sourceLang,
              translation: remote.text,
              sameLanguage: remote.sameLanguage,
            })
          : applyTranslation(latest, { ok: false });
      updateMessage(groupId, message.id, { ...applied, delivery: "sent", seq: latest.seq });
    } finally {
      inflight.current.delete(key);
    }
  }

  async function deliver(groupId: string, message: ChatMessage) {
    const group = groupById(groupId);
    if (!group) return;
    const sent = await postMessage(group.code, message.id, message.text, message.authorName);
    if (!sent.ok) {
      updateMessage(groupId, message.id, { ...message, delivery: "send_failed" });
      return;
    }
    const saved: ChatMessage = {
      ...message,
      delivery: "sent",
      seq: sent.seq,
      createdAt: Number.isNaN(Date.parse(sent.createdAt)) ? message.createdAt : Date.parse(sent.createdAt),
      status: "ok",
      translation: null,
      sameLanguage: false,
    };
    updateMessage(groupId, message.id, saved);
  }

  function rememberCaret(node: HTMLInputElement | null) {
    if (!node) return;
    caretRef.current = {
      start: node.selectionStart ?? node.value.length,
      end: node.selectionEnd ?? node.value.length,
    };
  }

  function closePanels() {
    setPicker(null);
    setQuickFor(null);
    setQuickPinned(false);
  }

  function openInsertPicker() {
    if (picker?.mode === "insert") {
      setPicker(null);
      return;
    }
    if (narrow) draftRef.current?.blur();
    setQuickFor(null);
    setQuickPinned(false);
    setPicker({ mode: "insert" });
  }

  function insertEmoji(emoji: string) {
    if (!isCommonEmoji(emoji)) return;
    const value = draft;
    const start = Math.min(caretRef.current.start, value.length);
    const end = Math.min(caretRef.current.end, value.length);
    const next = value.slice(0, start) + emoji + value.slice(end);
    const pos = start + emoji.length;
    caretRef.current = { start: pos, end: pos };
    setDraft(next);
    if (narrow) return;
    requestAnimationFrame(() => {
      const node = draftRef.current;
      if (!node) return;
      node.focus();
      node.setSelectionRange(pos, pos);
    });
  }

  function openQuick(messageId: string, pinned: boolean) {
    setQuickFor(messageId);
    setQuickPinned(pinned);
  }

  function toggleQuick(messageId: string) {
    if (quickFor === messageId && quickPinned) {
      setQuickFor(null);
      setQuickPinned(false);
      return;
    }
    openQuick(messageId, true);
  }

  function openReactionPicker(messageId: string) {
    if (narrow) draftRef.current?.blur();
    setQuickFor(null);
    setQuickPinned(false);
    setPicker({ mode: "react", messageId });
  }

  function toggleReaction(messageId: string, emoji: string) {
    if (!activeId || !isCommonEmoji(emoji)) return;
    const group = groupById(activeId);
    const current = messagesRef.current.find((item) => item.id === messageId);
    if (!group || !current || current.kind !== "text" || current.delivery !== "sent") return;
    const before = current.reactions ?? [];
    const next = applyReactionToggle(before, emoji);
    const groupId = activeId;
    const epoch = (reactionEpoch.current.get(messageId) ?? 0) + 1;
    reactionEpoch.current.set(messageId, epoch);
    updateMessage(groupId, messageId, { ...current, reactions: next });
    void postReaction(group.code, messageId, emoji, readMemberId()).then((result) => {
      if (reactionEpoch.current.get(messageId) !== epoch) return;
      setByGroup((prev) => {
        const list = prev[groupId] ?? [];
        const item = list.find((row) => row.id === messageId);
        if (!item) return prev;
        const reactions = result.ok ? result.reactions : before;
        const updated = list.map((row) => (row.id === messageId ? { ...row, reactions } : row));
        saveMessages(groupId, updated);
        return { ...prev, [groupId]: updated };
      });
    });
  }

  function holdForQuick(event: ReactPointerEvent<HTMLElement>, message: ChatMessage) {
    if (event.pointerType === "mouse" || message.kind !== "text" || message.delivery !== "sent") return;
    const target = event.target;
    if (target instanceof Element && target.closest("button")) return;
    const startX = event.clientX;
    const startY = event.clientY;
    const messageId = message.id;
    const timer = window.setTimeout(() => openQuick(messageId, true), 480);
    const node = event.currentTarget;
    const clear = () => {
      window.clearTimeout(timer);
      node.removeEventListener("pointermove", move);
    };
    const move = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 8) clear();
    };
    node.addEventListener("pointerup", clear, { once: true });
    node.addEventListener("pointercancel", clear, { once: true });
    node.addEventListener("pointermove", move);
  }

  function send() {
    if (!activeId || !trLang || !displayName || isBlank(draft) || composing.current) return;
    closePanels();
    const message: ChatMessage = {
      id: crypto.randomUUID(),
      kind: "text",
      mine: true,
      text: draft.trim(),
      sourceLang: "unknown",
      translation: null,
      targetLang: trLang,
      status: "ok",
      sameLanguage: false,
      createdAt: Date.now(),
      seq: null,
      delivery: "sending",
      authorName: displayName,
    };
    addOwnId(activeId, message.id);
    setByGroup((prev) => {
      const list = [...(prev[activeId] ?? []), message];
      saveMessages(activeId, list);
      return { ...prev, [activeId]: list };
    });
    setDraft("");
    void deliver(activeId, message);
  }

  function retry(message: ChatMessage) {
    if (!activeId || !trLang) return;
    if (message.mine && message.delivery === "sent") return;
    if (message.delivery !== "sent") {
      const pending: ChatMessage = { ...message, delivery: "sending" };
      updateMessage(activeId, message.id, pending);
      void deliver(activeId, pending);
      return;
    }
    const pending: ChatMessage = {
      ...message,
      status: "pending",
      translation: null,
      sameLanguage: false,
      targetLang: trLang,
      delivery: "sent",
    };
    updateMessage(activeId, message.id, pending);
    void runTranslate(activeId, pending);
  }

  function onDigit(index: 0 | 1 | 2, value: string) {
    const digit = value.replace(/\D/g, "").slice(-1);
    setDigits((prev) => {
      const next: [string, string, string] = [prev[0], prev[1], prev[2]];
      next[index] = digit;
      if (!wantsThirdDigit(next[0] + next[1])) next[2] = "";
      return next;
    });
    setCodeError("");
    if (digit && index === 0) secondDigit.current?.focus();
  }

  function onPaste(event: ClipboardEvent<HTMLInputElement>) {
    const text = event.clipboardData.getData("text").replace(/\D/g, "");
    if (text.length < 2) return;
    event.preventDefault();
    const third = wantsThirdDigit(text.slice(0, 2)) ? (text[2] ?? "") : "";
    setDigits([text[0], text[1], third]);
    setCodeError("");
    if (third) thirdDigit.current?.focus();
    else secondDigit.current?.focus();
  }

  async function runClear() {
    setAdminConfirm(false);
    setAdminState("clearing");
    const result = await clearAllChats(ADMIN_CODE);
    if (result.ok) setAdminState("done");
    else setAdminState(result.reason === "unsupported" ? "unsupported" : "failed");
  }

  if (!ready) return <div className="app" />;

  // 后写进 DOM 的弹窗盖在上面，导出按钮只放在最上面的那一个里，避免被挡住。
  const exportHost = nameOpen ? "name" : adminConfirm ? "clear" : trOpen ? "tr" : uiOpen ? "ui" : "page";
  const copy = COPY[uiLang];
  const sourceName = (lang: ChatMessage["sourceLang"]) =>
    lang === "unknown" ? "" : OPTION_LABEL[lang];
  const reactTarget = picker?.mode === "react" ? messages.find((item) => item.id === picker.messageId) : null;
  const pressedEmoji = new Set((reactTarget?.reactions ?? []).filter((item) => item.me).map((item) => item.emoji));
  const emojiPanel = picker ? (
    <div
      className={narrow ? "picker-sheet is-open" : "picker-pop is-open"}
      role="dialog"
      aria-modal="false"
      aria-labelledby="emoji-panel-title"
      data-testid="emoji-picker"
      data-mode={picker.mode}
    >
      {narrow ? <div className="picker-handle" aria-hidden="true" /> : null}
      <div className="picker-head">
        <h3 id="emoji-panel-title">{copy.emojiTitle}</h3>
        <button type="button" onClick={() => setPicker(null)}>
          {copy.emojiClose}
        </button>
      </div>
      <div className="pick-grid">
        {COMMON_EMOJI.map((emoji) => (
          <button
            key={emoji}
            type="button"
            className={picker.mode === "react" && pressedEmoji.has(emoji) ? "pick-cell is-mine" : "pick-cell"}
            data-testid="emoji-cell"
            aria-label={emojiName(uiLang, emoji)}
            aria-pressed={picker.mode === "react" ? pressedEmoji.has(emoji) : undefined}
            onClick={() => {
              if (picker.mode === "insert") insertEmoji(emoji);
              else toggleReaction(picker.messageId, emoji);
            }}
          >
            {emoji}
          </button>
        ))}
      </div>
      <p className="picker-foot">{copy.emojiNote}</p>
    </div>
  ) : null;

  return (
    <div className="app" data-screen={screen}>
      <Scenery />
      <header className={screen === "chat" && activeId ? "topbar thread-head" : "topbar"}>
        {screen === "chat" && activeId ? (
          <>
            <h1 className="presence">
              {narrow ? (
                <button type="button" className="back-link mobile-back" data-testid="leave" onClick={leaveChat}><Phrased lang={uiLang} field="leave" text={copy.leave} /></button>
              ) : null}
              <span className="presence-name">{groupName(uiLang, activeId)}</span>
            </h1>
            {narrow && members && members.length > 0 ? (
              <div className="members-slot" data-testid="members">
                <button
                  type="button"
                  className="members-chip"
                  data-testid="members-toggle"
                  aria-expanded={membersOpen}
                  aria-controls="member-pop"
                  onClick={() => setMembersOpen((open) => !open)}
                >
                  <span>{copy.membersShort}</span>
                  <b>{members.length}</b>
                  <span className="members-caret" aria-hidden="true">
                    {membersOpen ? "▴" : "▾"}
                  </span>
                </button>
                <div
                  id="member-pop"
                  className="members-pop"
                  role="region"
                  aria-label={copy.members}
                  hidden={!membersOpen}
                >
                  <p className="members-pop-title">{copy.members}</p>
                  <MemberFaces members={members} me={copy.me} />
                </div>
              </div>
            ) : null}
            <div className="tr-pill">
              <span>{copy.trLangLabel}</span>
              <strong>{trLang ? OPTION_LABEL[trLang] : "…"}</strong>
              <button
                type="button"
                onClick={() => {
                  setDraftTr(trLang ?? "zh");
                  setTrOpen(true);
                }}
              >
                {copy.change}
              </button>
            </div>
          </>
        ) : (
          <>
            {screen === "admin" ? (
              <button
                type="button"
                className="brand brand-home"
                data-testid="brand-home"
                title={copy.homeHint}
                onClick={() => {
                  setAdminConfirm(false);
                  setScreen("list");
                }}
              >
                <LogoMark />
                <span className="brand-name">{copy.appName}</span>
              </button>
            ) : (
              <div className="brand">
                <LogoMark />
                <span className="brand-name">{copy.appName}</span>
              </div>
            )}
            <div className="top-actions">
              {screen === "list" ? (
                <button
                  type="button"
                  className="name-reset"
                  data-testid="name-reset"
                  onClick={() => openNameStep("reset")}
                >
                  {copy.resetName}
                </button>
              ) : null}
              <button
                type="button"
                className="lang-pill"
                aria-label={`${copy.uiLangPrefix}${OPTION_LABEL[uiLang]}`}
                onClick={() => setUiOpen(true)}
              >
                <GlobeIcon />
                <span className="lang-pill-prefix">{copy.uiLangPrefix}</span>
                <span className="lang-pill-value">{OPTION_LABEL[uiLang]}</span>
              </button>
            </div>
          </>
        )}
      </header>

      <main data-testid={`screen-${screen}`}>
        {screen === "chat" && activeId ? (
          <section className="chat">
            <aside className="rail">
              <button type="button" className="back-link" data-testid="leave-rail" onClick={leaveChat}>
                {copy.leave}
              </button>
              <div className="rail-list">
                {GROUPS.map((group) => {
                  const current = group.id === activeId;
                  return (
                    <button
                      key={group.id}
                      type="button"
                      className={current ? "rail-item is-current" : "rail-item"}
                      onClick={() => {
                        if (!current) openCode(group.id);
                      }}
                    >
                      <span>{groupName(uiLang, group.id)}</span>
                      {current ? null : <LockIcon />}
                    </button>
                  );
                })}
              </div>
              <p className="rail-foot">{copy.localOnly}</p>
            </aside>
            <div className="thread" data-testid="thread" data-receive={receiveMode}>
              {!narrow && members && members.length > 0 ? (
                <div className="members" data-testid="members">
                  <span className="members-label">
                    {copy.members}
                    <b>{members.length}</b>
                  </span>
                  <MemberFaces members={members} me={copy.me} />
                </div>
              ) : null}
              <div className={empty ? "scroller is-empty" : "scroller"} ref={scroller}>
                {messages.map((message, index) => {
                    const showDay = index === 0 || dayKey(message.createdAt) !== dayKey(messages[index - 1].createdAt);
                    const day = showDay ? (
                      <div className="day-label">{dayLabel(message.createdAt, uiLang, copy.today)}</div>
                    ) : null;
                    if (message.kind === "join") {
                      return (
                        <div key={message.id}>
                          {day}
                          <div className="join-note" data-testid="join-note">
                            <LanternIcon />
                            <span>{copy.joinedNote(message.authorName || message.text)}</span>
                            <time dateTime={new Date(message.createdAt).toISOString()}>
                              {clock(message.createdAt, uiLang)}
                            </time>
                          </div>
                        </div>
                      );
                    }
                    const emojiOnly = isEmojiOnly(message.text);
                    const reactions = message.reactions ?? [];
                    const showQuick = quickFor === message.id && message.delivery === "sent";
                    return (
                      <div key={message.id}>
                        {day}
                        <article
                          className={message.mine ? "msg mine" : "msg"}
                          data-testid="bubble"
                          data-emoji-only={emojiOnly ? "1" : undefined}
                          onMouseEnter={() => {
                            if (!fineHover.current || message.delivery !== "sent") return;
                            if (quickPinned && quickFor !== message.id) return;
                            setQuickFor(message.id);
                          }}
                          onMouseLeave={() => {
                            if (!fineHover.current || quickPinned) return;
                            setQuickFor((current) => (current === message.id ? null : current));
                          }}
                          onPointerDown={(event) => holdForQuick(event, message)}
                          onContextMenu={(event) => {
                            if (narrow) event.preventDefault();
                          }}
                        >
                          <div className="msg-meta">
                            <strong>{speakerName(message, copy.me, copy.other)}</strong>
                            <time dateTime={new Date(message.createdAt).toISOString()}>
                              {clock(message.createdAt, uiLang)}
                            </time>
                          </div>
                          {showQuick ? (
                            <div className="quickbar" role="toolbar" aria-label={copy.reactionsLabel} data-testid="quickbar">
                              {QUICK_REACTIONS.map((emoji) => {
                                const mine = reactions.some((item) => item.emoji === emoji && item.me);
                                return (
                                  <button
                                    key={emoji}
                                    type="button"
                                    className={mine ? "is-mine" : undefined}
                                    data-testid="quick-emoji"
                                    aria-label={emojiName(uiLang, emoji)}
                                    aria-pressed={mine}
                                    onClick={() => toggleReaction(message.id, emoji)}
                                  >
                                    {emoji}
                                  </button>
                                );
                              })}
                              <button
                                type="button"
                                className="more"
                                data-testid="quick-more"
                                onClick={() => openReactionPicker(message.id)}
                              >
                                {copy.emojiMore}
                              </button>
                            </div>
                          ) : null}
                          <div className={emojiOnly ? "bubble emoji-only" : "bubble"}>
                            <div className="bubble-original" data-testid="original">
                              {emojiOnly ? null : (
                                <div className="bubble-label">
                                  {copy.original}
                                  {sourceName(message.sourceLang) ? ` ${sourceName(message.sourceLang)}` : ""}
                                </div>
                              )}
                              <div className="bubble-text">{message.text}</div>
                              {message.mine && (!emojiOnly || message.delivery !== "sent") ? (
                                <div className="delivery" data-testid="delivery">
                                  {message.delivery === "sending"
                                    ? copy.sending
                                    : message.delivery === "send_failed"
                                      ? copy.sendFailed
                                      : copy.sent}
                                </div>
                              ) : null}
                              {message.delivery === "send_failed" ? (
                                <button type="button" className="retry" onClick={() => retry(message)}>
                                  {copy.sendRetry}
                                </button>
                              ) : null}
                            </div>
                            {!emojiOnly && !message.mine && message.delivery === "sent" ? (
                            <div
                              className={
                                message.status === "failed"
                                  ? "bubble-tr is-fail"
                                  : message.status === "pending"
                                    ? "bubble-tr is-pending"
                                    : "bubble-tr"
                              }
                              data-testid="translation"
                            >
                              {message.status === "failed" ? (
                                <>
                                  <div className="bubble-label">{copy.failTitle}</div>
                                  <div className="bubble-text">{copy.failBody}</div>
                                  <button type="button" className="retry" onClick={() => retry(message)}>
                                    {copy.retry}
                                  </button>
                                </>
                              ) : message.status === "pending" ? (
                                <div className="bubble-text">{copy.pending}</div>
                              ) : (
                                <>
                                  <div className="bubble-label">
                                    {translatedLabel(uiLang, message.targetLang, message.sameLanguage)}
                                  </div>
                                  <div className="bubble-text">{message.translation}</div>
                                </>
                              )}
                            </div>
                            ) : null}
                          </div>
                          {message.delivery === "sent" ? (
                            <div className="reactions" role="group" aria-label={copy.reactionsLabel} data-testid="reactions">
                              {reactions.map((reaction) => (
                                <button
                                  key={reaction.emoji}
                                  type="button"
                                  className={reaction.me ? "rx-chip mine" : "rx-chip"}
                                  data-testid="reaction-chip"
                                  aria-pressed={reaction.me}
                                  aria-label={reactionLabel(uiLang, reaction.emoji, reaction.count, reaction.me)}
                                  onClick={() => toggleReaction(message.id, reaction.emoji)}
                                >
                                  <span aria-hidden="true">{reaction.emoji}</span>
                                  <span className="n">{reaction.count}</span>
                                </button>
                              ))}
                              <button
                                type="button"
                                className="rx-add"
                                data-testid="reaction-add"
                                aria-label={copy.reactionAdd}
                                aria-expanded={showQuick}
                                onClick={() => toggleQuick(message.id)}
                              >
                                ＋
                              </button>
                            </div>
                          ) : null}
                        </article>
                      </div>
                    );
                  })}
                {empty ? (
                  <div className="empty" data-testid="empty">
                    <div className="empty-ghost" />
                    <h2 className="empty-title">{copy.emptyTitle}</h2>
                    <p className="empty-body">{copy.emptyBody}</p>
                  </div>
                ) : null}
              </div>
              {narrow && picker ? emojiPanel : null}
              <form
                className="composer"
                onSubmit={(event) => {
                  event.preventDefault();
                  send();
                }}
              >
                {!narrow && picker ? emojiPanel : null}
                <div className="composer-row">
                  <button
                    type="button"
                    className="emoji-btn"
                    data-testid="emoji-button"
                    aria-expanded={picker?.mode === "insert"}
                    aria-label={copy.emojiOpen}
                    onClick={openInsertPicker}
                  >
                    😊
                  </button>
                  <input
                    ref={draftRef}
                    className="draft"
                    data-testid="draft"
                    value={draft}
                    placeholder={copy.placeholder}
                    onChange={(event) => {
                      setDraft(event.target.value);
                      rememberCaret(event.target);
                    }}
                    onSelect={(event) => rememberCaret(event.currentTarget)}
                    onFocus={() => {
                      if (narrow) setPicker(null);
                    }}
                    onCompositionStart={() => {
                      composing.current = true;
                    }}
                    onCompositionEnd={() => {
                      composing.current = false;
                    }}
                  />
                  <button className="send" type="submit" disabled={isBlank(draft)}>
                    {copy.send}
                  </button>
                </div>
                <p className="composer-hint">
                  <Phrased lang={uiLang} field="typingOnly" text={copy.typingOnly} />
                </p>
              </form>
            </div>
          </section>
        ) : (
          <div className="stage">
            <div className={screen === "code" || screen === "admin" ? "home is-split" : "home"}>
              <div className="group-column">
                <h1 className="pick-title">{copy.pickTitle}</h1>
                <p className="pick-lead">{copy.pickLead}</p>
                {exportHost === "page" && screen === "list" ? <LocalExportButton /> : null}
                <div className="group-list">
                  {GROUPS.map((group, index) => {
                    const selected = screen === "code" && codeFor === group.id;
                    return (
                      <button
                        key={group.id}
                        type="button"
                        className={selected ? "group-row is-selected" : "group-row"}
                        onClick={() => openCode(group.id)}
                      >
                        <span className="group-index">{index + 1}</span>
                        <span>
                          <span className="group-name">{groupName(uiLang, group.id)}</span>
                          <span className="group-sub">{copy.preset}</span>
                        </span>
                        <span className="need-code">
                          <LockIcon />
                          {copy.needsCode}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <p className="foot-note">{copy.historyFoot}</p>
              </div>
              {screen === "code" && codeFor ? (
                <form
                  className="code-card"
                  onSubmit={(event) => {
                    event.preventDefault();
                    submitCode();
                  }}
                >
                  <button
                    type="button"
                    className="back-link"
                    onClick={() => {
                      setScreen("list");
                      setCodeFor(null);
                      setCodeError("");
                    }}
                  >
                    {copy.back}
                  </button>
                  {exportHost === "page" ? <LocalExportButton /> : null}
                  {uiLang === "ja" ? (
                    <p className="code-group" data-testid="code-group">
                      <span className="code-group-index" data-group={codeFor}>
                        {GROUPS.findIndex((group) => group.id === codeFor) + 1}
                      </span>
                      {groupName(uiLang, codeFor)}
                    </p>
                  ) : null}
                  <h2 className="code-title">{enterHeading(uiLang, groupName(uiLang, codeFor))}</h2>
                  <p className="code-lead">{copy.codeLead}</p>
                  <label className="code-label">{copy.codeLabel}</label>
                  <div className="code-boxes">
                    <input
                      className="code-box"
                      data-testid="digit-0"
                      inputMode="numeric"
                      autoComplete="off"
                      aria-label={copy.digit0}
                      value={digits[0]}
                      onChange={(event) => onDigit(0, event.target.value)}
                      onPaste={onPaste}
                    />
                    <input
                      ref={secondDigit}
                      className="code-box"
                      data-testid="digit-1"
                      inputMode="numeric"
                      autoComplete="off"
                      aria-label={copy.digit1}
                      value={digits[1]}
                      onChange={(event) => onDigit(1, event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Backspace" && digits[1] === "") {
                          setDigits([digits[0], "", ""]);
                        }
                      }}
                      onPaste={onPaste}
                    />
                    {showThird ? (
                      <input
                        ref={thirdDigit}
                        className="code-box is-extra"
                        data-testid="digit-2"
                        inputMode="numeric"
                        autoComplete="off"
                        aria-label={copy.digit2}
                        value={digits[2]}
                        onChange={(event) => onDigit(2, event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Backspace" && digits[2] === "") secondDigit.current?.focus();
                        }}
                        onPaste={onPaste}
                      />
                    ) : null}
                  </div>
                  {codeError ? (
                    <p className="code-error" role="alert">
                      {codeError}
                    </p>
                  ) : null}
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={remember}
                      onChange={(event) => setRemember(event.target.checked)}
                    />
                    <span>{copy.remember}</span>
                  </label>
                  <button className="enter-btn" type="submit" data-testid="enter-group">
                    {copy.enterGroup}
                  </button>
                  <p className="code-note">{copy.cookieNote}</p>
                </form>
              ) : null}
              {screen === "admin" ? (
                <section className="code-card admin-card" data-testid="admin">
                  <button
                    type="button"
                    className="back-link"
                    data-testid="admin-back"
                    onClick={() => {
                      setAdminConfirm(false);
                      setScreen("list");
                    }}
                  >
                    {copy.back}
                  </button>
                  {exportHost === "page" ? <LocalExportButton /> : null}
                  <h2 className="code-title">{copy.adminTitle}</h2>
                  <p className="code-lead">{copy.adminLead}</p>
                  <button
                    type="button"
                    className="danger-btn"
                    data-testid="admin-clear"
                    disabled={adminState === "clearing"}
                    onClick={() => setAdminConfirm(true)}
                  >
                    {adminState === "clearing" ? copy.adminClearing : copy.adminClear}
                  </button>
                  {adminState === "done" ? (
                    <p className="admin-note is-ok" role="status" data-testid="admin-result">
                      {copy.adminDone}
                    </p>
                  ) : adminState === "failed" || adminState === "unsupported" ? (
                    <p className="admin-note is-fail" role="alert" data-testid="admin-result">
                      {adminState === "unsupported" ? copy.adminUnsupported : copy.adminFailed}
                    </p>
                  ) : null}
                </section>
              ) : null}
            </div>
          </div>
        )}
      </main>

      {uiOpen ? (
        <div className="overlay">
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ui-lang-title"
            ref={uiDialog}
          >
            {exportHost === "ui" ? <LocalExportButton /> : null}
            <h2 id="ui-lang-title" className="tri-title" data-testid="ui-lang-title">
              <span>网页界面语言</span>
              <span className="tri-gap" aria-hidden="true">
                |
              </span>
              <span>表示言語</span>
              <span className="tri-gap" aria-hidden="true">
                |
              </span>
              <span>Interface language</span>
            </h2>
            <div className="lang-row" data-testid="ui-lang-options">
              {LANGS.map((lang) => (
                <button
                  key={lang}
                  type="button"
                  className={lang === uiLang ? "lang-option is-selected" : "lang-option"}
                  aria-pressed={lang === uiLang}
                  data-autofocus={lang === uiLang ? true : undefined}
                  onClick={() => setUiLang(lang)}
                >
                  <span className="lang-main">{OPTION_LABEL[lang]}</span>
                </button>
              ))}
            </div>
            <p className="modal-hint">{copy.uiHint}</p>
            <button type="button" className="confirm" data-testid="ui-confirm" onClick={confirmUi}>
              {copy.confirm}
            </button>
          </div>
        </div>
      ) : null}

      {trOpen ? (
        <div className="overlay">
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="tr-lang-title"
            ref={trDialog}
          >
            {exportHost === "tr" ? <LocalExportButton /> : null}
            <p className="modal-kicker">{copy.trKicker}</p>
            <h2 id="tr-lang-title" className="modal-heading" data-testid="tr-lang-title">
              {copy.trTitle}
            </h2>
            <p className="modal-lead">{copy.trLead}</p>
            <div className="lang-row" data-testid="tr-lang-options">
              {LANGS.map((lang) => {
                const subtitle = optionSubtitle(uiLang, lang);
                return (
                  <button
                    key={lang}
                    type="button"
                    className={lang === draftTr ? "lang-option is-selected" : "lang-option"}
                    aria-pressed={lang === draftTr}
                    data-autofocus={lang === draftTr ? true : undefined}
                    onClick={() => setDraftTr(lang)}
                  >
                    <span className="lang-main">{OPTION_LABEL[lang]}</span>
                    {subtitle ? <span className="lang-sub">{subtitle}</span> : null}
                  </button>
                );
              })}
            </div>
            <p className="modal-hint">{copy.trHint}</p>
            <button type="button" className="confirm" data-testid="tr-confirm" onClick={confirmTr}>
              {copy.confirm}
            </button>
          </div>
        </div>
      ) : null}

      {adminConfirm ? (
        <div className="overlay">
          <div
            className="modal clear-modal"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="clear-title"
            aria-describedby="clear-body"
            data-testid="clear-confirm"
            ref={clearDialog}
            onKeyDown={(event) => {
              if (event.key === "Escape") setAdminConfirm(false);
            }}
          >
            {exportHost === "clear" ? <LocalExportButton /> : null}
            <h2 id="clear-title" className="modal-heading">
              {copy.adminConfirmTitle}
            </h2>
            <p id="clear-body" className="modal-lead">
              {copy.adminConfirmBody}
            </p>
            <div className="clear-actions">
              <button
                type="button"
                className="ghost-btn"
                data-testid="clear-cancel"
                data-autofocus
                onClick={() => setAdminConfirm(false)}
              >
                {copy.cancel}
              </button>
              <button type="button" className="danger-btn" data-testid="clear-yes" onClick={() => void runClear()}>
                {copy.adminConfirmYes}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {nameOpen ? (
        <div className="overlay">
          <form
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="name-title"
            ref={nameDialog}
            onSubmit={(event) => {
              event.preventDefault();
              confirmName();
            }}
          >
            {exportHost === "name" ? <LocalExportButton /> : null}
            <h2 id="name-title" className="modal-heading" data-testid="name-title">
              {nameMode === "reset" ? copy.resetName : copy.nameTitle}
            </h2>
            <p className="modal-lead">{copy.nameLead}</p>
            <label className="code-label" htmlFor="display-name">
              {copy.nameLabel}
            </label>
            <input
              id="display-name"
              className="draft name-field"
              data-testid="name-input"
              value={nameDraft}
              placeholder={copy.namePlaceholder}
              maxLength={40}
              autoComplete="nickname"
              onChange={(event) => {
                setNameDraft(event.target.value);
                setNameError("");
              }}
            />
            {nameError ? (
              <p className="code-error" role="alert">
                {nameError}
              </p>
            ) : null}
            {nameMode === "reset" ? (
              <div className="clear-actions">
                <button
                  type="button"
                  className="ghost-btn"
                  data-testid="name-cancel"
                  onClick={() => {
                    setNameOpen(false);
                    setNameError("");
                  }}
                >
                  {copy.cancel}
                </button>
                <button type="submit" className="confirm" data-testid="name-confirm">
                  {copy.confirm}
                </button>
              </div>
            ) : (
              <button type="submit" className="confirm name-confirm" data-testid="name-confirm">
                {copy.confirm}
              </button>
            )}
          </form>
        </div>
      ) : null}
    </div>
  );
}
