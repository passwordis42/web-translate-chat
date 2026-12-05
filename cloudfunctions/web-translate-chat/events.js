/**
 * GET /events 的推送流（SSE）。
 *
 * HTTP 云函数每条 SSE 连接独占一个实例，实例之间不共享内存，所以“有新消息”这件事只能经过数据库传到
 * 每条连接：连接所在的实例每 TICK_MS 查一次这个群序号更大的行，一有就立刻推给网页。同一实例里
 * POST /messages 写完还会直接叫醒等待中的连接（开了单实例多并发时不用等下一次查询）。
 *
 * 函数最长运行 20 秒，流在 STREAM_MS 后自己发 bye 收尾，网页带着最新序号马上重连；重连时先补发
 * 断开期间的消息，所以不丢。
 */

const STREAM_MS = 15000;
const TICK_MS = 250;
const STATE_MS = 2000;
const PING_MS = 5000;

const waiters = new Map();

function notifyGroup(groupCode) {
  const set = waiters.get(groupCode);
  if (!set) return;
  for (const wake of [...set]) wake();
}

function waitForChange(groupCode, ms) {
  return new Promise((resolve) => {
    let set = waiters.get(groupCode);
    if (!set) {
      set = new Set();
      waiters.set(groupCode, set);
    }
    const wake = () => {
      clearTimeout(timer);
      set.delete(wake);
      if (set.size === 0) waiters.delete(groupCode);
      resolve();
    };
    const timer = setTimeout(wake, ms);
    set.add(wake);
  });
}

function frame(event, data, id) {
  return `${id != null ? `id: ${id}\n` : ""}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

/**
 * 反应快照前后对比。initial 为真时把这一份整表推出去（含空数组，用来清掉离线期间撤掉的反应）。
 * 之后只推有变化的消息。previous 只留还有反应的消息，空的不再占位。
 */
function takeReactionEvents(previous, snapshot, initial) {
  const events = [];
  const next = new Map();
  const source = new Map();
  for (const item of snapshot || []) {
    if (!item || typeof item.messageId !== "string" || !Array.isArray(item.reactions)) continue;
    next.set(item.messageId, JSON.stringify(item.reactions));
    source.set(item.messageId, item.reactions);
  }
  if (initial) {
    for (const [messageId, reactions] of source) events.push({ messageId, reactions });
  } else {
    const ids = new Set([...previous.keys(), ...next.keys()]);
    for (const messageId of ids) {
      const before = previous.get(messageId) ?? "[]";
      const after = next.get(messageId) ?? "[]";
      if (before !== after) events.push({ messageId, reactions: source.get(messageId) ?? [] });
    }
  }
  const compact = new Map();
  for (const [messageId, json] of next) {
    if (json !== "[]") compact.set(messageId, json);
  }
  return { events, previous: compact };
}

/**
 * readRows(after) 返回这个群序号大于 after 的消息（已转成网页格式，按序号升序）；
 * readState() 返回 { members, clearEpoch, clearedAt }。
 * readReactions(full) 可选。full 为真时带上最近消息的空反应，方便刚连上的页面补齐；
 * 返回 null 表示反应表还不存在，这一拍跳过，不把流打断。
 */
async function runEventStream({
  groupCode,
  after,
  readRows,
  readState,
  readReactions,
  write,
  isClosed,
  now = Date.now,
  streamMs = STREAM_MS,
  tickMs = TICK_MS,
  stateMs = STATE_MS,
  pingMs = PING_MS,
}) {
  const startedAt = now();
  let cursor = after;
  let lastState = "";
  let stateAt = -Infinity;
  let pingAt = startedAt;
  let queryMs = 0;
  let reactionPrevious = new Map();
  let reactionInitial = true;
  write(`retry: 1000\n\n${frame("ready", { after: cursor, tickMs, streamMs })}`);
  while (!isClosed() && now() - startedAt < streamMs) {
    if (now() - stateAt >= stateMs) {
      stateAt = now();
      const state = await readState();
      const key = JSON.stringify(state);
      if (key !== lastState) {
        lastState = key;
        write(frame("state", state));
      }
    }
    const queryStart = now();
    const rows = await readRows(cursor);
    queryMs = now() - queryStart;
    if (isClosed()) break;
    if (rows.length > 0) {
      cursor = Math.max(cursor, ...rows.map((row) => row.seq));
      write(frame("messages", { messages: rows }, cursor));
    }
    if (typeof readReactions === "function") {
      let snapshot = null;
      try {
        snapshot = await readReactions(reactionInitial);
      } catch {
        snapshot = null;
      }
      if (Array.isArray(snapshot)) {
        const diff = takeReactionEvents(reactionPrevious, snapshot, reactionInitial);
        reactionInitial = false;
        reactionPrevious = diff.previous;
        for (const item of diff.events) write(frame("reactions", item));
      }
    }
    if (rows.length > 0) continue;
    if (now() - pingAt >= pingMs) {
      pingAt = now();
      write(frame("ping", { t: new Date(pingAt).toISOString(), queryMs }));
    }
    await waitForChange(groupCode, tickMs);
  }
  if (!isClosed()) write(frame("bye", { after: cursor }));
  return cursor;
}

module.exports = { STREAM_MS, TICK_MS, frame, notifyGroup, runEventStream, takeReactionEvents, waitForChange };
