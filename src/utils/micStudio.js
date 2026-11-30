/**
 * Студийная обработка и мониторинг микрофона (в духе Logitech Blue VO!CE / SteelSeries Sonar).
 * Без клоунских эффектов изменения голоса — только чистая обработка речи:
 *  - Мониторинг голоса в реальном времени (вкл -> слышишь себя, выкл -> полная тишина)
 *  - Студийные пресеты (Стандарт / Broadcast / CS2 Чёткий / Тёплый)
 *  - High-Pass фильтр 85 Гц (убирает гул и задувание)
 *  - 3-полосный EQ микрофона (Низкие / Средние / Чёткость)
 *  - Компрессор (выравнивает шёпот и громкий крик)
 *  - Noise Gate (порог тишины) + Шумоподавление (ClearCast / Noise Suppression)
 */

export const MIC_PRESETS = [
  { id: 'flat', label: 'Стандарт', low: 0, mid: 0, high: 0, hpf: false, comp: false },
  { id: 'broadcast', label: 'Студийный', low: 3, mid: 1, high: 4, hpf: true, comp: true },
  { id: 'fps', label: 'Чёткий · FPS', low: -2, mid: 3, high: 5, hpf: true, comp: true },
  { id: 'warm', label: 'Тёплый', low: 5, mid: 1, high: 2, hpf: true, comp: true },
];

class MicStudioEngine {
  constructor() {
    this.ctx = null;
    this.stream = null;
    this.source = null;
    this.hpf = null;
    this.eqLow = null;
    this.eqMid = null;
    this.eqHigh = null;
    this.compressor = null;
    this.gateGain = null;
    this.boostGain = null;
    this.analyser = null;
    this.audioEl = null;
    this.gateTimer = null;

    this.monitoring = false;
    this.config = {
      presetId: 'broadcast',
      lowDb: 3,
      midDb: 1,
      highDb: 4,
      highPass: true,
      compressor: true,
      noiseSuppression: true,
      echoCancellation: false,
      noiseGateDb: -50, // -70 (выкл) .. -20 дБ
      gainBoost: 100,   // 50 .. 200 %
      inputDeviceId: '',
      outputDeviceId: '',
    };
  }

  async listDevices() {
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      return {
        inputs: all.filter((d) => d.kind === 'audioinput'),
        outputs: all.filter((d) => d.kind === 'audiooutput'),
      };
    } catch {
      return { inputs: [], outputs: [] };
    }
  }

  async startMonitoring(partialCfg = {}) {
    this.config = { ...this.config, ...partialCfg };
    await this.stopMonitoring();

    const constraints = {
      audio: {
        deviceId: this.config.inputDeviceId ? { exact: this.config.inputDeviceId } : undefined,
        echoCancellation: Boolean(this.config.echoCancellation),
        noiseSuppression: Boolean(this.config.noiseSuppression),
        autoGainControl: false,
      },
    };

    this.stream = await navigator.mediaDevices.getUserMedia(constraints);
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AudioCtx({ latencyHint: 'interactive' });

    this.source = this.ctx.createMediaStreamSource(this.stream);

    // High-Pass фильтр 85 Гц (срезает низкочастотный гул стола и дыхание)
    this.hpf = this.ctx.createBiquadFilter();
    this.hpf.type = 'highpass';
    this.hpf.frequency.value = 85;

    // 3-полосный EQ голоса
    this.eqLow = this.ctx.createBiquadFilter();
    this.eqLow.type = 'lowshelf';
    this.eqLow.frequency.value = 180;

    this.eqMid = this.ctx.createBiquadFilter();
    this.eqMid.type = 'peaking';
    this.eqMid.frequency.value = 1200;
    this.eqMid.Q.value = 1.0;

    this.eqHigh = this.ctx.createBiquadFilter();
    this.eqHigh.type = 'highshelf';
    this.eqHigh.frequency.value = 3800;

    // Динамический компрессор (Blue VO!CE style)
    this.compressor = this.ctx.createDynamicsCompressor();
    this.compressor.knee.value = 24;
    this.compressor.attack.value = 0.004;
    this.compressor.release.value = 0.16;

    // Noise Gate + усиление
    this.gateGain = this.ctx.createGain();
    this.boostGain = this.ctx.createGain();
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 256;

    const dest = this.ctx.createMediaStreamDestination();

    this.source.connect(this.hpf);
    this.hpf.connect(this.eqLow);
    this.eqLow.connect(this.eqMid);
    this.eqMid.connect(this.eqHigh);
    this.eqHigh.connect(this.compressor);
    this.compressor.connect(this.analyser);
    this.analyser.connect(this.gateGain);
    this.gateGain.connect(this.boostGain);
    this.boostGain.connect(dest);

    this.audioEl = new Audio();
    this.audioEl.srcObject = dest.stream;
    if (this.config.outputDeviceId && typeof this.audioEl.setSinkId === 'function') {
      try {
        await this.audioEl.setSinkId(this.config.outputDeviceId);
      } catch {}
    }
    await this.audioEl.play().catch(() => {});

    this.monitoring = true;
    this.applyParams();

    // Плавный Noise Gate цикл (проверяет уровень в дБ каждые 40 мс)
    const buf = new Float32Array(this.analyser.fftSize);
    this.gateTimer = setInterval(() => {
      if (!this.monitoring || !this.analyser || !this.ctx) return;
      this.analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const rms = Math.sqrt(sum / buf.length);
      const db = 20 * Math.log10(Math.max(rms, 1e-5));
      const thresh = this.config.noiseGateDb;
      const target = thresh <= -68 || db >= thresh ? 1.0 : 0.0;
      this.gateGain.gain.setTargetAtTime(target, this.ctx.currentTime, target > 0.5 ? 0.012 : 0.09);
    }, 40);
  }

  applyParams(partialCfg = {}) {
    this.config = { ...this.config, ...partialCfg };
    if (!this.monitoring || !this.ctx) return;
    const now = this.ctx.currentTime;

    this.hpf.frequency.setTargetAtTime(this.config.highPass ? 85 : 10, now, 0.02);
    this.eqLow.gain.setTargetAtTime(this.config.lowDb, now, 0.02);
    this.eqMid.gain.setTargetAtTime(this.config.midDb, now, 0.02);
    this.eqHigh.gain.setTargetAtTime(this.config.highDb, now, 0.02);

    this.compressor.threshold.setTargetAtTime(this.config.compressor ? -22 : 0, now, 0.02);
    this.compressor.ratio.setTargetAtTime(this.config.compressor ? 4.5 : 1.0, now, 0.02);

    this.boostGain.gain.setTargetAtTime(this.config.gainBoost / 100.0, now, 0.02);

    if (this.audioEl && this.config.outputDeviceId && typeof this.audioEl.setSinkId === 'function') {
      this.audioEl.setSinkId(this.config.outputDeviceId).catch(() => {});
    }
  }

  getInputLevel() {
    if (!this.monitoring || !this.analyser) return 0;
    const data = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteTimeDomainData(data);
    let sum = 0;
    for (let i = 0; i < data.length; i++) {
      const v = (data[i] - 128) / 128;
      sum += v * v;
    }
    return Math.min(100, Math.round(Math.sqrt(sum / data.length) * 280));
  }

  async stopMonitoring() {
    this.monitoring = false;
    if (this.gateTimer) {
      clearInterval(this.gateTimer);
      this.gateTimer = null;
    }
    try { this.audioEl?.pause(); } catch {}
    if (this.audioEl) this.audioEl.srcObject = null;
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.ctx) {
      await this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}

export const micStudio = new MicStudioEngine();
