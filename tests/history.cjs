// Run after npm run build with node_modules/.bin/electron tests/history.cjs
const { app } = require("electron");
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { setTimeout: wait } = require("node:timers/promises");
app.setPath("userData", fs.mkdtempSync("/tmp/seyir-history-"));
require("../desktop/credentials.cjs").loadKey = () => "local-test-key";
require("../desktop/live.cjs").connect = () => ({
  ready: Promise.resolve(),
  send() {},
  close() {},
});
require("../desktop/main.cjs");
app.once("browser-window-created", async (_, win) => {
  const wc = win.webContents;
  const run = (script) => wc.executeJavaScript(script, true);
  const list = () => run("window.seyir.list()");
  try {
    await once(wc, "did-finish-load");
    for (const id of ["Pinned", "Old", "Recent"]) {
      await run(
        `window.seyir.save("${id}", [{role:"user", text:"${id}", id:"${id}"}])`,
      );
      await wait(15);
    }
    await run('window.seyir.pin("Pinned", true)');
    const initial = await list();
    const loaded = once(wc, "did-finish-load");
    wc.reload();
    await loaded;
    await wait(300);
    for (const title of ["Old", "Recent", "Old"]) {
      await run(
        `[...document.querySelectorAll(".chat-name")].find(el=>el.textContent==="${title}").click()`,
      );
      await wait(100);
      assert.deepEqual(await list(), initial);
    }
    await run(
      'window.seyir.read("Old").then(messages=>window.seyir.save("Old",messages))',
    );
    assert.deepEqual(await list(), initial);
    await run(`const input=document.querySelector("textarea");
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(input,"New message");
      input.dispatchEvent(new Event("input",{bubbles:true}))`);
    await run('document.querySelector(".send").click()');
    await wait(500);
    assert.deepEqual(
      (await list()).map((c) => c.id),
      ["Pinned", "Old", "Recent"],
    );
    assert.equal(
      await run('window.seyir.read("Old").then(m=>m.at(-1).text)'),
      "New message",
    );
    console.log(
      "History stable on navigation and duplicate saves, new message promoted below pinned chat",
    );
    app.exit(0);
  } catch (error) {
    console.error(error);
    app.exit(1);
  }
});
setTimeout(() => app.exit(2), 15000);
