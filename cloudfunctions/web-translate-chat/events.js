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
 * readRows(after) 返回这个群序号大于 after 的消息（已转成网页格式，按序号升序）；
 * readState() 返回 { members, clearEpoch, clearedAt }。
 */
async function runEventStream({
  groupCode,
  after,
  readRows,
  readState,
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
      continue;
    }
    if (now() - pingAt >= pingMs) {
      pingAt = now();
      write(frame("ping", { t: new Date(pingAt).toISOString(), queryMs }));
    }
    await waitForChange(groupCode, tickMs);
  }
  if (!isClosed()) write(frame("bye", { after: cursor }));
  return cursor;
}

module.exports = { STREAM_MS, TICK_MS, frame, notifyGroup, runEventStream, waitForChange };
