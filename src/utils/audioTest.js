/**
 * Web Audio API утилиты для MCHOSE V9 Pro:
 *  - Пространственный 7.1 тест вокруг головы с учётом размера комнаты (маленькая / средняя / большая)
 *  - Прослушивание 10-полосного эквалайзера в реальном времени
 */

let sharedCtx = null;

function getAudioContext() {
  if (!sharedCtx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    sharedCtx = new AudioCtx();
  }
  if (sharedCtx.state === 'suspended') {
    sharedCtx.resume();
  }
  return sharedCtx;
}

const ROOM_PARAMS = {
  small: { radius: 1.5, decay: 0.34, echoGain: 0.08, delay: 0.03 },
  medium: { radius: 2.4, decay: 0.48, echoGain: 0.16, delay: 0.065 },
  large: { radius: 3.8, decay: 0.68, echoGain: 0.25, delay: 0.11 },
};

export function playDirectionalTone(angleDeg = 0, roomSize = 'medium') {
  const ctx = getAudioContext();
  const now = ctx.currentTime;
  const room = ROOM_PARAMS[roomSize] || ROOM_PARAMS.medium;

  const osc1 = ctx.createOscillator();
  const osc2 = ctx.createOscillator();
  const gain = ctx.createGain();
  const panner = ctx.createPanner();

  panner.panningModel = 'HRTF';
  panner.distanceModel = 'inverse';

  const rad = (angleDeg * Math.PI) / 180;
  panner.positionX.setValueAtTime(Math.sin(rad) * room.radius, now);
  panner.positionY.setValueAtTime(0, now);
  panner.positionZ.setValueAtTime(-Math.cos(rad) * room.radius, now);

  osc1.type = 'sine';
  osc2.type = 'triangle';
  osc1.frequency.setValueAtTime(523.25, now);
  osc2.frequency.setValueAtTime(783.99, now);

  gain.gain.setValueAtTime(0.001, now);
  gain.gain.exponentialRampToValueAtTime(0.22, now + 0.035);
  gain.gain.exponentialRampToValueAtTime(0.0008, now + room.decay);

  osc1.connect(gain);
  osc2.connect(gain);
  gain.connect(panner);
  panner.connect(ctx.destination);

  // Лёгкое отражение комнаты для ощущения объёма
  const delayNode = ctx.createDelay(0.3);
  const echoGain = ctx.createGain();
  delayNode.delayTime.setValueAtTime(room.delay, now);
  echoGain.gain.setValueAtTime(room.echoGain, now);
  panner.connect(delayNode);
  delayNode.connect(echoGain);
  echoGain.connect(ctx.destination);

  osc1.start(now);
  osc2.start(now);
  osc1.stop(now + room.decay + 0.05);
  osc2.stop(now + room.decay + 0.05);
}

export const EQ_BANDS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

export const EQ_PRESETS = {
  flat: { label: 'Стандарт', values: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  cs2: { label: 'Шаги · FPS', values: [-3, -2, -1, 0, 2, 3, 5, 6, 4, 2] },
  bass: { label: 'Бас', values: [6, 5, 4, 2, 0, 0, 1, 2, 2, 1] },
  vocal: { label: 'Голос', values: [-2, -2, -1, 1, 3, 5, 4, 2, 0, -1] },
  cinema: { label: 'Кино', values: [4, 3, 1, 0, -1, 1, 2, 3, 4, 3] },
};

/**
 * Проигрывает короткий аккорд через цепочку 10 BiquadFilterNode для прослушивания кривой EQ.
 */
export function playEqPreview(bandsDb) {
  const ctx = getAudioContext();
  const now = ctx.currentTime;
  const masterGain = ctx.createGain();
  masterGain.gain.setValueAtTime(0.001, now);
  masterGain.gain.exponentialRampToValueAtTime(0.16, now + 0.05);
  masterGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.85);

  let node = masterGain;
  EQ_BANDS.forEach((freq, i) => {
    const filter = ctx.createBiquadFilter();
    filter.type = 'peaking';
    filter.frequency.setValueAtTime(freq, now);
    filter.Q.setValueAtTime(1.4, now);
    filter.gain.setValueAtTime(bandsDb[i] || 0, now);
    node.connect(filter);
    node = filter;
  });
  node.connect(ctx.destination);

  [130.81, 261.63, 392.0, 523.25, 1046.5].forEach((hz) => {
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(hz, now);
    osc.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.88);
  });
}

export const SURROUND_CHANNELS = [
  { id: 'fc', label: 'Центр', short: 'C', angle: 0, x: 50, y: 11 },
  { id: 'fr', label: 'Фронт П', short: 'FR', angle: 45, x: 80, y: 24 },
  { id: 'sr', label: 'Правый', short: 'R', angle: 90, x: 90, y: 52 },
  { id: 'rr', label: 'Тыл П', short: 'RR', angle: 135, x: 78, y: 80 },
  { id: 'sub', label: 'Тыл', short: 'B', angle: 180, x: 50, y: 89 },
  { id: 'rl', label: 'Тыл Л', short: 'RL', angle: -135, x: 22, y: 80 },
  { id: 'sl', label: 'Левый', short: 'L', angle: -90, x: 10, y: 52 },
  { id: 'fl', label: 'Фронт Л', short: 'FL', angle: -45, x: 20, y: 24 },
];
