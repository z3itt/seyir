export class Media {
  constructor(send, changed, fail, onLevel) {
    this.onLevel = onLevel;
    this.samples = new Float32Array(1024);
    this.send = send;
    this.changed = changed;
    this.fail = fail;
    this.playing = new Set();
    this.cursor = 0;
  }
  analyser(ctx) {
    const meter = ctx.createAnalyser();
    meter.fftSize = this.samples.length;
    return meter;
  }
  measure(meter) {
    if (!meter) return 0;
    meter.getFloatTimeDomainData(this.samples);
    let sum = 0;
    for (const sample of this.samples) sum += sample * sample;
    const rms = Math.sqrt(sum / this.samples.length);
    // Map -50 to -10 dBFS onto the glow, ignoring quiet room noise.
    return Math.max(0, Math.min(1, (20 * Math.log10(rms) + 50) / 40));
  }
  meterCall() {
    if (this.timer || !this.onLevel) return;
    this.timer = setInterval(() => {
      const mic = this.muted ? 0 : this.measure(this.micMeter);
      const voice = this.playing.size ? this.measure(this.voiceMeter) : 0;
      const level = Math.round(100 * Math.max(mic, voice));
      if (level !== this.lastLevel) {
        this.lastLevel = level;
        this.onLevel(level / 100);
      }
    }, 33);
  }
  async microphone(stream) {
    this.mic = stream;
    this.muted = false;
    stream.getAudioTracks()[0].onended = () => this.stopMic();
    const ctx = (this.input = new AudioContext({ sampleRate: 16000 }));
    await ctx.audioWorklet.addModule("./mic.js");
    if (this.input !== ctx) return;
    const node = new AudioWorkletNode(ctx, "recorder");
    node.port.onmessage = ({ data }) => {
      if (this.input !== ctx) return;
      if (this.muted) data.fill(0);
      const bytes = new Uint8Array(data.buffer);
      this.send({
        realtimeInput: {
          audio: {
            data: btoa(String.fromCharCode(...bytes)),
            mimeType: "audio/pcm;rate=16000",
          },
        },
      }).catch((error) => {
        if (this.input === ctx) this.fail(error);
      });
    };
    this.micMeter = this.analyser(ctx);
    ctx
      .createMediaStreamSource(stream)
      .connect(this.micMeter)
      .connect(node)
      .connect(ctx.destination);
    this.meterCall();
    await ctx.resume();
    this.changed();
  }
  toggleMute() {
    if (!this.mic) return;
    this.muted = !this.muted;
    this.mic.getAudioTracks().forEach((track) => {
      track.enabled = !this.muted;
    });
    if (this.muted)
      this.send({ realtimeInput: { audioStreamEnd: true } }).catch(this.fail);
    this.changed();
  }
  stopMic() {
    if (!this.mic) return;
    this.mic.getTracks().forEach((t) => t.stop());
    this.mic = null;
    this.input?.close();
    this.input = null;
    this.micMeter = null;
    this.send({ realtimeInput: { audioStreamEnd: true } }).catch(() => {});
    this.changed();
  }
  async screen(stream) {
    this.display = stream;
    this.meterCall();
    stream.getVideoTracks()[0].onended = () => this.stopScreen();
    const video = document.createElement("video");
    video.muted = true;
    video.srcObject = stream;
    await video.play();
    if (this.display !== stream) return;
    const canvas = document.createElement("canvas");
    const capture = () => {
      if (!video.videoWidth || this.display !== stream) return;
      canvas.width = Math.min(1280, video.videoWidth);
      canvas.height = Math.round(
        (canvas.width * video.videoHeight) / video.videoWidth,
      );
      canvas
        .getContext("2d")
        .drawImage(video, 0, 0, canvas.width, canvas.height);
      return this.send({
        realtimeInput: {
          video: {
            mimeType: "image/jpeg",
            data: canvas.toDataURL("image/jpeg", 0.72).split(",")[1],
          },
        },
      }).catch((error) => {
        if (this.display === stream) this.fail(error);
      });
    };
    await capture();
    if (this.display === stream) this.interval = setInterval(capture, 1000);
    this.changed();
  }
  stopScreen() {
    clearInterval(this.interval);
    this.display?.getTracks().forEach((t) => t.stop());
    this.display = null;
    this.changed();
  }
  play(part) {
    const ctx = (this.output ??= new AudioContext());
    if (ctx.state === "suspended") ctx.resume();
    const bytes = Uint8Array.from(atob(part.data), (c) => c.charCodeAt(0));
    const pcm = new Int16Array(bytes.buffer);
    const rate = Number(/rate=(\d+)/.exec(part.mimeType)?.[1] || 24000);
    const buf = ctx.createBuffer(1, pcm.length, rate);
    buf.copyToChannel(
      Float32Array.from(pcm, (s) => s / 32768),
      0,
    );
    const src = ctx.createBufferSource();
    src.buffer = buf;
    if (!this.voiceMeter) {
      this.voiceMeter = this.analyser(ctx);
      this.voiceMeter.connect(ctx.destination);
    }
    src.connect(this.voiceMeter);
    this.cursor = Math.max(this.cursor, ctx.currentTime);
    src.start(this.cursor);
    this.cursor += buf.duration;
    this.playing.add(src);
    src.onended = () => {
      this.playing.delete(src);
      this.changed();
    };
    this.changed();
  }
  silence() {
    for (const src of this.playing) src.stop();
    this.playing.clear();
    this.cursor = 0;
    this.changed();
  }
  stop() {
    this.stopMic();
    this.stopScreen();
    this.silence();
    this.output?.close();
    this.output = null;
    this.voiceMeter = null;
    clearInterval(this.timer);
    this.timer = null;
    this.lastLevel = 0;
  }
}
