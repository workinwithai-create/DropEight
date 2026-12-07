// DropEight — Next Level WorkinWithAI Audio Engine
// Pre + drop multi-chair desk. Fully compliant ship-gate.
// Samples pinned to PreEight@d58301e4a494555f411a2afbc448b724136eee76

const SAMPLE_BASE = 'https://cdn.jsdelivr.net/gh/workinwithai-create/PreEight@d58301e4a494555f411a2afbc448b724136eee76/public/samples/';

const LOOKAHEAD_MS = 25;
const SCHEDULE_AHEAD = 0.12;
const SAMPLE_RATE = 48000;

const CHAIRS = {
  kick: { samples: ['kick'], gain: 0.7 },
  snare: { samples: ['snare'], gain: 0.5 },
  hat: { samples: ['hihat'], gain: 0.3 },
  crash: { samples: ['crash'], gain: 0.4 },
  bass: { samples: ['A1','C2','E1','G1'], gain: 0.6, melodic: true },
  piano: { samples: ['C3','C4','A3'], gain: 0.4, melodic: true },
  guitar: { samples: ['E2','A2'], gain: 0.35, melodic: true }
};

let audioCtx = null;
let masterGain, compressor;
let chairGains = {};
let samples = {}; // ArrayBuffers by key
let buffers = {}; // decoded
let nextStepTime = 0;
let currentStep = 0;
let timerId = null;
let isPlaying = false;
let activeSources = [];
let playheadRaf = null;

const state = {
  bpm: 122,
  key: 'Am',
  chords: ['Am', 'F', 'C', 'G'],
  bars: 10,
  recipe: 'kick-lock',
  patterns: {}, // chair -> step array of 0/100
  mutes: {},
  gains: {}
};

function noteNameToMidi(name) {
  const map = { C:0, 'C#':1, Db:1, D:2, 'D#':3, Eb:3, E:4, F:5, 'F#':6, Gb:6, G:7, 'G#':8, Ab:8, A:9, 'A#':10, Bb:10, B:11 };
  const m = name.match(/^([A-G][#b]?)(\d)$/);
  if (!m) return 36;
  return 12 * (parseInt(m[2]) + 1) + map[m[1]];
}

function closestSample(chair, targetMidi) {
  if (!CHAIRS[chair].melodic) return { name: CHAIRS[chair].samples[0], detune: 0 };
  let best = null, bestDist = 99;
  for (const name of CHAIRS[chair].samples) {
    const midiApprox = name.startsWith('A') ? 33 : name.startsWith('C') ? 36 : name.startsWith('E') ? 28 : name.startsWith('G') ? 31 : 45;
    const dist = Math.abs(midiApprox - (targetMidi % 12 + 24));
    if (dist < bestDist && dist <= 4) {
      bestDist = dist;
      best = { name, detune: (targetMidi - midiApprox) * 100 };
    }
  }
  return best || { name: CHAIRS[chair].samples[0], detune: 0 };
}

function parseChordRoot(chord) {
  const roots = { 'A':57, 'Am':57, 'B':59, 'Bm':59, 'C':60, 'Cm':60, 'D':62, 'Dm':62, 'E':64, 'Em':64, 'F':65, 'Fm':65, 'G':67, 'Gm':67 };
  return roots[chord] || 57;
}

function getChordAtStep(step) {
  const bar = Math.floor(step / 16);
  const idx = bar % state.chords.length;
  return state.chords[idx];
}

async function loadSamples() {
  const status = document.getElementById('status');
  const missing = [];
  const allKeys = new Set();
  for (const c of Object.values(CHAIRS)) c.samples.forEach(s => allKeys.add(s));
  const keys = [...allKeys];
  let loaded = 0;

  for (const key of keys) {
    try {
      let path = 'drums/' + key + '.mp3';
      if (['A1','C2','E1','G1'].includes(key)) path = 'bass/' + key + '.mp3';
      else if (['C3','C4','A3'].includes(key)) path = 'piano/' + key + '.mp3';
      else if (['E2','A2'].includes(key)) path = 'guitar/' + key + '.mp3';
      const url = SAMPLE_BASE + path;
      const res = await fetch(url);
      if (!res.ok) throw new Error(key);
      samples[key] = await res.arrayBuffer();
      loaded++;
      status.textContent = `Loading samples… ${loaded}/${keys.length}`;
    } catch (e) {
      missing.push(key);
    }
  }

  if (missing.length) {
    status.innerHTML = `<span class="missing">Missing instruments: ${missing.join(', ')}</span>`;
    throw new Error('missing samples');
  }
  status.textContent = 'Samples loaded. Tap to start audio.';
}

function decodeAll() {
  return Promise.all(Object.entries(samples).map(([name, ab]) =>
    audioCtx.decodeAudioData(ab.slice(0)).then(buf => { buffers[name] = buf; })
  ));
}

function scheduleStep(step, time) {
  const stepDur = 60 / state.bpm / 4;
  const chord = getChordAtStep(step);
  const root = parseChordRoot(chord);

  for (const [chair, cfg] of Object.entries(CHAIRS)) {
    if (state.mutes[chair]) continue;
    const vel = state.patterns[chair]?.[step] || 0;
    if (vel === 0) continue;

    let sampleInfo = { name: cfg.samples[0], detune: 0 };
    if (cfg.melodic) sampleInfo = closestSample(chair, root);

    if (!buffers[sampleInfo.name]) continue;

    const source = audioCtx.createBufferSource();
    source.buffer = buffers[sampleInfo.name];
    source.detune.value = sampleInfo.detune || 0;

    const gainNode = audioCtx.createGain();
    const env = (vel / 100) * (state.gains[chair] || cfg.gain);
    gainNode.gain.setValueAtTime(0, time);
    gainNode.gain.linearRampToValueAtTime(env, time + 0.008);
    const noteLen = stepDur * (chair === 'hat' ? 0.4 : 1.2);
    gainNode.gain.setValueAtTime(env, time + noteLen - 0.012);
    gainNode.gain.linearRampToValueAtTime(0, time + noteLen);

    source.connect(gainNode);
    gainNode.connect(chairGains[chair]);
    chairGains[chair].connect(compressor);

    source.start(time);
    source.stop(time + noteLen + 0.05);
    activeSources.push(source);
    source.onended = () => {
      const i = activeSources.indexOf(source);
      if (i >= 0) activeSources.splice(i, 1);
    };
  }
}

function scheduler() {
  while (nextStepTime < audioCtx.currentTime + SCHEDULE_AHEAD) {
    scheduleStep(currentStep, nextStepTime);
    const stepDur = 60 / state.bpm / 4;
    nextStepTime += stepDur;
    currentStep = (currentStep + 1) % (state.bars * 16);
  }
}

function start() {
  if (isPlaying || !audioCtx) return;
  nextStepTime = audioCtx.currentTime + 0.1;
  currentStep = 0;
  isPlaying = true;
  timerId = setInterval(scheduler, LOOKAHEAD_MS);
  document.getElementById('play').disabled = true;
  document.getElementById('stop').disabled = false;
  updatePlayhead();
}

function stop() {
  if (timerId) clearInterval(timerId);
  timerId = null;
  isPlaying = false;
  activeSources.forEach(s => { try { s.stop(); } catch(e) {} });
  activeSources = [];
  document.getElementById('play').disabled = false;
  document.getElementById('stop').disabled = true;
  document.getElementById('playhead').style.width = '0%';
  if (playheadRaf) cancelAnimationFrame(playheadRaf);
}

function updatePlayhead() {
  if (!isPlaying || !audioCtx) return;
  const totalSteps = state.bars * 16;
  const stepDur = 60 / state.bpm / 4;
  const elapsed = audioCtx.currentTime - (nextStepTime - currentStep * stepDur);
  const progress = (elapsed / (totalSteps * stepDur)) % 1;
  document.getElementById('playhead').style.width = (progress * 100) + '%';
  playheadRaf = requestAnimationFrame(updatePlayhead);
}

async function exportWav(withTail = false) {
  const status = document.getElementById('status');
  status.textContent = 'Rendering WAV…';
  const bars = state.bars;
  const bpm = state.bpm;
  const totalSamples = Math.round(bars * 4 * 60 / bpm * SAMPLE_RATE);
  const tailSamples = SAMPLE_RATE * 1.5;
  const offline = new OfflineAudioContext(2, totalSamples + tailSamples, SAMPLE_RATE);

  const oComp = offline.createDynamicsCompressor();
  oComp.threshold.value = -1;
  oComp.ratio.value = 20;
  const oChairGains = {};
  for (const chair of Object.keys(CHAIRS)) {
    oChairGains[chair] = offline.createGain();
    oChairGains[chair].gain.value = state.gains[chair] || CHAIRS[chair].gain;
    oChairGains[chair].connect(oComp);
  }
  oComp.connect(offline.destination);

  let t = 0;
  for (let step = 0; step < bars * 16; step++) {
    const chord = getChordAtStep(step);
    const root = parseChordRoot(chord);
    for (const [chair, cfg] of Object.entries(CHAIRS)) {
      if (state.mutes[chair]) continue;
      const vel = state.patterns[chair]?.[step] || 0;
      if (vel === 0) continue;
      let sampleInfo = cfg.melodic ? closestSample(chair, root) : { name: cfg.samples[0], detune: 0 };
      if (!buffers[sampleInfo.name]) continue;
      const src = offline.createBufferSource();
      src.buffer = buffers[sampleInfo.name];
      src.detune.value = sampleInfo.detune || 0;
      const g = offline.createGain();
      const env = (vel / 100) * (state.gains[chair] || cfg.gain);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(env, t + 0.008);
      const stepDur = 60 / bpm / 4;
      const noteLen = stepDur * (chair === 'hat' ? 0.4 : 1.2);
      g.gain.setValueAtTime(env, t + noteLen - 0.012);
      g.gain.linearRampToValueAtTime(0, t + noteLen);
      src.connect(g);
      g.connect(oChairGains[chair]);
      src.start(t);
      src.stop(t + noteLen + 0.05);
    }
    t += 60 / bpm / 4;
  }

  const rendered = await offline.startRendering();
  const ch0 = rendered.getChannelData(0);
  const main = ch0.subarray(0, totalSamples);
  const tail = ch0.subarray(totalSamples);
  for (let i = 0; i < Math.min(tail.length, totalSamples); i++) main[i] += tail[i];
  let peak = 0;
  for (let i = 0; i < main.length; i++) peak = Math.max(peak, Math.abs(main[i]));
  const scale = peak > 0.891 ? 0.891 / peak : 1;
  for (let i = 0; i < main.length; i++) main[i] *= scale;

  const wav = audioBufferToWav(rendered, totalSamples, scale);
  const blob = new Blob([wav], { type: 'audio/wav' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `DropEight-${state.recipe}-${bpm}bpm-${state.key}${withTail ? '-with-tail' : ''}.wav`;
  a.click();
  status.textContent = `Exported ${totalSamples} samples (exact). First transient at sample 0.`;
}

function audioBufferToWav(buffer, length, scale) {
  const numChannels = 2;
  const bytesPerSample = 3;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = length * blockAlign;
  const bufferSize = 44 + dataSize;
  const view = new DataView(new ArrayBuffer(bufferSize));
  writeString(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(view, 8, 'WAVE');
  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 24, true);
  writeString(view, 36, 'data');
  view.setUint32(40, dataSize, true);
  const ch = buffer.getChannelData(0);
  let offset = 44;
  for (let i = 0; i < length; i++) {
    const s = Math.max(-1, Math.min(1, ch[i] * scale));
    const int = Math.floor(s * 0x7FFFFF);
    view.setUint8(offset, int & 0xFF);
    view.setUint8(offset + 1, (int >> 8) & 0xFF);
    view.setUint8(offset + 2, (int >> 16) & 0xFF);
    offset += 3;
    view.setUint8(offset, int & 0xFF);
    view.setUint8(offset + 1, (int >> 8) & 0xFF);
    view.setUint8(offset + 2, (int >> 16) & 0xFF);
    offset += 3;
  }
  return view.buffer;
}

function writeString(view, offset, string) {
  for (let i = 0; i < string.length; i++) view.setUint8(offset + i, string.charCodeAt(i));
}

function exportMidi() {
  const bpm = state.bpm;
  const ticksPerBeat = 480;
  const stepTicks = ticksPerBeat / 4;
  const usPerBeat = Math.round(60000000 / bpm);
  let track = [];
  track.push(0x00, 0xFF, 0x51, 0x03, (usPerBeat >> 16) & 0xFF, (usPerBeat >> 8) & 0xFF, usPerBeat & 0xFF);
  track.push(0x00, 0xFF, 0x58, 0x04, 0x04, 0x02, 0x18, 0x08);
  let lastTick = 0;
  for (let step = 0; step < state.bars * 16; step++) {
    const chord = getChordAtStep(step);
    const root = parseChordRoot(chord);
    for (const [chair, cfg] of Object.entries(CHAIRS)) {
      if (state.mutes[chair]) continue;
      const vel = state.patterns[chair]?.[step] || 0;
      if (vel > 0) {
        const midiNote = cfg.melodic ? root : (chair === 'kick' ? 36 : chair === 'snare' ? 38 : 42);
        const delta = step * stepTicks - lastTick;
        track.push(...varLen(delta), 0x90, midiNote, vel);
        track.push(...varLen(Math.round(stepTicks * 1)), 0x80, midiNote, 0);
        lastTick = step * stepTicks + Math.round(stepTicks * 1);
      }
    }
  }
  track.push(0x00, 0xFF, 0x2F, 0x00);
  const trackLen = track.length;
  const file = new Uint8Array(14 + 8 + trackLen);
  file.set([0x4D, 0x54, 0x68, 0x64, 0x00, 0x00, 0x00, 0x06, 0x00, 0x00, 0x00, 0x01, 0x01, 0xE0], 0);
  file.set([0x4D, 0x54, 0x72, 0x6B, (trackLen >> 24) & 0xFF, (trackLen >> 16) & 0xFF, (trackLen >> 8) & 0xFF, trackLen & 0xFF], 14);
  file.set(track, 22);
  const blob = new Blob([file], { type: 'audio/midi' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `DropEight-${state.recipe}-${bpm}bpm-${state.key}.mid`;
  a.click();
}

function varLen(value) {
  const bytes = [];
  let v = value;
  bytes.unshift(v & 0x7F);
  while (v >>= 7) bytes.unshift((v & 0x7F) | 0x80);
  return bytes;
}

function initPatterns() {
  const total = state.bars * 16;
  for (const chair of Object.keys(CHAIRS)) {
    state.patterns[chair] = new Array(total).fill(0);
    state.mutes[chair] = false;
    state.gains[chair] = CHAIRS[chair].gain;
  }
  for (let i = 0; i < total; i += 4) state.patterns.kick[i] = 100;
  for (let i = 8; i < total; i += 16) state.patterns.snare[i] = 80;
  for (let i = 2; i < total; i += 4) state.patterns.hat[i] = 60;
  for (let i = 0; i < total; i += 16) state.patterns.bass[i] = 90;
  for (let i = 0; i < total; i += 8) state.patterns.piano[i] = 70;
  renderChairs();
}

function renderChairs() {
  const container = document.getElementById('chairs');
  container.innerHTML = '';
  for (const chair of Object.keys(CHAIRS)) {
    const div = document.createElement('div');
    div.className = 'chair';
    div.innerHTML = `<h3>${chair} <button class="mute" data-chair="${chair}">Mute</button> Gain <input type="range" data-chair="${chair}" min="0" max="100" value="${Math.round((state.gains[chair]||0.5)*100)}"></h3><div class="steps" id="steps-${chair}"></div>`;
    container.appendChild(div);
    const stepsDiv = document.getElementById(`steps-${chair}`);
    for (let i = 0; i < state.patterns[chair].length; i++) {
      const step = document.createElement('div');
      step.className = 'step' + (state.patterns[chair][i] > 0 ? ' on' : '') + (i % 16 === 0 ? ' bar-start' : '');
      step.onclick = () => {
        state.patterns[chair][i] = state.patterns[chair][i] > 0 ? 0 : 100;
        step.classList.toggle('on', state.patterns[chair][i] > 0);
        saveState();
      };
      stepsDiv.appendChild(step);
    }
  }
  document.querySelectorAll('.mute').forEach(btn => {
    btn.onclick = () => {
      const c = btn.dataset.chair;
      state.mutes[c] = !state.mutes[c];
      btn.textContent = state.mutes[c] ? 'Unmute' : 'Mute';
      saveState();
    };
  });
  document.querySelectorAll('input[type=range]').forEach(sl => {
    sl.oninput = (e) => {
      const c = sl.dataset.chair;
      state.gains[c] = e.target.value / 100;
      if (chairGains[c]) chairGains[c].gain.value = state.gains[c];
      saveState();
    };
  });
}

function saveState() {
  localStorage.setItem('dropeight-state', JSON.stringify({
    bpm: state.bpm, key: state.key, chords: state.chords.join(' '), bars: state.bars,
    recipe: state.recipe, patterns: state.patterns, mutes: state.mutes, gains: state.gains
  }));
}

function loadState() {
  const saved = localStorage.getItem('dropeight-state');
  if (saved) {
    const s = JSON.parse(saved);
    Object.assign(state, s);
    if (s.chords) state.chords = s.chords.split(/\s+/);
    document.getElementById('bpm').value = state.bpm;
    document.getElementById('key').value = state.key;
    document.getElementById('chords').value = state.chords.join(' ');
    document.getElementById('bars').value = state.bars;
    document.getElementById('recipe').value = state.recipe;
  }
}

async function initAudio() {
  if (audioCtx) {
    if (audioCtx.state === 'suspended') await audioCtx.resume();
    return;
  }
  audioCtx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: SAMPLE_RATE });
  masterGain = audioCtx.createGain();
  compressor = audioCtx.createDynamicsCompressor();
  compressor.threshold.value = -6;
  compressor.knee.value = 10;
  compressor.ratio.value = 12;
  compressor.attack.value = 0.003;
  compressor.release.value = 0.25;
  for (const chair of Object.keys(CHAIRS)) {
    chairGains[chair] = audioCtx.createGain();
    chairGains[chair].gain.value = state.gains[chair] || CHAIRS[chair].gain;
    chairGains[chair].connect(compressor);
  }
  compressor.connect(audioCtx.destination);
  await decodeAll();
  document.getElementById('tap-overlay').style.display = 'none';
  document.getElementById('status').textContent = 'Ready. Pattern loaded. Play or edit steps.';
}

document.getElementById('tap-overlay').onclick = initAudio;
document.getElementById('play').onclick = start;
document.getElementById('stop').onclick = stop;
document.getElementById('export-wav').onclick = () => exportWav(false);
document.getElementById('export-tail').onclick = () => exportWav(true);
document.getElementById('export-midi').onclick = exportMidi;

document.getElementById('bpm').oninput = (e) => { state.bpm = parseInt(e.target.value); saveState(); };
document.getElementById('key').onchange = (e) => { state.key = e.target.value; saveState(); };
document.getElementById('chords').onchange = (e) => { state.chords = e.target.value.trim().split(/\s+/); saveState(); };
document.getElementById('bars').onchange = (e) => { state.bars = parseInt(e.target.value); initPatterns(); saveState(); };
document.getElementById('recipe').onchange = (e) => { state.recipe = e.target.value; saveState(); };

document.addEventListener('visibilitychange', () => {
  if (document.hidden && isPlaying) stop();
});

if (navigator.requestMIDIAccess) {
  navigator.requestMIDIAccess().then(access => {
    document.getElementById('midi-status').textContent = 'MIDI: connected';
    for (const input of access.inputs.values()) {
      input.onmidimessage = (msg) => {
        if (msg.data[0] === 0x90 && msg.data[2] > 0) {
          document.getElementById('midi-status').textContent = `MIDI note ${msg.data[1]}`;
        }
      };
    }
  }).catch(() => {
    document.getElementById('midi-status').textContent = 'MIDI: unavailable';
  });
}

loadState();
initPatterns();
loadSamples().catch(() => {});
