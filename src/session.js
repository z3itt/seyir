import { t, language } from "./locale";
import { Media } from "./media";
const api = window.seyir;
const listeners = new Set();
let state = {
  language: language(),
  id: crypto.randomUUID(),
  messages: [],
  history: [],
  busy: false,
  connected: false,
  reconnecting: false,
  thinking: false,
  activity: "Hazır",
  callStarted: null,
  muted: false,
  mic: false,
  screen: false,
  error: "",
  needsKey: false,
};
export function update(values) {
  state = { ...state, ...values };
  listeners.forEach((f) => f());
}
export const snapshot = () => state;
export const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
let phase = "",
  micId = "",
  answerId = "",
  epoch = 0,
  saveTimer;
function status() {
  const activity = state.reconnecting
    ? "Yeniden bağlanıyor"
    : media.playing.size
      ? "Konuşuyor"
      : state.thinking
        ? "Yanıt hazırlıyor"
        : media.mic
          ? media.muted
            ? "Mikrofon kapalı"
            : "Dinliyor"
          : media.display
            ? "Ekranı görüyor"
            : "Hazır";
  update({
    activity,
    mic: !!media.mic,
    muted: !!media.muted,
    screen: !!media.display,
  });
  const label = media.display || media.mic ? activity : "";
  const next = label
    ? [label, state.muted, state.language, state.screen].join("/")
    : "";
  if (next !== phase) {
    phase = next;
    const { width, height } = window.screen;
    api.activity(
      label
        ? {
            label: t(label),
            screen: state.screen,
            muted: state.muted,
            language: state.language,
            talking: label === "Konuşuyor",
            listening: label === "Dinliyor",
          }
        : "",
      { width, height },
    );
  }
}
function fail(err) {
  end();
  update({
    error: String(err.message || err).replace(
      /^Error invoking remote method '[^']+': Error: /,
      "",
    ),
  });
}
const media = new Media(
  (data) => api.send(data),
  status,
  fail,
  (level) => {
    if (phase) api.level(level);
  },
);
function save() {
  clearTimeout(saveTimer);
  saveTimer = undefined;
  if (state.messages.length)
    api
      .save(state.id, state.messages)
      .then((history) => update({ history }))
      .catch((e) => update({ error: e.message }));
}
function append(role, text, id = crypto.randomUUID(), sources = []) {
  const messages = [...state.messages],
    index = messages.findIndex((m) => m.id === id);
  if (index < 0) messages.push({ role, text, id, sources });
  else {
    const old = messages[index];
    messages[index] = {
      ...old,
      text: old.text + text,
      sources: [
        ...new Map(
          [...old.sources, ...sources].map((s) => [s.uri, s]),
        ).values(),
      ],
    };
  }
  update({ messages });
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 300);
  return id;
}
export function end() {
  epoch++;
  media.stop();
  if (state.connected || state.busy) api.stop();
  micId = answerId = "";
  update({
    connected: false,
    busy: false,
    thinking: false,
    callStarted: null,
    reconnecting: false,
  });
  status();
  if (saveTimer !== undefined) save();
}
export async function selectChat(id) {
  end();
  const guard = epoch;
  const messages = id ? await api.read(id) : [];
  if (guard === epoch)
    update({ id: id || crypto.randomUUID(), messages, error: "" });
}
export async function init() {
  update({ history: await api.list() });
}
export function changeLanguage(value) {
  localStorage.setItem("language", value);
  document.documentElement.lang = value;
  update({ language: value });
  status();
}
api?.onControl((action) => {
  if (!media.display && !media.mic) return;
  if (action === "stop") media.stopScreen();
  if (action === "mute") media.toggleMute();
  if (action === "end") end();
});
api?.onLive((event) => {
  if (event.id !== state.id) return;
  if (event.closed) {
    fail(Error(event.closed));
    return;
  }
  if (event.reconnecting !== undefined) {
    update({ reconnecting: event.reconnecting });
    if (event.reconnecting) media.silence();
    status();
  }
  const c = event.content;
  if (!c) return;
  if (c.interrupted) {
    media.silence();
    answerId = micId = "";
    update({ thinking: false });
  }
  if (c.inputTranscription?.text) {
    micId = append("user", c.inputTranscription.text, micId || undefined);
    update({ thinking: true });
  }
  const text = c.outputTranscription?.text || "";
  const sources = (c.groundingMetadata?.groundingChunks || [])
    .map((s) => s.web)
    .filter((s) => s && /^https?:\/\//.test(s.uri));
  if (text || sources.length)
    answerId = append("assistant", text, answerId || undefined, sources);
  for (const p of c.modelTurn?.parts || [])
    if (p.inlineData?.mimeType?.startsWith("audio/")) media.play(p.inlineData);
  if (c.turnComplete) {
    micId = answerId = "";
    update({ thinking: false });
    save();
  }
  status();
});
export async function act(kind, text) {
  if (kind === "screen" && media.display) {
    media.stopScreen();
    return;
  }
  if (kind === "mic" && media.mic) {
    media.toggleMute();
    return;
  }
  if (state.busy || state.reconnecting) return false;
  update({ busy: true, error: "" });
  const guard = epoch;
  let stream, microphone;
  try {
    if (!state.connected && !(await api["has-key"]())) {
      update({ needsKey: true });
      return false;
    }
    if (guard !== epoch) return false;
    if (kind === "screen")
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
    if (guard !== epoch) return false;
    if (kind === "mic" || (kind === "screen" && !media.mic))
      microphone = await openMicrophone();
    if (guard !== epoch) return false;
    if (!state.connected) {
      await api.start(state.id, state.language);
      if (guard !== epoch) return false;
      update({ connected: true });
    }
    if (microphone) {
      await media.microphone(microphone);
      microphone = null;
      if (guard !== epoch) return false;
      update({ callStarted: state.callStarted || Date.now() });
    }
    if (kind === "screen") await media.screen(stream);
    if (kind === "text") {
      await api.send({
        clientContent: {
          turns: [{ role: "user", parts: [{ text }] }],
          turnComplete: true,
        },
      });
      append("user", text);
      update({ thinking: true });
      save();
    }
    stream = null;
    status();
    return true;
  } catch (e) {
    if (guard === epoch) {
      if (e.name === "NotAllowedError" || e.name === "AbortError")
        update({ error: "İzin verilmedi veya seçim iptal edildi." });
      else fail(e);
    }
    return false;
  } finally {
    stream?.getTracks().forEach((t) => t.stop());
    microphone?.getTracks().forEach((t) => t.stop());
    if (guard === epoch) update({ busy: false });
  }
}
window.addEventListener("beforeunload", save);

export async function openMicrophone(id = localStorage.getItem("microphone")) {
  const audio = { echoCancellation: true, noiseSuppression: true };
  if (id) audio.deviceId = { exact: id };
  try {
    return await navigator.mediaDevices.getUserMedia({ audio });
  } catch (error) {
    if (!id || error.name !== "OverconstrainedError") throw error;
    localStorage.removeItem("microphone");
    return openMicrophone("");
  }
}
