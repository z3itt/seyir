const {
  app,
  BrowserWindow,
  ipcMain,
  session,
  desktopCapturer,
  dialog,
  screen,
  shell,
} = require("electron");
const { DatabaseSync } = require("node:sqlite");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { loadKey, saveKey, deleteKey } = require("./credentials.cjs");
const { connect } = require("./live.cjs");
const page = path.join(__dirname, "../dist/index.html");
const pageURL = pathToFileURL(page).href;
let main,
  pill,
  db,
  live,
  key = process.env.GEMINI_API_KEY || "",
  activity = "",
  keyError = "";
// Use the session's native compositor. Forcing X11 breaks window presentation
// on some Wayland systems. Software rendering avoids the observed GPU crash.
if (process.platform === "linux") {
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch(
    "ozone-platform",
    process.env.WAYLAND_DISPLAY ? "wayland" : "x11",
  );
}
app.setName("Seyir");
const primaryInstance = app.requestSingleInstanceLock();
if (!primaryInstance) app.quit();
function showMain() {
  if (!main || main.isDestroyed()) return;
  if (main.isMinimized()) main.restore();
  main.show();
  main.focus();
}
app.on("second-instance", showMain);
app.on("activate", showMain);
function stop() {
  live?.close();
  live = null;
  setActivity("");
}
let popup;
let indicatorSize = 100;
function savedPosition() {
  return db.prepare("SELECT x,y FROM indicator_position WHERE id=1").get();
}
function savePosition(x, y) {
  if (Number.isSafeInteger(x) && Number.isSafeInteger(y))
    db.prepare("INSERT OR REPLACE INTO indicator_position VALUES(1,?,?)").run(
      x,
      y,
    );
}
function relayControl(action) {
  // Forward the actual overlay click with Chromium user activation for the picker.
  if (
    action === "share" &&
    activity &&
    !activity.screen &&
    main?.webContents.getURL() === pageURL
  ) {
    main.webContents
      .executeJavaScript(
        'document.querySelector("button[data-start-share]")?.click()',
        true,
      )
      .catch((error) => console.warn(error.message));
    return;
  }
  if (["stop", "mute", "end"].includes(action))
    main?.webContents.send("control", action);
}
function setActivity(label, dimensions = {}) {
  if (label) {
    label.size = indicatorSize;
    label.level = activity?.level ?? 0;
  }
  if (popup) {
    if (label) popup.stdin.write(JSON.stringify(label) + "\n");
    else {
      popup.stdin.end();
      popup = null;
    }
    activity = label;
    return;
  }
  if (label && process.platform === "linux" && process.env.DISPLAY && !pill) {
    activity = label;
    const bounds = screen.getDisplayMatching(main.getBounds()).bounds;
    const target = {
      ...bounds,
      ...dimensions,
      size: indicatorSize,
      saved: savedPosition(),
    };
    const child = require("node:child_process").spawn(
      "/usr/bin/python3",
      [path.join(__dirname, "indicator.py"), JSON.stringify(target)],
      {
        env: { ...process.env, GDK_BACKEND: "x11", GEMINI_API_KEY: "" },
        stdio: ["pipe", "pipe", "inherit"],
      },
    );
    popup = child;
    require("node:readline")
      .createInterface({ input: child.stdout })
      .on("line", (action) => {
        if (popup !== child) return;
        const match = /^position (-?\d+) (-?\d+)$/.exec(action);
        if (match) savePosition(Number(match[1]), Number(match[2]));
        else relayControl(action);
      });
    child.stdin.on("error", () => {});
    child.on("error", (error) => console.warn(error.message));
    child.on("close", () => {
      if (popup === child) {
        popup = null;
        if (activity) showIndicator(activity);
      }
    });
    child.stdin.write(JSON.stringify(label) + "\n");
    return;
  }
  showIndicator(label);
}
function showIndicator(label) {
  activity = label;
  if (!label) {
    if (pill) {
      const closing = pill;
      pill = null;
      closing.webContents.send("status", { closing: true });
      setTimeout(() => {
        if (!closing.isDestroyed()) closing.close();
      }, 650);
    }
    return;
  }
  const width = 2 * indicatorSize;
  const height = 2 * Math.ceil((24 * indicatorSize) / 100);
  if (pill) {
    const bounds = pill.getBounds();
    if (bounds.width !== width || bounds.height !== height) {
      const area = screen.getDisplayMatching(bounds).workArea;
      pill.setBounds({
        x: bounds.x + (bounds.width - width) / 2,
        y: Math.max(area.y, bounds.y + (bounds.height - height) / 2),
        width,
        height,
      });
    }
    pill.webContents.send("status", label);
    return;
  }
  const area = screen.getDisplayMatching(main.getBounds()).workArea;
  const point = savedPosition();
  const valid =
    point &&
    screen
      .getAllDisplays()
      .some(
        ({ bounds: b }) =>
          point.x >= b.x &&
          point.x < b.x + b.width &&
          point.y >= b.y &&
          point.y < b.y + b.height,
      );
  pill = new BrowserWindow({
    width,
    height,
    x: valid
      ? point.x - width / 2
      : Math.round(area.x + (area.width - width) / 2),
    y: valid ? point.y - height / 2 : area.y + 8,
    frame: false,
    transparent: true,
    focusable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    show: false,
    webPreferences: prefs(),
  });
  pill.on("moved", () => {
    if (!pill) return;
    const { x, y, width, height } = pill.getBounds();
    savePosition(x + width / 2, y + height / 2);
  });
  pill.setAlwaysOnTop(true, "screen-saver");
  pill.setVisibleOnAllWorkspaces(true);
  pill.webContents.once("did-finish-load", () => pill?.showInactive());
  const current = pill;
  pill.on("closed", () => {
    if (pill === current) pill = null;
  });
  pill.loadFile(page, { hash: "indicator" });
}
function prefs() {
  return {
    preload: path.join(__dirname, "preload.cjs"),
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
    backgroundThrottling: false,
  };
}
function handler(name, callback) {
  ipcMain.handle(name, (e, ...args) => {
    if (!main || e.sender !== main.webContents || e.senderFrame.url !== pageURL)
      throw Error("Geçersiz pencere");
    return callback(...args);
  });
}
app.on("web-contents-created", (_, wc) => {
  wc.setWindowOpenHandler(() => ({ action: "deny" }));
  wc.on("will-navigate", (e) => e.preventDefault());
});
app.whenReady().then(() => {
  if (!primaryInstance) return;
  try {
    key = loadKey() || key;
  } catch (error) {
    keyError = error.message;
  }
  db = new DatabaseSync(path.join(app.getPath("userData"), "history.sqlite"));
  db.exec(
    "CREATE TABLE IF NOT EXISTS chats(id TEXT PRIMARY KEY, title TEXT NOT NULL, updated INTEGER, messages TEXT NOT NULL)",
  );
  if (
    !db
      .prepare("PRAGMA table_info(chats)")
      .all()
      .some((column) => column.name === "pinned")
  )
    db.exec("ALTER TABLE chats ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0");
  db.exec(
    "CREATE TABLE IF NOT EXISTS indicator_position(id INTEGER PRIMARY KEY,x INTEGER,y INTEGER)",
  );
  const list = () =>
    db
      .prepare(
        "SELECT id,title,updated,pinned FROM chats ORDER BY pinned DESC, updated DESC",
      )
      .all();
  const read = (id) =>
    JSON.parse(
      db.prepare("SELECT messages FROM chats WHERE id=?").get(id)?.messages ||
        "[]",
    );
  function lookup(term) {
    if (!term.trim()) return [];
    return db
      .prepare(
        "SELECT c.title,substr(json_extract(m.value,'$.text'),1,600) AS text FROM chats c,json_each(c.messages) m WHERE instr(lower(json_extract(m.value,'$.text')),lower(?))>0 ORDER BY c.updated DESC LIMIT 8",
      )
      .all(term.slice(0, 160));
  }
  db.exec(
    "CREATE TABLE IF NOT EXISTS indicator_settings(id INTEGER PRIMARY KEY, size INTEGER NOT NULL)",
  );
  indicatorSize =
    db.prepare("SELECT size FROM indicator_settings WHERE id=1").get()?.size ??
    100;
  handler("indicator-size", (size) => {
    if (size === undefined) return indicatorSize;
    if (!Number.isInteger(size) || size < 75 || size > 175)
      throw Error("Invalid size");
    db.prepare("INSERT OR REPLACE INTO indicator_settings VALUES(1,?)").run(
      size,
    );
    indicatorSize = size;
    if (activity) setActivity(activity);
    return size;
  });
  handler("reset-position", ({ width, height }) => {
    db.prepare("DELETE FROM indicator_position WHERE id=1").run();
    const area = screen.getDisplayMatching(main.getBounds()).bounds;
    if (popup)
      popup.stdin.write(
        JSON.stringify({ reset: { ...area, width, height } }) + "\n",
      );
    if (pill)
      pill.setPosition(
        Math.round(area.x + area.width / 2 - indicatorSize),
        area.y + 8,
      );
  });
  handler("list", list);
  handler("pin", (id, pinned) => {
    db.prepare("UPDATE chats SET pinned=? WHERE id=?").run(pinned ? 1 : 0, id);
    return list();
  });
  handler("remove", (id) => {
    db.prepare("DELETE FROM chats WHERE id=?").run(id);
    return list();
  });
  handler("read", read);
  handler("save", (id, messages) => {
    if (messages.length)
      db.prepare(
        "INSERT INTO chats(id,title,updated,messages) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,updated=excluded.updated,messages=excluded.messages WHERE chats.messages <> excluded.messages",
      ).run(
        id,
        messages[0].text.slice(0, 52) || "Sesli sohbet",
        Date.now(),
        JSON.stringify(messages),
      );
    return list();
  });
  handler("has-key", () => Boolean(key));
  handler("key-status", () => ({ saved: Boolean(key), error: keyError }));
  handler("key", (value) => {
    const next = value.trim();
    if (!next) throw Error("API anahtarı boş olamaz.");
    saveKey(next);
    stop();
    key = next;
    keyError = "";
  });
  handler("delete-key", () => {
    deleteKey();
    stop();
    key = "";
    keyError = "";
  });
  handler("start", async (id, language) => {
    stop();
    if (!key) throw Error("API anahtarı gerekli.");
    const conn = connect({
      language,
      key,
      history: read(id)
        .slice(-24)
        .map(({ role, text }) => ({ role, text })),
      lookup,
      notify: (event) => {
        if (live === conn && main) {
          main.webContents.send("live", { id, ...event });
          if (event.closed) {
            live = null;
            setActivity("");
          }
        }
      },
    });
    live = conn;
    await conn.ready;
  });
  handler("send", (data) => {
    if (!live) throw Error("Oturum kapalı.");
    live.send(data);
  });
  handler("stop", stop);
  handler("activity", setActivity);
  handler("source", (url) => {
    if (/^https?:$/.test(new URL(url).protocol)) return shell.openExternal(url);
  });
  ipcMain.handle("get-status", (e) =>
    e.sender === pill?.webContents ? activity : "",
  );
  ipcMain.on("voice-level", (e, level) => {
    if (e.sender !== main?.webContents || !activity || !Number.isFinite(level))
      return;
    activity.level = Math.max(0, Math.min(1, level));
    if (popup) popup.stdin.write(JSON.stringify(activity) + "\n");
    else pill?.webContents.send("status", activity);
  });
  ipcMain.on("pill-control", (e, action) => {
    if (e.sender === pill?.webContents) relayControl(action);
  });
  session.defaultSession.setPermissionRequestHandler(
    (wc, permission, callback, details) => {
      const trusted =
        wc === main?.webContents &&
        wc.getURL() === pageURL &&
        details.isMainFrame;
      const microphone =
        permission === "media" &&
        details.mediaTypes?.length > 0 &&
        details.mediaTypes.every((type) => type === "audio");
      const screenCapture = permission === "display-capture";
      callback(Boolean(trusted && (microphone || screenCapture)));
    },
  );
  session.defaultSession.setDisplayMediaRequestHandler(
    async (req, callback) => {
      if (
        req.frame !== main?.webContents.mainFrame ||
        req.frame?.url !== pageURL ||
        !req.userGesture
      ) {
        callback(null);
        return;
      }
      let source = null;
      try {
        const sources = await desktopCapturer.getSources({
          types: ["screen", "window"],
          thumbnailSize: { width: 0, height: 0 },
        });
        if (sources.length) {
          // PipeWire has already asked the user to select a screen or window.
          if (process.platform === "linux" && process.env.WAYLAND_DISPLAY) {
            source = sources[0];
          } else {
            const { response } = await dialog.showMessageBox(main, {
              message: "Paylaşılacak ekran veya pencere",
              buttons: ["Vazgeç", ...sources.map((s) => s.name)],
              cancelId: 0,
              defaultId: 0,
            });
            source = sources[response - 1] || null;
          }
        }
      } catch (error) {
        console.warn("Ekran kaynağı seçilemedi:", error.message);
      }

      callback(source ? { video: source } : null);
    },
    { useSystemPicker: true },
  );
  main = new BrowserWindow({
    width: 1150,
    height: 774,
    minWidth: 760,
    minHeight: 560,
    title: "Seyir",
    show: true,
    skipTaskbar: false,
    focusable: true,
    autoHideMenuBar: true,
    backgroundColor: "#f6f7f3",
    webPreferences: prefs(),
  });
  main.once("ready-to-show", showMain);
  main.webContents.on("render-process-gone", stop);
  main.on("closed", () => {
    main = null;
    stop();
  });
  main.loadFile(page);
});
app.on("window-all-closed", () => app.quit());
