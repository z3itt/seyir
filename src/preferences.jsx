import { t, language } from "./locale";
import React, { useEffect, useState, useRef } from "react";
import { Sun, Moon, Mic } from "lucide-react";
import { openMicrophone } from "./session";

export function ThemeSwitch() {
  const [dark, setDark] = useState(localStorage.getItem("theme") === "dark");
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    localStorage.setItem("theme", document.documentElement.dataset.theme);
  }, [dark]);
  return (
    <button
      className="theme"
      type="button"
      role="switch"
      aria-label={t("Koyu tema")}
      aria-checked={dark}
      onClick={() => setDark(!dark)}
    >
      <Sun size={16} />
      <Moon size={16} />
    </button>
  );
}

export function MicrophoneSettings({ inCall }) {
  const [devices, setDevices] = useState([]);
  const [id, setId] = useState(localStorage.getItem("microphone") || "");
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState("");
  const meter = useRef(null);
  useEffect(() => {
    let active = true;
    async function refresh() {
      const inputs = await navigator.mediaDevices.enumerateDevices();
      if (active)
        setDevices(
          inputs.filter(
            (d) =>
              d.kind === "audioinput" && d.deviceId && d.deviceId !== "default",
          ),
        );
    }
    refresh().catch(() => setError(t("Mikrofon listesi alınamadı.")));
    navigator.mediaDevices.addEventListener("devicechange", refresh);
    return () => {
      active = false;
      navigator.mediaDevices.removeEventListener("devicechange", refresh);
    };
  }, [testing]);
  useEffect(() => {
    if (!testing) return;
    let active = true,
      stream,
      context,
      frame;
    async function start() {
      stream = await openMicrophone(id);
      if (!active) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      stream.getAudioTracks()[0].onended = () => setTesting(false);
      context = new AudioContext();
      const analyser = context.createAnalyser();
      context.createMediaStreamSource(stream).connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      function tick() {
        if (!active) return;
        analyser.getFloatTimeDomainData(samples);
        const rms = Math.sqrt(
          samples.reduce((sum, v) => sum + v * v, 0) / samples.length,
        );
        meter.current.value = Math.min(1, rms * 6);
        frame = requestAnimationFrame(tick);
      }
      tick();
      const list = await navigator.mediaDevices.enumerateDevices();
      if (active)
        setDevices(
          list.filter(
            (d) =>
              d.kind === "audioinput" && d.deviceId && d.deviceId !== "default",
          ),
        );
    }
    start().catch(() => {
      if (active) {
        setTesting(false);
        setError(t("Mikrofon açılamadı. Aygıtı ve erişim iznini kontrol et."));
      }
    });
    return () => {
      active = false;
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach((t) => t.stop());
      context?.close();
    };
  }, [testing, id]);
  return (
    <section className="mic-settings">
      <label>
        {t("Mikrofon")}
        <select
          value={id}
          onChange={(e) => {
            setId(e.target.value);
            localStorage.setItem("microphone", e.target.value);
            setError("");
          }}
        >
          <option value="">{t("Sistem varsayılanı")}</option>
          {devices.map((d, i) => (
            <option key={d.deviceId} value={d.deviceId}>
              {d.label || t("Mikrofon ") + (i + 1)}
            </option>
          ))}
        </select>
      </label>
      <div className="mic-test">
        <button
          type="button"
          aria-pressed={testing}
          onClick={() => {
            setError("");
            setTesting(!testing);
          }}
        >
          <Mic size={15} />
          {testing ? t("Testi durdur") : t("Mikrofonu test et")}
        </button>
        <progress
          ref={meter}
          max="1"
          value={testing ? undefined : 0}
          aria-label={t("Ses düzeyi")}
        />
      </div>
      {inCall && <small>{t("Seçim sonraki görüşmede uygulanır.")}</small>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
