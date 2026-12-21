import { t, language } from "./locale";
import React, {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createRoot } from "react-dom/client";
import {
  AudioLines,
  ArrowUp,
  ArrowUpRight,
  Globe,
  Headphones,
  History,
  MessageSquare,
  Mic,
  MicOff,
  PhoneOff,
  Monitor,
  MonitorUp,
  Plus,
  Settings2,
  Ellipsis,
  Pin,
  Trash2,
  X,
  Power,
  PanelLeft,
  ChevronRight,
} from "lucide-react";
import {
  changeLanguage,
  act,
  end,
  init,
  selectChat,
  snapshot,
  subscribe,
  update,
} from "./session";
import "./style.css";
import { ThemeSwitch, MicrophoneSettings } from "./preferences";

function Mark() {
  return (
    <i className="mark" aria-hidden="true">
      <i />
      <i />
      <i />
    </i>
  );
}
function Mascot({ talking }) {
  return (
    <div aria-hidden="true" className={"mascot" + (talking ? " talking" : "")}>
      <i />
      <i />
      <b />
    </div>
  );
}
function Indicator() {
  const [info, set] = useState({});
  useEffect(() => {
    window.seyir["get-status"]().then(set);
    return window.seyir.onStatus((next) =>
      set((prev) => (next.closing ? { ...prev, closing: true } : next)),
    );
  }, []);
  return (
    <div
      style={{ "--zoom": (info.size || 100) / 100, "--level": info.level || 0 }}
      className={
        "pill" +
        (info.closing ? " leaving" : "") +
        (info.listening || info.talking || info.level ? " listening" : "")
      }
    >
      <Mascot talking={info.talking} />

      <div className="quick">
        {[
          [
            "mute",
            info.muted ? MicOff : Mic,
            info.muted ? t("Mikrofonu aç") : t("Mikrofonu kapat"),
          ],
          info.screen
            ? ["stop", Monitor, t("Paylaşımı durdur")]
            : ["share", MonitorUp, t("Ekran paylaş")],
          ["end", PhoneOff, t("Görüşmeyi bitir")],
        ].map(([action, Icon, title]) => (
          <button
            key={action}
            aria-label={t(title, info.language)}
            onClick={() => window.seyir.control(action)}
          >
            <Icon size={16} />
          </button>
        ))}
      </div>
    </div>
  );
}
function ChatRow({ chat, active, clearDraft }) {
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const row = useRef(null);
  const menu = useRef(null);
  useEffect(() => {
    if (!open) return;
    function dismiss(e) {
      if (
        e.key === "Escape" ||
        (e.type === "pointerdown" && !row.current.contains(e.target))
      )
        setOpen(false);
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", dismiss);
    const panel = menu.current;
    panel.showPopover();
    function place() {
      const button = row.current.querySelector(".more").getBoundingClientRect();
      panel.style.left =
        Math.min(button.right + 6, innerWidth - panel.offsetWidth - 8) + "px";
      panel.style.top =
        Math.max(
          8,
          Math.min(button.top - 4, innerHeight - panel.offsetHeight - 8),
        ) + "px";
    }
    place();
    const nav = row.current.closest("nav");
    const dismissOnScroll = () => setOpen(false);
    nav.addEventListener("scroll", dismissOnScroll);
    window.addEventListener("resize", place);
    return () => {
      nav.removeEventListener("scroll", dismissOnScroll);
      window.removeEventListener("resize", place);
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", dismiss);
    };
  }, [open]);
  async function perform(remove) {
    try {
      if (remove && snapshot().id === chat.id) {
        await selectChat();
        clearDraft();
      }
      const history = remove
        ? await window.seyir.remove(chat.id)
        : await window.seyir.pin(chat.id, !chat.pinned);
      update({ history });
      setOpen(false);
    } catch (e) {
      update({ error: e.message });
    }
  }
  const Icon = chat.pinned ? Pin : MessageSquare;
  return (
    <div
      ref={row}
      className={
        "chat-row" + (active ? " current" : "") + (open ? " expanded" : "")
      }
    >
      <div className="chat-line">
        <button
          className="chat-name"
          onClick={() => {
            if (!active) {
              selectChat(chat.id);
              clearDraft();
            }
            setOpen(false);
          }}
        >
          <Icon size={15} />
          <span>{chat.title}</span>
        </button>
        <button
          className="more"
          aria-expanded={open}
          aria-label={t("Sohbet seçenekleri")}
          onClick={() => {
            setOpen(!open);
            setConfirm(false);
          }}
        >
          <Ellipsis size={17} />
        </button>
      </div>
      {open && (
        <div ref={menu} popover="manual" className="chat-actions">
          <button onClick={() => (confirm ? setOpen(false) : perform(false))}>
            <Pin size={14} />
            {confirm
              ? t("Vazgeç")
              : chat.pinned
                ? t("Sabitlemeyi kaldır")
                : t("Sabitle")}
          </button>
          <button
            className="delete"
            onClick={() => (confirm ? perform(true) : setConfirm(true))}
          >
            <Trash2 size={14} />
            {confirm ? t("Silinsin mi?") : t("Sohbeti sil")}
          </button>
        </div>
      )}
    </div>
  );
}
function CharacterSettings() {
  const [size, setSize] = useState(null);
  const [reset, setReset] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    window.seyir["indicator-size"]()
      .then(setSize)
      .catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    if (!reset) return;
    const timer = setTimeout(() => setReset(false), 1800);
    return () => clearTimeout(timer);
  }, [reset]);
  return (
    <section className="character-settings">
      <label htmlFor="character-size">
        {t("Karakter boyutu")} <output>{size ?? 100}%</output>
      </label>
      <div className="size-row">
        <input
          id="character-size"
          type="range"
          min="75"
          max="175"
          step="5"
          disabled={size === null}
          value={size ?? 100}
          onChange={(event) => {
            const next = event.target.valueAsNumber;
            setSize(next);
            window.seyir["indicator-size"](next).catch((e) =>
              setError(e.message),
            );
          }}
        />
        <div className="mini-preview" style={{ "--zoom": (size ?? 100) / 100 }}>
          <Mascot />
        </div>
      </div>
      <button
        type="button"
        onClick={async () => {
          try {
            await window.seyir["reset-position"]({
              width: window.screen.width,
              height: window.screen.height,
            });
            setReset(true);
          } catch (e) {
            setError(e.message);
          }
        }}
      >
        {reset ? t("Konum sıfırlandı") : t("Konumu varsayılana döndür")}
      </button>
      {error && <small role="alert">{error}</small>}
    </section>
  );
}
function KeyDialog({ close, inCall }) {
  const [key, setKey] = useState("");
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    window.seyir["key-status"]()
      .then((status) => {
        setSaved(status.saved);
        setError(status.error);
      })
      .catch((error) => setError(error.message));
  }, []);
  return (
    <div className="shade">
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="dialog-title"
        className="dialog"
        onKeyDown={(e) => {
          if (e.key === "Escape") close();
        }}
        onSubmit={async (e) => {
          e.preventDefault();
          if (!key.trim()) return;
          setSaving(true);
          setError("");
          try {
            await window.seyir.key(key);
            end();
            close();
          } catch (error) {
            setError(error.message);
          } finally {
            setSaving(false);
          }
        }}
      >
        <div className="row">
          <Settings2 />
          <button type="button" aria-label={t("Kapat")} onClick={close}>
            <X size={18} />
          </button>
        </div>
        <h2 id="dialog-title">{t("Ayarlar")}</h2>
        <label className="language">
          {t("Dil")}
          <select
            value={language()}
            onChange={(e) => changeLanguage(e.target.value)}
          >
            <option value="tr">Türkçe</option>
            <option value="en">English</option>
          </select>
        </label>
        <CharacterSettings />
        <MicrophoneSettings inCall={inCall} />
        <h3>{t("Gemini bağlantısı")}</h3>
        <p>
          {saved
            ? t("API anahtarın kayıtlı. Değiştirmek için yeni anahtarını gir.")
            : t(
                "Google AI Studio API anahtarını bir kez kaydet. Sonraki açılışlarda otomatik kullanılır.",
              )}
        </p>
        <label>
          {t("API anahtarı")}
          <input
            type="password"
            autoComplete="off"
            placeholder={saved ? "••••••••••••••••" : ""}
            required
            value={key}
            onChange={(e) => setKey(e.target.value)}
          />
        </label>
        <small>
          {t(
            "Ses ve paylaştığın ekran Gemini’ye gönderilir. Google ücretsiz katmandaki içerikleri ürünlerini geliştirmek için kullanabilir.",
          )}
        </small>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <button className="solid" disabled={saving || !key.trim()}>
          {saving ? t("Kaydediliyor…") : t("Anahtarı kaydet")}{" "}
          <ChevronRight size={16} />
        </button>
        {saved && (
          <button
            className="forget"
            type="button"
            disabled={saving}
            onClick={async () => {
              try {
                await window.seyir["delete-key"]();
                end();
                setSaved(false);
                setKey("");
              } catch (error) {
                setError(error.message);
              }
            }}
          >
            {t("Kayıtlı anahtarı sil")}
          </button>
        )}
      </form>
    </div>
  );
}
function CallBar({ state: s }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const tick = () =>
      setSeconds(Math.floor((Date.now() - s.callStarted) / 1000));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [s.callStarted]);
  return (
    <section className="call-bar" aria-label={t("Görüşme kontrolleri")}>
      <div className="call-status">
        <AudioLines size={22} />
        <div>
          <strong>
            {t("Görüşme sürüyor")}{" "}
            <time>
              {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
            </time>
          </strong>
          <small>
            {t(s.activity)}
            {s.screen ? t(" · Ekran paylaşılıyor") : ""}
          </small>
        </div>
      </div>
      <div className="call-controls">
        <button
          aria-label={s.muted ? t("Mikrofonu aç") : t("Mikrofonu kapat")}
          aria-pressed={s.muted}
          disabled={s.busy}
          onClick={() => act("mic")}
        >
          {s.muted ? <MicOff size={18} /> : <Mic size={18} />}
        </button>
        <button
          aria-label={s.screen ? t("Paylaşımı durdur") : t("Ekran paylaş")}
          data-start-share={s.screen ? undefined : "true"}
          aria-pressed={s.screen}
          disabled={s.busy}
          onClick={() => act("screen")}
        >
          <Monitor size={18} />
        </button>
        <button
          className="hangup"
          aria-label={t("Görüşmeyi bitir")}
          onClick={end}
        >
          <PhoneOff size={18} />
        </button>
      </div>
    </section>
  );
}
function App() {
  const s = useSyncExternalStore(subscribe, snapshot);
  const [draft, setDraft] = useState(""),
    [collapsed, collapse] = useState(false);
  const bottom = useRef(null),
    input = useRef(null);
  useEffect(() => {
    init().catch((e) => update({ error: e.message }));
  }, []);
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [s.messages]);
  async function send() {
    const text = draft.trim();
    if (text && (await act("text", text)))
      setDraft((old) => (old.trim() === text ? "" : old));
  }
  const actions = [
    [
      Monitor,
      t("Ekranla görüşme"),
      t("Ekranını paylaş, konuşmaya başla"),
      () => act("screen"),
    ],
    [
      Headphones,
      t("Görüşme başlat"),
      t("Seyir ile sesli konuş"),
      () => act("mic"),
    ],
  ];
  return (
    <div className={"layout " + (collapsed ? "collapsed" : "")}>
      <aside inert={s.needsKey || collapsed}>
        <div className="brand">
          <Mark />
          Seyir
        </div>
        <button
          className="new"
          onClick={() => {
            selectChat();
            setDraft("");
          }}
        >
          <Plus size={17} /> {t("Yeni sohbet")}
        </button>
        <div className="side-label">
          <History size={13} /> {t("SOHBET GEÇMİŞİ")}
        </div>
        <nav>
          {s.history.length ? (
            s.history.map((chat) => (
              <ChatRow
                key={chat.id}
                chat={chat}
                active={chat.id === s.id}
                clearDraft={() => setDraft("")}
              />
            ))
          ) : (
            <small>{t("Henüz sohbet yok")}</small>
          )}
        </nav>
        <button className="settings" onClick={() => update({ needsKey: true })}>
          <Settings2 size={16} /> {t("Ayarlar")}
        </button>
      </aside>
      <main inert={s.needsKey}>
        <header>
          <div>
            <button
              aria-label={t("Kenar çubuğunu aç veya kapat")}
              onClick={() => collapse(!collapsed)}
            >
              <PanelLeft size={17} />
            </button>
          </div>
          <div>
            <ThemeSwitch />
          </div>
        </header>
        {s.messages.length ? (
          <section className="thread">
            <div className="thread-inner">
              {s.messages.map((m) => (
                <article key={m.id} className={m.role}>
                  <b>{m.role === "user" ? t("Sen") : "Seyir"}</b>
                  <p>{m.text}</p>
                  {m.sources?.map((src) => (
                    <button
                      className="link"
                      key={src.uri}
                      onClick={() => window.seyir.source(src.uri)}
                    >
                      <Globe size={12} />
                      {src.title || new URL(src.uri).hostname}
                      <ArrowUpRight size={12} />
                    </button>
                  ))}
                </article>
              ))}
              <div ref={bottom} />
            </div>
          </section>
        ) : (
          <section className="welcome">
            <div className="hero">
              <div className="mascot-stage">
                <Mascot talking={s.activity === "Konuşuyor"} />
              </div>
              <div className="eyebrow">
                <span /> {t("CANLI ASİSTAN")} <span />
              </div>
              <h1>{t("Nereden başlayalım?")}</h1>
            </div>
            {!s.callStarted && (
              <div className="cards">
                {actions.map(([Icon, title, desc, fn]) => (
                  <button key={title} onClick={fn} disabled={s.busy}>
                    <div>
                      <Icon size={21} />
                      <ArrowUpRight size={15} />
                    </div>
                    <strong>{title}</strong>
                    <small>{desc}</small>
                  </button>
                ))}
              </div>
            )}
          </section>
        )}
        <footer>
          {s.callStarted && <CallBar state={s} />}
          {s.error && (
            <div role="alert" className="error">
              {t(s.error)}
              <button
                aria-label={t("Hatayı kapat")}
                onClick={() => update({ error: "" })}
              >
                <X size={14} />
              </button>
            </div>
          )}
          <div className="composer">
            <textarea
              ref={input}
              placeholder={t("Bir şey sor…")}
              aria-label={t("Mesaj")}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  send();
                }
              }}
            />
            <div className="row">
              <div className="controls">
                {!s.callStarted && (
                  <button disabled={s.busy} onClick={() => act("mic")}>
                    <Headphones size={15} /> {t("Görüşme başlat")}
                  </button>
                )}
              </div>
              <button
                className="send"
                disabled={s.busy || s.reconnecting || !draft.trim()}
                aria-label={t("Gönder")}
                onClick={send}
              >
                <ArrowUp size={19} />
              </button>
            </div>
          </div>
          {!s.callStarted && (s.connected || s.busy) && (
            <div className="meta">
              <span>
                {s.busy ? t("Bağlanıyor…") : s.thinking ? t(s.activity) : ""}
              </span>
              {s.connected && (
                <button onClick={end}>
                  <Power size={12} /> {t("Oturumu kapat")}
                </button>
              )}
            </div>
          )}
        </footer>
      </main>
      {s.needsKey && (
        <KeyDialog
          inCall={!!s.callStarted}
          close={() => update({ needsKey: false })}
        />
      )}
    </div>
  );
}
const indicator = location.hash === "#indicator";
document.body.classList.toggle("overlay", indicator);
createRoot(document.getElementById("root")).render(
  indicator ? <Indicator /> : <App />,
);
