const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const { notifyGroup, runEventStream } = require("./events");

function fakeGroup() {
  const rows = [];
  let seq = 0;
  return {
    rows,
    add(text) {
      seq += 1;
      rows.push({ id: `m${seq}`, seq, text, createdAt: new Date().toISOString(), authorName: "chiyu", kind: "text", translation: null });
    },
    readRows: async (after) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return rows.filter((row) => row.seq > after);
    },
    readState: async () => ({ members: [{ name: "chiyu", joinedAt: "", you: false }], clearEpoch: 0, clearedAt: null }),
  };
}

function collect() {
  const frames = [];
  return {
    frames,
    write(chunk) {
      for (const block of chunk.split("\n\n").filter(Boolean)) frames.push({ at: Date.now(), block });
    },
    events(name) {
      return frames.filter((item) => item.block.includes(`event: ${name}\n`));
    },
  };
}

describe("event stream", () => {
  it("first sends what was missed, then ends with bye and the newest seq", async () => {
    const group = fakeGroup();
    group.add("断开时发的一");
    group.add("断开时发的二");
    const out = collect();
    const cursor = await runEventStream({ groupCode: "11", after: 0, ...group, write: out.write, isClosed: () => false, streamMs: 400 });
    assert.equal(cursor, 2);
    assert.match(out.frames[0].block, /^retry: 1000/);
    assert.equal(out.events("ready").length, 1);
    assert.equal(out.events("state").length, 1);
    const [batch] = out.events("messages");
    assert.match(batch.block, /^id: 2\n/);
    assert.deepEqual(JSON.parse(batch.block.split("data: ")[1]).messages.map((row) => row.text), ["断开时发的一", "断开时发的二"]);
    assert.match(out.events("bye")[0].block, /"after":2/);
  });

  it("pushes a new message within one database check (about 250 ms)", async () => {
    const group = fakeGroup();
    const out = collect();
    const done = runEventStream({ groupCode: "22", after: 0, ...group, write: out.write, isClosed: () => false, streamMs: 1500 });
    await new Promise((resolve) => setTimeout(resolve, 520));
    const sentAt = Date.now();
    group.add("新消息");
    while (out.events("messages").length === 0) await new Promise((resolve) => setTimeout(resolve, 5));
    const delay = out.events("messages")[0].at - sentAt;
    await done;
    assert.ok(delay < 330, `pushed after ${delay} ms`);
  });

  it("is woken right away when the same instance writes the message", async () => {
    const group = fakeGroup();
    const out = collect();
    const done = runEventStream({ groupCode: "33", after: 0, ...group, write: out.write, isClosed: () => false, streamMs: 1500 });
    await new Promise((resolve) => setTimeout(resolve, 380));
    const sentAt = Date.now();
    group.add("同一实例写的");
    notifyGroup("33");
    while (out.events("messages").length === 0) await new Promise((resolve) => setTimeout(resolve, 2));
    const delay = out.events("messages")[0].at - sentAt;
    await done;
    assert.ok(delay < 60, `pushed after ${delay} ms`);
  });

  it("stops quietly when the page goes away", async () => {
    const group = fakeGroup();
    const out = collect();
    let closed = false;
    setTimeout(() => {
      closed = true;
    }, 300);
    const startedAt = Date.now();
    await runEventStream({ groupCode: "44", after: 0, ...group, write: out.write, isClosed: () => closed, streamMs: 5000 });
    assert.ok(Date.now() - startedAt < 700);
    assert.equal(out.events("bye").length, 0);
  });
});
