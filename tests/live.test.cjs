const { test } = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

function harness() {
  const sockets = [];
  class Socket extends EventEmitter {
    static OPEN = 1;
    readyState = 1;
    sent = [];
    constructor() { super(); sockets.push(this); }
    send(data) { this.sent.push(JSON.parse(data)); }
    close(code = 1000) { this.emit("close", code, Buffer.alloc(0)); }
    terminate() { this.close(1006); }
    packet(packet) { this.emit("message", JSON.stringify(packet)); }
  }
  const module = { exports: {} };
  vm.runInNewContext(readFileSync(path.join(__dirname, "../desktop/live.cjs"), "utf8"), {
    require: () => Socket, module, setTimeout, clearTimeout,
  });
  const events = [];
  const connection = module.exports.connect({
    key: "test-key", history: [], lookup: () => [],
    notify: event => events.push(event),
  });
  return { sockets, events, connection };
}

test("search, continuous context and resumption survive a planned reconnect", async () => {
  const { sockets, events, connection } = harness();
  try {
    const first = sockets[0];
    first.emit("open");
    const setup = first.sent[0].setup;
    assert.ok(setup.tools.some(tool => tool.googleSearch));
    assert.ok(setup.contextWindowCompression.slidingWindow);
    first.packet({ setupComplete: {} });
    await connection.ready;
    first.packet({ sessionResumptionUpdate: { resumable: true, newHandle: "resume-token" } });
    first.packet({ goAway: { timeLeft: "30s" } });
    connection.send({ realtimeInput: { audio: { data: "stale" } } });
    await new Promise(resolve => setTimeout(resolve, 1100));
    const second = sockets[1];
    second.emit("open");
    assert.equal(second.sent[0].setup.sessionResumption.handle, "resume-token");
    second.packet({ setupComplete: {} });
    connection.send({ realtimeInput: { audio: { data: "fresh" } } });
    assert.equal(second.sent[1].realtimeInput.audio.data, "fresh");
    assert.ok(events.some(event => event.reconnecting === true));
    assert.equal(events.at(-1).reconnecting, false);
  } finally { connection.close(); }
});

test("hangup cancels a pending reconnection", async () => {
  const { sockets, connection } = harness();
  sockets[0].emit("open");
  sockets[0].packet({ setupComplete: {} });
  await connection.ready;
  sockets[0].packet({ sessionResumptionUpdate: { resumable: true, newHandle: "resume-token" } });
  sockets[0].close(1006);
  connection.close();
  await new Promise(resolve => setTimeout(resolve, 1100));
  assert.equal(sockets.length, 1);
});

test("permission or quota failure surfaces without a retry loop", async () => {
  const { sockets, events, connection } = harness();
  sockets[0].emit("open");
  sockets[0].packet({ setupComplete: {} });
  await connection.ready;
  sockets[0].packet({ sessionResumptionUpdate: { resumable: true, newHandle: "resume-token" } });
  sockets[0].close(1008);
  assert.match(events.at(-1).closed, /1008/);
  connection.close();
});
