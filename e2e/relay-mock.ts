import type { Route } from "@playwright/test";
import { isCommonEmoji } from "../src/lib/logic";

export const RELAY_GLOB =
  "https://yishengstudio-001-d7d9opfc0d2452-1511649837.ap-shanghai.app.tcloudbase.com/**";

type Row = {
  seq: number;
  id: string;
  groupCode: string;
  text: string;
  createdAt: string;
  authorName: string | null;
  kind: "text" | "join";
};
type MemberRow = { groupCode: string; memberId: string; name: string; joinedAt: string };
type Translation = {
  status: "ok" | "failed";
  text: string | null;
  sourceLang: "zh" | "ja" | "en" | "unknown";
  sameLanguage: boolean;
  targetLang: string;
};

/**
 * clearSupported 为 false 时模拟还没有清空功能的旧云函数：没有清空次数，/admin/clear 返回 404。
 * leaveSupported 为 false 时 /leave 返回 404。
 * eventsSupported 为 false 时模拟还没有推送流的旧云函数：/events 返回 404。
 *
 * /events：Playwright 的 route 只能一次性交出整个响应，没法真的边写边推。这里把每次连接当成一段
 * “挂起到有新消息就交回”的流：最多挂 eventsHoldMs，有新行就立刻带着 ready、state、messages、bye 交回，
 * 网页收到 bye 后马上带新序号重连，效果和云函数的推送流一样。translateDelayMs 让译文晚到。
 */
export function createRelay(
  options: {
    joinSupported?: boolean;
    clearSupported?: boolean;
    leaveSupported?: boolean;
    eventsSupported?: boolean;
    eventsHoldMs?: number;
    translateDelayMs?: number;
  } = {},
) {
  const eventsSupported = options.eventsSupported ?? true;
  const eventsHoldMs = options.eventsHoldMs ?? 1500;
  const translateDelayMs = options.translateDelayMs ?? 0;
  const eventsCalls: { after: number }[] = [];
  let eventsFailures = 0;
  const joinSupported = options.joinSupported ?? true;
  const clearSupported = options.clearSupported ?? true;
  const leaveSupported = options.leaveSupported ?? true;
  const leaveCalls: unknown[] = [];
  let seq = 0;
  let clearEpoch = 0;
  let clearedAt: string | null = null;
  const rows: Row[] = [];
  const members: MemberRow[] = [];
  const clearCalls: unknown[] = [];
  const withEpoch = (data: Record<string, unknown>) => (clearSupported ? { ...data, clearEpoch, clearedAt } : data);

  /** 和云函数一样：删掉五个群的行和成员，序号不重置，清空次数加一。resetSeq 模拟序号被重置的库。 */
  function clearAll(clearOptions: { resetSeq?: boolean } = {}) {
    if (clearOptions.resetSeq) seq = 0;
    rows.splice(0, rows.length);
    members.splice(0, members.length);
    reactionRows.splice(0, reactionRows.length);
    translations.clear();
    clearEpoch += 1;
    clearedAt = new Date().toISOString();
  }

  /** 直接往云端写一条别人发的消息，用来模拟清空后有人发了新消息。 */
  function addMessage(groupCode: string, text: string, authorName = "chiyu") {
    seq += 1;
    rows.push({
      seq,
      id: `seeded-${seq}-${Math.random().toString(36).slice(2, 10)}`,
      groupCode,
      text,
      createdAt: new Date().toISOString(),
      authorName,
      kind: "text",
    });
  }

  function memberList(groupCode: string | null, memberId: string | null) {
    return members
      .filter((member) => member.groupCode === groupCode)
      .map((member) => ({ name: member.name, joinedAt: member.joinedAt, you: member.memberId === memberId }));
  }
  const translations = new Map<string, Translation>();
  const attempts = new Map<string, number>();
  const reactionRows: { messageId: string; groupCode: string; emoji: string; memberId: string }[] = [];
  const translateCalls: { id: string; text: string }[] = [];

  function reactionsFor(messageId: string, memberId: string | null) {
    const summary = new Map<string, { emoji: string; count: number; me: boolean }>();
    for (const row of reactionRows) {
      if (row.messageId !== messageId) continue;
      const bucket = summary.get(row.emoji) ?? { emoji: row.emoji, count: 0, me: false };
      bucket.count += 1;
      if (memberId && row.memberId === memberId) bucket.me = true;
      summary.set(row.emoji, bucket);
    }
    return [...summary.values()];
  }

  function message(row: Row, targetLang: string | null, memberId: string | null = null) {
    return {
      id: row.id,
      seq: row.seq,
      text: row.text,
      createdAt: row.createdAt,
      authorName: row.authorName,
      kind: row.kind,
      reactions: row.kind === "join" ? [] : reactionsFor(row.id, memberId),
      translation: targetLang ? (translations.get(`${row.id}:${targetLang}`) ?? null) : null,
    };
  }

  async function handle(route: Route) {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/\/web-translate-chat/, "") || "/";
    const json = (status: number, body: unknown) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (request.method() === "OPTIONS") {
      await route.fulfill({ status: 204, body: "" });
      return;
    }
    if (request.method() === "GET" && path === "/cursor") {
      const code = url.searchParams.get("groupCode");
      const max = rows.filter((row) => row.groupCode === code).reduce((highest, row) => Math.max(highest, row.seq), 0);
      await json(200, withEpoch({ ok: true, seq: max }));
      return;
    }
    if (request.method() === "GET" && path === "/events") {
      const code = url.searchParams.get("groupCode");
      const after = Number(url.searchParams.get("after"));
      const lang = url.searchParams.get("targetLang");
      const memberId = url.searchParams.get("memberId");
      eventsCalls.push({ after });
      if (eventsFailures > 0) {
        eventsFailures -= 1;
        await route.abort("connectionreset").catch(() => {});
        return;
      }
      if (!eventsSupported) {
        await json(404, { ok: false, error: "not_found" });
        return;
      }
      const startEpoch = clearEpoch;
      const fresh = () => rows.filter((row) => row.groupCode === code && row.seq > after);
      const deadline = Date.now() + eventsHoldMs;
      while (Date.now() < deadline && fresh().length === 0 && clearEpoch === startEpoch) {
        await new Promise((resolve) => setTimeout(resolve, 15));
      }
      const frame = (event: string, data: unknown, id?: number) =>
        `${id != null ? `id: ${id}\n` : ""}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
      const batch = fresh().map((row) => message(row, lang, memberId));
      const last = batch.reduce((highest, row) => Math.max(highest, row.seq), after);
      const state = withEpoch(joinSupported ? { members: memberList(code, memberId) } : { members: null });
      const body =
        "retry: 1000\n\n" +
        frame("ready", { after }) +
        frame("state", state) +
        (batch.length ? frame("messages", { messages: batch }, last) : "") +
        frame("bye", { after: last });
      await route.fulfill({ status: 200, contentType: "text/event-stream", body }).catch(() => {});
      return;
    }
    if (request.method() === "GET" && path === "/messages") {
      const code = url.searchParams.get("groupCode");
      const after = Number(url.searchParams.get("after"));
      const lang = url.searchParams.get("targetLang");
      const messages = rows
        .filter((row) => row.groupCode === code && row.seq > after)
        .map((row) => message(row, lang, url.searchParams.get("memberId")));
      if (!joinSupported) {
        await json(200, withEpoch({ ok: true, messages }));
        return;
      }
      await json(200, withEpoch({ ok: true, messages, members: memberList(code, url.searchParams.get("memberId")) }));
      return;
    }
    const body = request.postDataJSON() as {
      id?: string;
      groupCode?: string;
      text?: string;
      targetLang?: string;
      authorName?: string;
      memberId?: string;
      messageId?: string;
      emoji?: string;
      name?: string;
      rejoin?: boolean;
      code?: string;
    };
    if (request.method() === "POST" && path === "/leave") {
      leaveCalls.push(body);
      if (!leaveSupported) {
        await json(404, { ok: false, error: "not_found" });
        return;
      }
      const index = members.findIndex((item) => item.groupCode === body.groupCode && item.memberId === body.memberId);
      if (index >= 0) members.splice(index, 1);
      await json(200, { ok: true });
      return;
    }
    if (request.method() === "POST" && path === "/admin/clear" && clearSupported) {
      clearCalls.push(body);
      if (body.code !== "888") {
        await json(403, { ok: false, error: "bad_admin_code" });
        return;
      }
      clearAll();
      await json(200, { ok: true, clearEpoch, clearedAt });
      return;
    }
    if (request.method() === "POST" && path === "/join" && joinSupported) {
      const code = String(body.groupCode);
      const memberId = String(body.memberId);
      const name = String(body.name ?? "").trim();
      const existing = members.find((member) => member.groupCode === code && member.memberId === memberId);
      const changed = !existing || existing.name !== name;
      if (existing) existing.name = name;
      else members.push({ groupCode: code, memberId, name, joinedAt: new Date().toISOString() });
      let notice = null;
      if (changed && body.rejoin !== true) {
        let row = rows.find((item) => item.id === body.id);
        if (!row) {
          seq += 1;
          row = {
            seq,
            id: String(body.id),
            groupCode: code,
            text: name,
            createdAt: new Date().toISOString(),
            authorName: name,
            kind: "join",
          };
          rows.push(row);
        }
        notice = message(row, null);
      }
      await json(200, { ok: true, notice, members: memberList(code, memberId) });
      return;
    }
    if (request.method() === "POST" && path === "/reactions") {
      const row = rows.find((item) => item.id === body.messageId && item.groupCode === body.groupCode);
      if (!row || !body.memberId || !isCommonEmoji(String(body.emoji ?? ""))) {
        await json(row ? 400 : 404, { ok: false, error: row ? "bad_reaction" : "not_found" });
        return;
      }
      if (row.kind === "join") {
        await json(400, { ok: false, error: "not_reactable" });
        return;
      }
      const emoji = String(body.emoji);
      const index = reactionRows.findIndex(
        (item) => item.messageId === row.id && item.memberId === body.memberId && item.emoji === emoji,
      );
      if (index >= 0) reactionRows.splice(index, 1);
      else reactionRows.push({ messageId: row.id, groupCode: row.groupCode, emoji, memberId: String(body.memberId) });
      await json(200, { ok: true, reactions: reactionsFor(row.id, String(body.memberId)) });
      return;
    }
    if (request.method() === "POST" && path === "/messages") {
      if (body.text === "DROP" && !rows.some((row) => row.id === body.id)) {
        const seen = attempts.get(`drop:${body.id}`) ?? 0;
        if (seen === 0) {
          attempts.set(`drop:${body.id}`, 1);
          await json(503, { ok: false, error: "unavailable" });
          return;
        }
      }
      const existing = rows.find((row) => row.id === body.id);
      if (existing) {
        if (existing.kind === "join" || existing.text !== body.text || existing.groupCode !== body.groupCode) {
          await json(409, { ok: false, error: "id_conflict" });
          return;
        }
        await json(200, { ok: true, duplicate: true, message: message(existing, null) });
        return;
      }
      seq += 1;
      const row: Row = {
        seq,
        id: String(body.id),
        groupCode: String(body.groupCode),
        text: String(body.text),
        createdAt: new Date().toISOString(),
        authorName: typeof body.authorName === "string" && body.authorName.trim() ? body.authorName.trim() : null,
        kind: "text",
      };
      rows.push(row);
      await json(200, { ok: true, duplicate: false, message: message(row, null) });
      return;
    }
    if (request.method() === "POST" && path === "/translate") {
      const row = rows.find((item) => item.id === body.id && item.groupCode === body.groupCode);
      if (!row || row.kind === "join") {
        await json(row ? 400 : 404, { ok: false, error: row ? "not_translatable" : "not_found" });
        return;
      }
      translateCalls.push({ id: row.id, text: row.text });
      const count = (attempts.get(row.id) ?? 0) + 1;
      attempts.set(row.id, count);
      if (translateDelayMs > 0) await new Promise((resolve) => setTimeout(resolve, translateDelayMs));
      const failed = row.text.includes("FAIL") && count === 1;
      const same = row.text.includes("SAME");
      const translation: Translation = failed
        ? { status: "failed", text: null, sourceLang: "unknown", sameLanguage: false, targetLang: String(body.targetLang) }
        : same
          ? { status: "ok", text: row.text, sourceLang: "zh", sameLanguage: true, targetLang: String(body.targetLang) }
          : { status: "ok", text: "译好了", sourceLang: "en", sameLanguage: false, targetLang: String(body.targetLang) };
      translations.set(`${row.id}:${body.targetLang}`, translation);
      await json(200, { ok: true, message: { ...message(row, null), translation } });
      return;
    }
    await json(404, { ok: false, error: "not_found" });
  }

  /** 接下来 count 次连 /events 都断掉，模拟网络掉线。 */
  const failEvents = (count: number) => {
    eventsFailures = count;
  };

  return {
    handle,
    rows,
    members,
    clearAll,
    addMessage,
    clearCalls,
    leaveCalls,
    eventsCalls,
    translateCalls,
    failEvents,
    epoch: () => clearEpoch,
  };
}
