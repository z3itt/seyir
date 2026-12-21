const WebSocket = require("ws");
const endpoint =
  "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";

function connect({ language, key, history, lookup, notify }) {
  let ws, handle, reconnectTimer;
  let connected = false;
  let retries = 0;
  let timer;
  const send = (packet) => {
    if (!connected) {
      // Fresh media arrives continuously after a reconnect. Never replay stale audio.
      if (packet.realtimeInput) return;
      throw Error("Bağlantı yenileniyor. Biraz sonra tekrar gönder.");
    }
    ws.send(JSON.stringify(packet));
  };
  let settled = false;
  let closedByApp = false;
  let resolveReady, rejectReady;
  const ready = new Promise((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });
  function open() {
    connected = false;
    ws = new WebSocket(endpoint, {
      headers: { "x-goog-api-key": key },
      handshakeTimeout: 15000,
    });
    timer = setTimeout(() => ws.terminate(), 20000);
    ws.on("open", () =>
      ws.send(
        JSON.stringify({
          setup: {
            model: "models/gemini-live-1",
            generationConfig: { responseModalities: ["AUDIO"] },
            contextWindowCompression: { slidingWindow: {} },
            sessionResumption: handle ? { handle } : {},
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            systemInstruction: {
              parts: [
                {
                  text:
                    "Sen Seyir adlı bir Linux masaüstü asistanısın. " +
                    (language === "en"
                      ? "Respond briefly in English."
                      : "Türkçe ve kısa yanıt ver.") +
                    " Soruyu yanıtlamak için güncel bilgiye, kaynaklara veya doğrulamaya ihtiyaç duyduğunda Google Search aracını kendiliğinden kullan. Kullanıcının ayrıca arama istemesini veya düğmeye basmasını bekleme. Kullanıcı eski konuşmaları sorarsa sohbet_ara aracını kullan. Aşağıdaki JSON seçili sohbetin önceki iletilerini içerir. " +
                    JSON.stringify(history).slice(-18000),
                },
              ],
            },
            tools: [
              { googleSearch: {} },
              {
                functionDeclarations: [
                  {
                    name: "sohbet_ara",
                    description: "Yerel konuşmalarda sözcük ara.",
                    parameters: {
                      type: "OBJECT",
                      properties: { kelime: { type: "STRING" } },
                      required: ["kelime"],
                    },
                  },
                ],
              },
            ],
          },
        }),
      ),
    );
    ws.on("message", (raw) => {
      let packet;
      try {
        packet = JSON.parse(raw);
      } catch {
        return;
      }
      if (packet.setupComplete) {
        clearTimeout(timer);
        settled = true;
        connected = true;
        retries = 0;
        resolveReady();
        notify({ reconnecting: false });
      }
      if (packet.sessionResumptionUpdate) {
        const update = packet.sessionResumptionUpdate;
        handle = update.resumable ? update.newHandle || handle : undefined;
      }
      if (packet.goAway && handle) {
        ws.close(1000);
        return;
      }
      if (packet.serverContent) notify({ content: packet.serverContent });
      if (packet.toolCall?.functionCalls) {
        const functionResponses = packet.toolCall.functionCalls.map((call) => ({
          id: call.id,
          name: call.name,
          response: {
            results:
              call.name === "sohbet_ara"
                ? lookup(String(call.args?.kelime || ""))
                : [],
          },
        }));
        send({ toolResponse: { functionResponses } });
      }
    });
    let reason = "";
    ws.on("error", (e) => {
      reason = e.message;
    });
    ws.on("close", (code, detail) => {
      clearTimeout(timer);
      const error =
        "Gemini bağlantısı kapandı (" +
        code +
        "). " +
        (reason || detail.toString()).slice(0, 320);
      connected = false;
      if (closedByApp) return;
      if (settled && handle && retries < 3 && code !== 1008) {
        retries++;
        notify({ reconnecting: true });
        reconnectTimer = setTimeout(open, retries * 1000);
        return;
      }
      if (!settled) rejectReady(Error(error));
      notify({ closed: error });
    });
  }
  open();
  return {
    ready,
    send,
    close() {
      closedByApp = true;
      connected = false;
      clearTimeout(timer);
      clearTimeout(reconnectTimer);
      if (!settled) rejectReady(Error("Görüşme iptal edildi."));
      ws.terminate();
    },
  };
}
module.exports = { connect };
