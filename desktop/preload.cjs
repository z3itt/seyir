const { contextBridge, ipcRenderer } = require("electron");
const api = {};
for (const name of [
  "list",
  "pin",
  "remove",
  "read",
  "save",
  "has-key",
  "key-status",
  "delete-key",
  "key",
  "start",
  "send",
  "stop",
  "activity",
  "indicator-size",
  "reset-position",
  "source",
  "get-status",
])
  api[name] = (...args) => ipcRenderer.invoke(name, ...args);
for (const [method, event] of [
  ["onLive", "live"],
  ["onStatus", "status"],
  ["onControl", "control"],
])
  api[method] = (fn) => {
    const listener = (_, data) => fn(data);
    ipcRenderer.on(event, listener);
    return () => ipcRenderer.removeListener(event, listener);
  };
api.level = (value) => ipcRenderer.send("voice-level", value);
api.control = (action) => ipcRenderer.send("pill-control", action);
contextBridge.exposeInMainWorld("seyir", api);
