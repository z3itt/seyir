// Run with: npx electron tests/display-capture.cjs
// Exercises real Chromium display capture using only this test window as source.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { app, BrowserWindow, desktopCapturer, session, dialog } = require("electron");
app.setPath("userData", fs.mkdtempSync("/tmp/seyir-display-test-"));
app.commandLine.appendSwitch("use-fake-device-for-media-stream");

let main;
let permissionHandler;
let cancelled = false;
let videoFrames = 0;
const permissions = [];
const sourceRequests = [];
require("../desktop/credentials.cjs").loadKey = () => "local-test-key";
require("../desktop/live.cjs").connect = () => ({
  ready: Promise.resolve(),
  close() {},
  send(packet) { if (packet.realtimeInput?.video) videoFrames++; },
});
desktopCapturer.getSources = async options => {
  sourceRequests.push(options);
  return cancelled ? [] : [main.webContents.mainFrame];
};
// The X11 fallback still asks for a source. Select the local test tab only.
dialog.showMessageBox = async () => ({ response: 1 });
app.whenReady().then(() => {
  const original = session.defaultSession.setPermissionRequestHandler.bind(session.defaultSession);
  session.defaultSession.setPermissionRequestHandler = handler => {
    permissionHandler = handler;
    original((wc, permission, callback, details) => {
      permissions.push(permission);
      handler(wc, permission, callback, details);
    });
  };
});
require("../desktop/main.cjs");

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn) {
  for (let n = 0; n < 100; n++) {
    if (await fn()) return;
    await wait(100);
  }
  throw Error("Display capture did not start");
}
app.on("browser-window-created", (_, win) => {
  if (main) return;
  main = win;
  main.webContents.once("did-finish-load", async () => {
    const run = script => main.webContents.executeJavaScript(script, true);
    const click = label => run("document.querySelector(" + JSON.stringify('[aria-label="' + label + '"]') + ").click()");
    try {
      // The application's ordinary entry point, without replacing getDisplayMedia.
      await run("document.querySelector('.cards button').click()");
      await until(() => videoFrames > 0);
      assert(permissions.includes("display-capture"));
      assert(permissions.includes("media"));
      assert.equal(sourceRequests.length, 1);
      console.log("Real getDisplayMedia permission and video frames OK");
      await until(() => run("!document.querySelector('.call-controls button').disabled"));
      await click("Paylaşımı durdur");
      await until(() => run("!!document.querySelector('[aria-label=\"Ekran paylaş\"]')"));
      cancelled = true;
      await click("Ekran paylaş");
      await until(() => run("!!document.querySelector('[role=alert]')"));
      assert(await run("!!document.querySelector('.call-bar')"));
      console.log("Cancelled source selection preserves voice call");
      const wc = main.webContents;
      const check = (permission, details, contents = wc) => {
        let granted;
        permissionHandler(contents, permission, result => { granted = result; }, details);
        return granted;
      };
      assert.equal(check("media", { isMainFrame: true, mediaTypes: ["video"] }), false);
      assert.equal(check("display-capture", { isMainFrame: false }), false);
      assert.equal(check("display-capture", { isMainFrame: true }, {}), false);
      await click("Görüşmeyi bitir");
      console.log("Camera, subframe and other-window requests stay denied");
      app.exit(0);
    } catch (error) {
      console.error(error);
      console.log(await run("document.body.innerText"));
      app.exit(1);
    }
  });
});
setTimeout(() => app.exit(2), 20000);
