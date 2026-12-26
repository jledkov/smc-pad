import {
  PAD_COUNT,
  KNOB_META,
  DEFAULT_PADS,
  defaultPadState,
  defaultKit,
  SamplerEngine
} from "./audio.js";

const SLUG = "smc-pad";
const KEYS_BOTTOM = [
  ["Digit1", "Digit2", "Digit3", "Digit4"],
  ["KeyQ", "KeyW", "KeyE", "KeyR"],
  ["KeyA", "KeyS", "KeyD", "KeyF"],
  ["KeyZ", "KeyX", "KeyC", "KeyV"]
];
const KEY_LABEL = {
  Digit1: "1", Digit2: "2", Digit3: "3", Digit4: "4",
  KeyQ: "Q", KeyW: "W", KeyE: "E", KeyR: "R",
  KeyA: "A", KeyS: "S", KeyD: "D", KeyF: "F",
  KeyZ: "Z", KeyX: "X", KeyC: "C", KeyV: "V"
};

const engine = new SamplerEngine();

const state = {
  kits: [],
  kitId: null,
  bank: 0,
  selected: 0,
  learn: false,
  learnTarget: null,
  autoFollow: true,
  midiMap: factoryMap(),
  midiOk: false,
  midiPorts: [],
  midiPort: "all",
  monitor: "MIDI idle",
  playedOnce: false,
  deferredInstall: null
};

function factoryMap() {
  return {
    notes: Array.from({ length: PAD_COUNT }, (_, i) => 36 + i),
    ccs: [30, 31, 32, 33, 34, 35, 36, 37]
  };
}

function lsGet(k) {
  try { return localStorage.getItem(SLUG + "." + k); } catch (e) { return null; }
}
function lsSet(k, v) {
  try { v == null ? localStorage.removeItem(SLUG + "." + k) : localStorage.setItem(SLUG + "." + k, v); } catch (e) {}
}

function uid() {
  return "kit-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function currentKit() {
  return state.kits.find((k) => k.id === state.kitId) || state.kits[0];
}

function padIndexFromView(viewPad) {
  return state.bank * 16 + viewPad;
}

/* ---------- IndexedDB ---------- */
function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(SLUG, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("kits")) db.createObjectStore("kits", { keyPath: "id" });
      if (!db.objectStoreNames.contains("samples")) db.createObjectStore("samples");
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGetAll(store) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readonly");
    const req = tx.objectStore(store).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut(store, value, key) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    const req = key === undefined ? tx.objectStore(store).put(value) : tx.objectStore(store).put(value, key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(store, key) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readonly");
    const req = tx.objectStore(store).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbDel(store, key) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    const req = tx.objectStore(store).delete(key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

function sampleKey(kitId, pad) {
  return kitId + ":" + pad;
}

async function persistKit() {
  const kit = currentKit();
  if (!kit) return;
  kit.knobs = engine.knobs.slice();
  try { await idbPut("kits", kit); } catch (e) {}
  try { await idbPut("meta", state.kitId, "kitId"); } catch (e) {}
}

async function persistMidi() {
  try { await idbPut("meta", state.midiMap, "midiMap"); } catch (e) {}
  try { await idbPut("meta", { autoFollow: state.autoFollow, midiPort: state.midiPort }, "settings"); } catch (e) {}
}

async function loadSampleIntoEngine(kitId, pad) {
  try {
    const rec = await idbGet("samples", sampleKey(kitId, pad));
    if (rec && rec.buffer) {
      const audio = await engine.decode(rec.buffer);
      engine.setBuffer(pad, audio);
      return rec.name || null;
    }
  } catch (e) {}
  engine.restorePad(pad);
  return null;
}

async function loadKitAudio(kit) {
  for (let i = 0; i < PAD_COUNT; i++) {
    if (kit.pads[i].custom) await loadSampleIntoEngine(kit.id, i);
    else engine.restorePad(i);
  }
}

/* ---------- DOM refs filled on boot ---------- */
const $ = (id) => document.getElementById(id);

function flashPad(index, vel) {
  const bank = index < 16 ? 0 : 1;
  if (bank !== state.bank) return;
  const view = index % 16;
  const el = document.querySelector('.pad[data-view="' + view + '"]');
  if (!el) return;
  el.style.setProperty("--vel", String(Math.max(0.25, vel)));
  el.classList.add("is-hit");
  clearTimeout(el._hit);
  el._hit = setTimeout(() => el.classList.remove("is-hit"), 140);
}

async function ensureAudio() {
  await engine.unlock();
}

async function hitPad(index, velocity, fromMidi) {
  await ensureAudio();
  const kit = currentKit();
  if (!kit) return;
  const pad = kit.pads[index];
  const vel = engine.trigger(index, velocity == null ? 110 : velocity, pad);
  flashPad(index, vel || 0.8);
  state.selected = index;
  if (fromMidi && state.autoFollow) {
    const bank = index < 16 ? 0 : 1;
    if (bank !== state.bank) {
      state.bank = bank;
      renderPads();
      renderUtility();
    }
  }
  renderInspector();
  markPlayed();
}

function markPlayed() {
  if (state.playedOnce) return;
  state.playedOnce = true;
  maybeShowInstall();
}

/* ---------- Render ---------- */
function renderPads() {
  const kit = currentKit();
  const root = $("pads");
  root.innerHTML = "";
  const order = [12, 13, 14, 15, 8, 9, 10, 11, 4, 5, 6, 7, 0, 1, 2, 3];
  order.forEach((view) => {
    const index = padIndexFromView(view);
    const pad = kit.pads[index];
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pad" + (state.selected === index ? " is-selected" : "") + (state.learn && state.learnTarget === "pad:" + index ? " is-learn" : "");
    btn.dataset.view = String(view);
    btn.dataset.pad = String(index);
    btn.setAttribute("aria-pressed", state.selected === index ? "true" : "false");
    const keyRow = 3 - Math.floor(view / 4);
    const keyCol = view % 4;
    const code = KEYS_BOTTOM[keyRow][keyCol];
    btn.innerHTML =
      '<span class="pad__num ds-t-label">PAD ' + (index + 1) + "</span>" +
      '<span class="pad__name">' + escapeHtml(pad.name) + "</span>" +
      '<span class="pad__key ds-muted">' + KEY_LABEL[code] + "</span>";
    btn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      onPadPress(index, e);
    });
    btn.addEventListener("dragover", (e) => { e.preventDefault(); btn.classList.add("is-drop"); });
    btn.addEventListener("dragleave", () => btn.classList.remove("is-drop"));
    btn.addEventListener("drop", (e) => {
      e.preventDefault();
      btn.classList.remove("is-drop");
      handleFiles(e.dataTransfer.files, index);
    });
    root.appendChild(btn);
  });
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function knobAngle(v) {
  return -135 + v * 270;
}

function renderKnobs() {
  const root = $("knobs");
  root.innerHTML = "";
  const order = [6, 7, 4, 5, 2, 3, 0, 1];
  order.forEach((i) => {
    const meta = KNOB_META[i];
    const v = engine.knobs[i];
    const wrap = document.createElement("div");
    wrap.className = "knob" + (state.learn && state.learnTarget === "knob:" + i ? " is-learn" : "");
    wrap.dataset.knob = String(i);
    wrap.innerHTML =
      '<button type="button" class="knob__dial" aria-label="' + meta.name + '" aria-valuemin="0" aria-valuemax="127" aria-valuenow="' + Math.round(v * 127) + '">' +
      '<svg viewBox="0 0 64 64" aria-hidden="true">' +
      '<circle class="knob__track" cx="32" cy="32" r="26"></circle>' +
      '<circle class="knob__arc" cx="32" cy="32" r="26" pathLength="100" stroke-dasharray="' + (v < 0.01 ? "0 100" : (v * 75) + " 100") + '" transform="rotate(135 32 32)"></circle>' +
      '<circle class="knob__cap" cx="32" cy="32" r="18"></circle>' +
      '<line class="knob__ptr" x1="32" y1="32" x2="32" y2="16" transform="rotate(' + knobAngle(v) + ' 32 32)"></line>' +
      "</svg></button>" +
      '<div class="knob__meta"><span class="ds-t-label">K' + meta.id + "</span> " + meta.short + "</div>" +
      (i === 7 ? '<div class="meter" id="meter" aria-hidden="true"><span></span></div>' : "");
    const dial = wrap.querySelector(".knob__dial");
    bindKnob(dial, i);
    wrap.addEventListener("pointerdown", () => {
      if (state.learn) {
        state.learnTarget = "knob:" + i;
        setLearnHint("Turn a knob on the SMC-Pad to bind K" + meta.id);
        renderKnobs();
      }
    });
    root.appendChild(wrap);
  });
}

function bindKnob(dial, index) {
  let dragging = false;
  let startY = 0;
  let startV = 0;
  dial.addEventListener("pointerdown", (e) => {
    if (state.learn) return;
    dragging = true;
    startY = e.clientY;
    startV = engine.knobs[index];
    dial.setPointerCapture(e.pointerId);
    ensureAudio();
  });
  dial.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const next = startV + (startY - e.clientY) / 160;
    setKnob(index, next);
  });
  dial.addEventListener("pointerup", () => { dragging = false; persistKit(); });
  dial.addEventListener("dblclick", (e) => {
    e.preventDefault();
    setKnob(index, KNOB_META[index].def);
    persistKit();
  });
  dial.addEventListener("wheel", (e) => {
    e.preventDefault();
    setKnob(index, engine.knobs[index] + (e.deltaY < 0 ? 0.03 : -0.03));
    persistKit();
  }, { passive: false });
}

function setKnob(index, value) {
  engine.setKnob(index, value);
  const wrap = document.querySelector('.knob[data-knob="' + index + '"]');
  if (!wrap) return;
  const v = engine.knobs[index];
  const arc = wrap.querySelector(".knob__arc");
  const ptr = wrap.querySelector(".knob__ptr");
  const dial = wrap.querySelector(".knob__dial");
  if (arc) arc.setAttribute("stroke-dasharray", (v < 0.01 ? "0 100" : (v * 75) + " 100"));
  if (ptr) ptr.setAttribute("transform", "rotate(" + knobAngle(v) + " 32 32)");
  if (dial) dial.setAttribute("aria-valuenow", String(Math.round(v * 127)));
}

function renderUtility() {
  $("bank-a").setAttribute("aria-pressed", state.bank === 0 ? "true" : "false");
  $("bank-b").setAttribute("aria-pressed", state.bank === 1 ? "true" : "false");
  $("learn").setAttribute("aria-pressed", state.learn ? "true" : "false");
  $("follow").setAttribute("aria-checked", state.autoFollow ? "true" : "false");
  const kit = currentKit();
  const sel = $("kit-select");
  sel.innerHTML = "";
  state.kits.forEach((k) => {
    const o = document.createElement("option");
    o.value = k.id;
    o.textContent = k.name;
    if (k.id === state.kitId) o.selected = true;
    sel.appendChild(o);
  });
  $("kit-name").textContent = kit ? kit.name : "";
  $("midi-status").textContent = state.midiOk
    ? (state.midiPorts.length ? "MIDI · " + (portLabel()) : "MIDI · no ports")
    : (navigator.requestMIDIAccess ? "MIDI · click to enable" : "MIDI · Chrome needed");
  $("midi-monitor").textContent = state.monitor;
  const portSel = $("midi-port");
  const prev = state.midiPort;
  portSel.innerHTML = '<option value="all">All Inputs</option>';
  state.midiPorts.forEach((p) => {
    const o = document.createElement("option");
    o.value = p.id;
    o.textContent = p.name || p.id;
    portSel.appendChild(o);
  });
  portSel.value = [...portSel.options].some((o) => o.value === prev) ? prev : "all";
  $("chrome-note").hidden = !!navigator.requestMIDIAccess;
  $("learn-hint").hidden = !state.learn;
}

function portLabel() {
  if (state.midiPort === "all") {
    const hit = state.midiPorts.find((p) => /SMC|M-VAVE|SINCO/i.test(p.name || ""));
    return hit ? hit.name : "All Inputs";
  }
  const p = state.midiPorts.find((x) => x.id === state.midiPort);
  return p ? p.name : "MIDI";
}

function renderInspector() {
  const kit = currentKit();
  const pad = kit.pads[state.selected];
  $("insp-title").textContent = "PAD " + (state.selected + 1);
  $("insp-name").value = pad.name;
  $("insp-vol").value = String(Math.round(pad.volume * 100));
  $("insp-vol-val").textContent = Math.round(pad.volume * 100) + "%";
  $("insp-pitch").value = String(pad.pitch);
  $("insp-pitch-val").textContent = (pad.pitch > 0 ? "+" : "") + pad.pitch + " st";
  $("insp-trim").value = String(Math.round(pad.trim * 100));
  $("insp-trim-val").textContent = Math.round(pad.trim * 100) + "%";
  $("insp-decay").value = String(Math.round(pad.decay * 100));
  $("insp-decay-val").textContent = Math.round(pad.decay * 100) + "%";
  $("insp-vel").setAttribute("aria-checked", pad.velocity ? "true" : "false");
  ["off", "A", "B"].forEach((g) => {
    $("choke-" + g).setAttribute("aria-pressed", pad.choke === g ? "true" : "false");
  });
}

function renderAll() {
  renderKnobs();
  renderPads();
  renderUtility();
  renderInspector();
}

function setLearnHint(text) {
  $("learn-hint").hidden = false;
  $("learn-hint").textContent = text;
}

/* ---------- Pad press / files ---------- */
function onPadPress(index) {
  if (state.learn) {
    state.learnTarget = "pad:" + index;
    state.selected = index;
    setLearnHint("Hit the matching pad on the SMC-Pad to bind PAD " + (index + 1));
    renderPads();
    renderInspector();
    return;
  }
  hitPad(index, 110, false);
}

async function handleFiles(fileList, startIndex) {
  const files = [...fileList].filter((f) => /audio|\.wav$|\.mp3$|\.ogg$|\.flac$|\.m4a$/i.test(f.type + f.name));
  if (!files.length) return;
  await ensureAudio();
  const kit = currentKit();
  for (let i = 0; i < files.length; i++) {
    const pad = startIndex + i;
    if (pad >= PAD_COUNT) break;
    const file = files[i];
    const buf = await file.arrayBuffer();
    try {
      const audio = await engine.decode(buf);
      engine.setBuffer(pad, audio);
      kit.pads[pad].custom = true;
      kit.pads[pad].name = file.name.replace(/\.[^.]+$/, "");
      await idbPut("samples", { buffer: buf, name: kit.pads[pad].name, type: file.type }, sampleKey(kit.id, pad));
    } catch (e) {
      state.monitor = "Could not decode " + file.name;
    }
  }
  await persistKit();
  renderPads();
  renderInspector();
}

/* ---------- MIDI ---------- */
let midiAccess = null;

function noteName(n) {
  const names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  return names[n % 12] + (Math.floor(n / 12) - 1);
}

function findPadByNote(note) {
  return state.midiMap.notes.indexOf(note);
}
function findKnobByCc(cc) {
  return state.midiMap.ccs.indexOf(cc);
}

function onMidiMessage(ev) {
  const data = ev.data;
  if (!data || data.length < 2) return;
  const status = data[0];
  const cmd = status & 0xf0;
  const port = ev.target;
  if (state.midiPort !== "all" && port && port.id !== state.midiPort) return;

  if (cmd === 0x90 && data[2] > 0) {
    const note = data[1];
    const vel = data[2];
    state.monitor = (port && port.name ? port.name : "MIDI") + " · Note " + note + " · v" + vel;
    $("midi-monitor").textContent = state.monitor;
    if (state.learn && state.learnTarget && state.learnTarget.startsWith("pad:")) {
      const pad = Number(state.learnTarget.slice(4));
      state.midiMap.notes[pad] = note;
      state.learnTarget = null;
      persistMidi();
      setLearnHint("Bound PAD " + (pad + 1) + " to note " + note + " (" + noteName(note) + ")");
      renderPads();
      return;
    }
    const pad = findPadByNote(note);
    if (pad >= 0) hitPad(pad, vel, true);
    return;
  }

  if (cmd === 0xb0 && data.length > 2) {
    const cc = data[1];
    const val = data[2];
    state.monitor = (port && port.name ? port.name : "MIDI") + " · CC " + cc + " · " + val;
    $("midi-monitor").textContent = state.monitor;
    if (state.learn && state.learnTarget && state.learnTarget.startsWith("knob:")) {
      const knob = Number(state.learnTarget.slice(5));
      state.midiMap.ccs[knob] = cc;
      state.learnTarget = null;
      persistMidi();
      setLearnHint("Bound K" + (knob + 1) + " to CC " + cc);
      renderKnobs();
      return;
    }
    const knob = findKnobByCc(cc);
    if (knob >= 0) applyCc(knob, val);
  }
}

const knobPickup = {};
function applyCc(knob, val) {
  let next;
  if (val === 1 || val === 127) {
    const dir = val === 1 ? 1 : -1;
    next = engine.knobs[knob] + dir * 0.02;
  } else {
    next = val / 127;
    const prev = knobPickup[knob];
    if (prev != null && Math.abs(next - engine.knobs[knob]) > 0.12 && Math.abs(prev - engine.knobs[knob]) > 0.12) {
      knobPickup[knob] = next;
      return;
    }
  }
  knobPickup[knob] = next;
  setKnob(knob, next);
  persistKit();
}

function bindMidiPorts() {
  if (!midiAccess) return;
  state.midiPorts = [...midiAccess.inputs.values()];
  midiAccess.inputs.forEach((input) => {
    input.onmidimessage = onMidiMessage;
  });
  if (state.midiPort === "all") {
    const hit = state.midiPorts.find((p) => /SMC|M-VAVE|SINCO/i.test(p.name || ""));
    if (hit && state.midiPorts.length === 1) state.midiPort = hit.id;
  }
  renderUtility();
}

async function enableMidi() {
  if (!navigator.requestMIDIAccess) {
    state.midiOk = false;
    renderUtility();
    return;
  }
  try {
    midiAccess = await navigator.requestMIDIAccess({ sysex: false });
    state.midiOk = true;
    midiAccess.onstatechange = bindMidiPorts;
    bindMidiPorts();
  } catch (e) {
    state.midiOk = false;
    renderUtility();
  }
}

/* ---------- Keyboard ---------- */
function viewFromCode(code) {
  for (let r = 0; r < 4; r++) {
    const c = KEYS_BOTTOM[r].indexOf(code);
    if (c >= 0) {
      const viewPad = (3 - r) * 4 + c;
      return viewPad;
    }
  }
  return -1;
}

function onKey(e) {
  if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
  if (e.code === "Tab" || e.code === "BracketLeft" || e.code === "BracketRight") {
    e.preventDefault();
    if (e.repeat) return;
    if (e.code === "BracketLeft") state.bank = 0;
    else if (e.code === "BracketRight") state.bank = 1;
    else state.bank = state.bank ? 0 : 1;
    renderPads();
    renderUtility();
    return;
  }
  const view = viewFromCode(e.code);
  if (view < 0) return;
  e.preventDefault();
  if (e.repeat) return;
  hitPad(padIndexFromView(view), 110, false);
}

/* ---------- Kits ---------- */
async function switchKit(id) {
  state.kitId = id;
  const kit = currentKit();
  engine.knobs = (kit.knobs || KNOB_META.map((k) => k.def)).slice();
  engine.applyKnobs();
  await loadKitAudio(kit);
  await persistKit();
  renderAll();
}

async function newKit() {
  const kit = defaultKit(uid(), "Kit " + (state.kits.length + 1));
  state.kits.push(kit);
  await idbPut("kits", kit);
  await switchKit(kit.id);
}

async function renameKit() {
  const kit = currentKit();
  const name = prompt("Kit name", kit.name);
  if (!name) return;
  kit.name = name.trim() || kit.name;
  await persistKit();
  renderUtility();
}

async function deleteKit() {
  if (state.kits.length < 2) return;
  if (!confirm("Delete this kit?")) return;
  const id = state.kitId;
  for (let i = 0; i < PAD_COUNT; i++) {
    try { await idbDel("samples", sampleKey(id, i)); } catch (e) {}
  }
  try { await idbDel("kits", id); } catch (e) {}
  state.kits = state.kits.filter((k) => k.id !== id);
  await switchKit(state.kits[0].id);
}

async function resetKit() {
  if (!confirm("Reset this kit to the built-in sounds?")) return;
  const kit = currentKit();
  kit.pads = Array.from({ length: PAD_COUNT }, (_, i) => defaultPadState(i));
  kit.knobs = KNOB_META.map((k) => k.def);
  for (let i = 0; i < PAD_COUNT; i++) {
    engine.restorePad(i);
    try { await idbDel("samples", sampleKey(kit.id, i)); } catch (e) {}
  }
  engine.knobs = kit.knobs.slice();
  engine.applyKnobs();
  await persistKit();
  renderAll();
}

/* ---------- Export / Import ---------- */
function bufToB64(buf) {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}
function b64ToBuf(b64) {
  const s = atob(b64);
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return bytes.buffer;
}

async function exportKits() {
  const samples = {};
  for (const kit of state.kits) {
    for (let i = 0; i < PAD_COUNT; i++) {
      const rec = await idbGet("samples", sampleKey(kit.id, i));
      if (rec && rec.buffer) samples[kit.id + ":" + i] = { name: rec.name, type: rec.type, data: bufToB64(rec.buffer) };
    }
  }
  const blob = new Blob([JSON.stringify({ kits: state.kits, kitId: state.kitId, midiMap: state.midiMap, samples })], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "smc-pad-kits.json";
  a.click();
  URL.revokeObjectURL(a.href);
}

async function importKits(file) {
  const text = await file.text();
  const data = JSON.parse(text);
  if (!data.kits || !data.kits.length) return;
  state.kits = data.kits;
  for (const kit of state.kits) await idbPut("kits", kit);
  if (data.midiMap) {
    state.midiMap = data.midiMap;
    await persistMidi();
  }
  if (data.samples) {
    for (const [key, rec] of Object.entries(data.samples)) {
      await idbPut("samples", { buffer: b64ToBuf(rec.data), name: rec.name, type: rec.type }, key);
    }
  }
  await switchKit(data.kitId || state.kits[0].id);
}

/* ---------- Settings / theme ---------- */
function bindSettings() {
  const root = document.documentElement;
  const theme = $("theme");
  const accent = $("accent");
  const ACCENTS = ["red", "orange", "green", "blue", "violet", "pink", "mono"];
  function mark(group, pred) {
    group.querySelectorAll("[role=radio]").forEach((b) => b.setAttribute("aria-checked", pred(b) ? "true" : "false"));
  }
  mark(theme, (b) => b.dataset.v === (lsGet("theme") || "auto"));
  theme.addEventListener("click", (e) => {
    const b = e.target.closest("[data-v]");
    if (!b) return;
    if (b.dataset.v === "auto") { root.removeAttribute("data-theme"); lsSet("theme", null); }
    else { root.setAttribute("data-theme", b.dataset.v); lsSet("theme", b.dataset.v); }
    mark(theme, (x) => x === b);
  });
  ACCENTS.forEach((a) => {
    const b = document.createElement("button");
    b.setAttribute("role", "radio");
    b.dataset.v = a;
    b.textContent = a[0].toUpperCase() + a.slice(1);
    accent.appendChild(b);
  });
  mark(accent, (b) => b.dataset.v === (root.getAttribute("data-accent") || "red"));
  accent.addEventListener("click", (e) => {
    const b = e.target.closest("[data-v]");
    if (!b) return;
    root.setAttribute("data-accent", b.dataset.v);
    lsSet("accent", b.dataset.v);
    mark(accent, (x) => x === b);
  });
}

function showPanel(name) {
  $("play").hidden = name !== "play";
  $("settings").hidden = name !== "settings";
  document.querySelectorAll("#pivot [role=tab]").forEach((t) => {
    t.setAttribute("aria-selected", t.dataset.panel === name ? "true" : "false");
  });
}

/* ---------- Install ---------- */
function maybeShowInstall() {
  if (window.matchMedia("(display-mode: standalone)").matches) return;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  if (ios && !window.navigator.standalone) {
    $("install-hint").hidden = false;
    $("install-hint").textContent = "Share, then Add to Home Screen";
    return;
  }
  if (state.deferredInstall) $("install-btn").hidden = false;
}

/* ---------- Inspector bindings ---------- */
function bindInspector() {
  const kitPad = () => currentKit().pads[state.selected];
  $("insp-name").addEventListener("change", () => {
    kitPad().name = $("insp-name").value.trim() || DEFAULT_PADS[state.selected].name;
    persistKit();
    renderPads();
  });
  const bindRange = (id, key, scale, after) => {
    $(id).addEventListener("input", () => {
      kitPad()[key] = Number($(id).value) / scale;
      after();
      renderInspector();
    });
    $(id).addEventListener("change", persistKit);
  };
  bindRange("insp-vol", "volume", 100, () => {});
  $("insp-pitch").addEventListener("input", () => {
    kitPad().pitch = Number($("insp-pitch").value);
    renderInspector();
  });
  $("insp-pitch").addEventListener("change", persistKit);
  bindRange("insp-trim", "trim", 100, () => {});
  bindRange("insp-decay", "decay", 100, () => {});
  $("insp-vel").addEventListener("click", () => {
    kitPad().velocity = !kitPad().velocity;
    persistKit();
    renderInspector();
  });
  ["off", "A", "B"].forEach((g) => {
    $("choke-" + g).addEventListener("click", () => {
      kitPad().choke = g;
      persistKit();
      renderInspector();
    });
  });
  $("insp-load").addEventListener("click", () => $("file-one").click());
  $("insp-restore").addEventListener("click", async () => {
    const kit = currentKit();
    const i = state.selected;
    kit.pads[i] = defaultPadState(i);
    engine.restorePad(i);
    try { await idbDel("samples", sampleKey(kit.id, i)); } catch (e) {}
    await persistKit();
    renderPads();
    renderInspector();
  });
  $("file-one").addEventListener("change", (e) => {
    handleFiles(e.target.files, state.selected);
    e.target.value = "";
  });
}

/* ---------- Meter loop ---------- */
function meterLoop() {
  const meter = $("meter");
  if (meter) {
    const peak = engine.readPeak();
    meter.firstElementChild.style.transform = "scaleY(" + Math.min(1, peak) + ")";
  }
  requestAnimationFrame(meterLoop);
}

/* ---------- Boot ---------- */
async function boot() {
  bindSettings();
  bindInspector();

  document.querySelectorAll("#pivot [role=tab]").forEach((t) => {
    t.addEventListener("click", () => showPanel(t.dataset.panel));
  });

  $("bank-a").addEventListener("click", () => { state.bank = 0; renderPads(); renderUtility(); });
  $("bank-b").addEventListener("click", () => { state.bank = 1; renderPads(); renderUtility(); });
  $("learn").addEventListener("click", () => {
    state.learn = !state.learn;
    state.learnTarget = null;
    setLearnHint(state.learn ? "MIDI Learn: click a pad or knob, then use the hardware" : "");
    $("learn-hint").hidden = !state.learn;
    renderAll();
  });
  $("reset-map").addEventListener("click", () => {
    state.midiMap = factoryMap();
    persistMidi();
    state.monitor = "MIDI map reset to SMC-Pad defaults";
    renderUtility();
  });
  $("follow").addEventListener("click", () => {
    state.autoFollow = !state.autoFollow;
    persistMidi();
    renderUtility();
  });
  $("kit-select").addEventListener("change", () => switchKit($("kit-select").value));
  $("kit-new").addEventListener("click", newKit);
  $("kit-rename").addEventListener("click", renameKit);
  $("kit-delete").addEventListener("click", deleteKit);
  $("kit-reset").addEventListener("click", resetKit);
  $("midi-port").addEventListener("change", () => {
    state.midiPort = $("midi-port").value;
    persistMidi();
    renderUtility();
  });
  $("midi-status").addEventListener("click", () => { enableMidi(); ensureAudio(); });
  $("export-kits").addEventListener("click", exportKits);
  $("import-kits").addEventListener("change", (e) => {
    if (e.target.files[0]) importKits(e.target.files[0]);
    e.target.value = "";
  });
  $("install-btn").addEventListener("click", async () => {
    if (!state.deferredInstall) return;
    state.deferredInstall.prompt();
    await state.deferredInstall.userChoice;
    state.deferredInstall = null;
    $("install-btn").hidden = true;
  });

  document.addEventListener("keydown", onKey);
  document.addEventListener("pointerdown", () => { ensureAudio(); }, { once: true });

  const face = $("faceplate");
  face.addEventListener("dragover", (e) => e.preventDefault());
  face.addEventListener("drop", (e) => {
    if (e.target.closest(".pad")) return;
    e.preventDefault();
    handleFiles(e.dataTransfer.files, state.bank * 16);
  });

  $("status-line").textContent = "Rendering starter kit…";
  await engine.loadDefaults();
  $("status-line").textContent = "";

  try {
    const kits = await idbGetAll("kits");
    const savedId = await idbGet("meta", "kitId");
    const midiMap = await idbGet("meta", "midiMap");
    const settings = await idbGet("meta", "settings");
    if (midiMap && midiMap.notes) state.midiMap = midiMap;
    if (settings) {
      if (typeof settings.autoFollow === "boolean") state.autoFollow = settings.autoFollow;
      if (settings.midiPort) state.midiPort = settings.midiPort;
    }
    if (kits.length) {
      state.kits = kits;
      state.kitId = savedId && kits.some((k) => k.id === savedId) ? savedId : kits[0].id;
    }
  } catch (e) {}

  if (!state.kits.length) {
    const kit = defaultKit("default", "Default Kit");
    state.kits = [kit];
    state.kitId = kit.id;
    try { await idbPut("kits", kit); } catch (e) {}
  }

  const kit = currentKit();
  if (kit.knobs) engine.knobs = kit.knobs.slice();
  engine.applyKnobs();
  await loadKitAudio(kit);
  renderAll();
  enableMidi();
  meterLoop();

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    state.deferredInstall = e;
    if (state.playedOnce) maybeShowInstall();
  });

  window.SMC_PAD = {
    state,
    engine,
    hitPad,
    handleFiles,
    currentKit
  };
}

boot().catch((err) => {
  const line = document.getElementById("status-line");
  if (line) line.textContent = "Could not start audio: " + err.message;
  console.error(err);
});
