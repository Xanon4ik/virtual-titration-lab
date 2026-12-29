"use strict";

const $ = (id) => document.getElementById(id);
const Kw = 1e-14;
const Ka = 1.8e-5;
const DROP_ML = 0.05;
let acid = "hcl";
let challenge = false;
let stopChallenge = false;
let stopRevealed = false;
let unknownSample = null;
let lastScoreText = "";
let chart;
let lastVolume = 0;
let currentLanguage = "en";
let dropTracking = false;
let volumeLog = [];
let pendingTrackedChange = 0;
let nativeGraph = false;

const indicators = {
  phen: { name: "Phenolphthalein", low: 8.2, high: 10, colorA: "#f5f2ef", colorB: "#db6689", below: "Colorless", above: "Pink" },
  methyl: { name: "Methyl orange", low: 3.1, high: 4.4, colorA: "#d76852", colorB: "#edcf55", below: "Red", above: "Yellow" },
  bromo: { name: "Bromothymol blue", low: 6, high: 7.6, colorA: "#ead34b", colorB: "#568fca", below: "Yellow", above: "Blue" },
};

const languageText = {
  en: { workspace: "Experiment workspace", eyebrow: "CHEMISTRY / ACID–BASE", title: "Titration lab", subtitle: "Add titrant drop by drop and watch the equilibrium shift.", setup: "Experiment setup", acidSample: "Acid sample", hydrochloric: "Hydrochloric", acetic: "Acetic acid", concentration: "Concentration", volume: "Volume", baseConcentration: "NaOH concentration", indicator: "Indicator", apparatus: "Live apparatus", curve: "Titration curve", solutionPh: "SOLUTION pH", titrantAdded: "TITRANT ADDED", unknown: "Unknown sample challenge", stop: "Stop at equivalence", happenings: "What's happening now", shake: "Shake" },
  ro: { workspace: "Spațiul experimentului", eyebrow: "CHIMIE / ACIZI ȘI BAZE", title: "Laborator de titrare", subtitle: "Adaugă titrant picătură cu picătură și urmărește echilibrul.", setup: "Configurarea experimentului", acidSample: "Probă de acid", hydrochloric: "Clorhidric", acetic: "Acid acetic", concentration: "Concentrație", volume: "Volum", baseConcentration: "Concentrația NaOH", indicator: "Indicator", apparatus: "Aparatură în timp real", curve: "Curba de titrare", solutionPh: "pH-UL SOLUȚIEI", titrantAdded: "TITRANT ADĂUGAT", unknown: "Probă necunoscută", stop: "Oprește la echivalență", happenings: "Ce se întâmplă acum", shake: "Agită" },
  ru: { workspace: "Рабочее пространство", eyebrow: "ХИМИЯ / КИСЛОТЫ И ОСНОВАНИЯ", title: "Лаборатория титрования", subtitle: "Добавляйте титрант по каплям и наблюдайте за равновесием.", setup: "Параметры опыта", acidSample: "Образец кислоты", hydrochloric: "Соляная", acetic: "Уксусная кислота", concentration: "Концентрация", volume: "Объём", baseConcentration: "Концентрация NaOH", indicator: "Индикатор", apparatus: "Установка в реальном времени", curve: "Кривая титрования", solutionPh: "pH РАСТВОРА", titrantAdded: "ДОБАВЛЕНО ТИТРАНТА", unknown: "Неизвестный образец", stop: "Остановка в точке эквивалентности", happenings: "Что происходит сейчас", shake: "Встряхнуть" },
};

function inputNumber(id, fallback) {
  const value = Number.parseFloat($(id).value);
  if (!Number.isFinite(value) || value <= 0) return fallback;
  const maximum = Number($(id).max);
  const minimum = Number($(id).min);
  const bounded = Math.min(Number.isFinite(maximum) ? maximum : value, Math.max(Number.isFinite(minimum) ? minimum : 0, value));
  if (bounded !== value) $(id).value = String(bounded);
  return bounded;
}

function getValues() {
  const ca = unknownSample === null ? inputNumber("acidC", 0.1) : unknownSample;
  const va = inputNumber("acidV", 25) / 1000;
  const cb = inputNumber("baseC", 0.1);
  const vb = Number($("volume").value) / 1000;
  return { ca, va, cb, vb };
}

function strongAcidPH(ca, va, cb, vb) {
  const difference = (ca * va - cb * vb) / (va + vb);
  const root = Math.sqrt(difference * difference + 4 * Kw);
  const hydrogen = difference >= 0
    ? (difference + root) / 2
    : Kw / ((root - difference) / 2);
  return -Math.log10(hydrogen);
}

function weakAcidPH(ca, va, cb, vb) {
  const totalVolume = va + vb;
  const acidConcentration = ca * va / totalVolume;
  const sodiumConcentration = cb * vb / totalVolume;
  const chargeBalance = (hydrogen) => hydrogen + sodiumConcentration
    - Kw / hydrogen
    - acidConcentration * Ka / (Ka + hydrogen);

  let low = 1e-14;
  let high = 1;
  for (let i = 0; i < 180; i += 1) {
    const midpoint = (low + high) / 2;
    if (chargeBalance(midpoint) > 0) high = midpoint;
    else low = midpoint;
  }
  return -Math.log10((low + high) / 2);
}

function pHAt(volumeMl) {
  const { ca, va, cb } = getValues();
  const vb = volumeMl / 1000;
  return acid === "hcl" ? strongAcidPH(ca, va, cb, vb) : weakAcidPH(ca, va, cb, vb);
}

function mixHex(first, second, fraction) {
  const a = Number.parseInt(first.slice(1), 16);
  const b = Number.parseInt(second.slice(1), 16);
  const channels = [16, 8, 0].map((shift) => {
    const left = (a >> shift) & 255;
    const right = (b >> shift) & 255;
    return Math.round(left * (1 - fraction) + right * fraction).toString(16).padStart(2, "0");
  });
  return `#${channels.join("")}`;
}

function indicatorColor(pH, indicator) {
  const progress = Math.max(0, Math.min(1, (pH - indicator.low) / (indicator.high - indicator.low)));
  return mixHex(indicator.colorA, indicator.colorB, progress);
}

const transitionBand = {
  id: "transitionBand",
  beforeDatasetsDraw(instance) {
    const indicator = indicators[$("indicator").value];
    const area = instance.chartArea;
    if (!area) return;
    const top = instance.scales.y.getPixelForValue(indicator.high);
    const bottom = instance.scales.y.getPixelForValue(indicator.low);
    const context = instance.ctx;
    context.save();
    context.fillStyle = "rgba(123, 145, 125, 0.11)";
    context.fillRect(area.left, top, area.right - area.left, bottom - top);
    context.restore();
  },
};

function update() {
  const { ca, va, cb } = getValues();
  const volumeMl = Number($("volume").value);
  const maxMl = Number($("volume").max);
  const pH = pHAt(volumeMl);
  const indicator = indicators[$("indicator").value];
  const equivalenceMl = ca * va / cb * 1000;
  const color = indicatorColor(pH, indicator);

  $("ph").textContent = pH.toFixed(2);
  $("phMarker").style.left = `${Math.max(0, Math.min(100, pH / 14 * 100))}%`;
  $("volLabel").innerHTML = `${volumeMl.toFixed(2)} <small>mL</small>`;
  $("state").textContent = pH < 3 ? "Strongly acidic" : pH < 6.5 ? "Acidic" : pH < 7.5 ? "Near neutral" : pH < 11 ? "Basic" : "Strongly basic";
  const depth = Math.min(1, volumeMl / maxMl);
  const deeperColor = mixHex(color, "#425b49", depth * 0.25);
  $("beakerLiquid").style.height = `${Math.min(46, 28 + depth * 18)}%`;
  $("beakerLiquid").style.backgroundColor = deeperColor;
  $("beakerLiquid").style.opacity = String(0.84 + depth * 0.14);
  $("drop").style.setProperty("--drop-color", color);
  $("buretLiquid").style.height = `${Math.max(12, 78 - volumeMl / maxMl * 65)}%`;
  $("colorchip").style.backgroundColor = deeperColor;
  $("topdownLiquid").style.backgroundColor = deeperColor;
  $("topdownLiquid").style.opacity = String(0.84 + depth * 0.14);
  $("topViewPh").textContent = pH.toFixed(2);
  $("topViewVolume").textContent = `${volumeMl.toFixed(2)} mL`;
  $("topViewIndicator").textContent = indicator.name;
  $("indicatorName").textContent = indicator.name;
  $("indicatorRange").textContent = `Transition pH ${indicator.low}–${indicator.high.toFixed(1)}`;
  $("indicatorStatus").textContent = pH < indicator.low
    ? `${indicator.below} · below range`
    : pH > indicator.high ? `${indicator.above} · above range` : "Transition · changing";
  $("eq").textContent = challenge ? "Hidden" : `${equivalenceMl.toFixed(2)} mL`;
  $("equivHint").textContent = stopChallenge ? "Find the endpoint by color" : challenge ? "Find the endpoint from the curve" : `Equivalence ${equivalenceMl.toFixed(2)} mL`;
  $("moles").textContent = challenge ? "Hidden" : `${(ca * va * 1000).toFixed(3)} mmol`;
  $("ka").textContent = acid === "hcl" ? "—" : "1.8 × 10⁻⁵";
  $("rangeMax").textContent = `${maxMl} mL`;
  document.querySelectorAll(".burette-scale-labels span").forEach((label, index) => {
    label.textContent = String(Math.round(maxMl * index / 5));
  });
  $("volume").style.setProperty("--fill", `${volumeMl / maxMl * 100}%`);
  updateChemistryNote(ca, va, cb, volumeMl, equivalenceMl);
  $("graphCard").classList.toggle("challenge-active", stopChallenge && !stopRevealed);
  $("graphCard").classList.toggle("challenge-revealed", stopChallenge && stopRevealed);
  $("volume").disabled = stopChallenge && stopRevealed;
  ["minusDrop", "plusDrop", "plusMl"].forEach((id) => { $(id).disabled = stopChallenge && stopRevealed; });

  const xValues = new Set(Array.from({ length: 801 }, (_, index) => maxMl * index / 800));
  xValues.add(equivalenceMl);
  const localStep = acid === "hcl" ? 0.001 : 0.005;
  for (let x = Math.max(0, equivalenceMl - 0.15); x <= Math.min(maxMl, equivalenceMl + 0.15); x += localStep) xValues.add(Number(x.toFixed(4)));
  for (let x = Math.max(0, equivalenceMl - 1.5); x <= Math.min(maxMl, equivalenceMl + 1.5); x += 0.01) xValues.add(Number(x.toFixed(3)));
  const points = [...xValues].sort((a, b) => a - b).map((x) => ({ x, y: pHAt(x) }));

  if (chart) {
    chart.data.datasets[0].data = points;
    chart.data.datasets[0].segment.borderColor = (segment) => {
      const y = (segment.p0.parsed.y + segment.p1.parsed.y) / 2;
      const x = (segment.p0.parsed.x + segment.p1.parsed.x) / 2;
      const segmentColor = indicatorColor(y, indicator);
      return mixHex(segmentColor, "#425b49", Math.min(0.25, x / maxMl * 0.25));
    };
    chart.data.datasets[1].data = [{ x: volumeMl, y: pH }];
    chart.data.datasets[1].backgroundColor = deeperColor;
    chart.options.scales.x.max = maxMl;
    try {
      chart.update("none");
    } catch {
      try { chart.destroy(); } catch { /* Keep the canvas available for the native renderer. */ }
      chart = null;
      nativeGraph = true;
      drawNativeGraph(points, volumeMl, pH, indicator, maxMl, deeperColor);
    }
  } else if (nativeGraph || $("chart")) {
    drawNativeGraph(points, volumeMl, pH, indicator, maxMl, deeperColor);
  }
}

function drawNativeGraph(points, volumeMl, currentPH, indicator, maxMl, currentColor) {
  const canvas = $("chart");
  if (!canvas) return;
  const bounds = canvas.getBoundingClientRect();
  if (bounds.width < 10 || bounds.height < 10) return;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(bounds.width * ratio);
  canvas.height = Math.round(bounds.height * ratio);
  const context = canvas.getContext("2d");
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  const width = bounds.width;
  const height = bounds.height;
  const plot = { left: 40, right: width - 9, top: 9, bottom: height - 32 };
  const x = (value) => plot.left + value / maxMl * (plot.right - plot.left);
  const y = (value) => plot.bottom - value / 14 * (plot.bottom - plot.top);
  const dark = document.body.classList.contains("dark-mode");
  const grid = dark ? "#2d3b33" : "#edf0ed";
  const text = dark ? "#9aaba0" : "#929b94";

  context.clearRect(0, 0, width, height);
  context.fillStyle = dark ? "rgba(123,145,125,.13)" : "rgba(123,145,125,.11)";
  context.fillRect(plot.left, y(indicator.high), plot.right - plot.left, y(indicator.low) - y(indicator.high));
  context.font = '9px "IBM Plex Mono", monospace';
  context.fillStyle = text;
  context.strokeStyle = grid;
  context.lineWidth = 1;
  context.textAlign = "right";
  context.textBaseline = "middle";
  for (let tick = 0; tick <= 14; tick += 2) {
    const py = y(tick);
    context.beginPath(); context.moveTo(plot.left, py); context.lineTo(plot.right, py); context.stroke();
    context.fillText(String(tick), plot.left - 7, py);
  }
  const step = maxMl > 100 ? maxMl / 5 : 10;
  context.textAlign = "center";
  context.textBaseline = "top";
  for (let tick = 0; tick <= maxMl + 1e-8; tick += step) {
    const px = x(tick);
    context.beginPath(); context.moveTo(px, plot.top); context.lineTo(px, plot.bottom); context.stroke();
    context.fillText(tick.toFixed(maxMl > 100 ? 0 : 0), px, plot.bottom + 5);
  }

  for (let index = 1; index < points.length; index += 1) {
    const first = points[index - 1];
    const second = points[index];
    const midPH = (first.y + second.y) / 2;
    const segmentColor = mixHex(indicatorColor(midPH, indicator), "#425b49", Math.min(0.25, ((first.x + second.x) / 2) / maxMl * 0.25));
    context.beginPath();
    context.moveTo(x(first.x), y(first.y));
    context.lineTo(x(second.x), y(second.y));
    context.strokeStyle = segmentColor;
    context.lineWidth = 2;
    context.stroke();
  }
  context.beginPath();
  context.arc(x(volumeMl), y(currentPH), 4.5, 0, Math.PI * 2);
  context.fillStyle = currentColor;
  context.fill();
  context.lineWidth = 2;
  context.strokeStyle = dark ? "#15201a" : "#fff";
  context.stroke();

  context.fillStyle = text;
  context.font = '10px "IBM Plex Sans", sans-serif';
  context.textAlign = "center";
  context.textBaseline = "bottom";
  context.fillText("NaOH added (mL)", (plot.left + plot.right) / 2, height - 1);
  context.save();
  context.translate(10, (plot.top + plot.bottom) / 2);
  context.rotate(-Math.PI / 2);
  context.fillText("pH", 0, 0);
  context.restore();
}

function updateChemistryNote(ca, va, cb, volumeMl, equivalenceMl) {
  const acidMmol = ca * va * 1000;
  const baseMmol = cb * volumeMl;
  const balance = acidMmol - baseMmol;
  if (Math.abs(volumeMl - equivalenceMl) <= 0.025) {
    $("chemState").textContent = "Equivalence";
    $("chemText").textContent = "Acid and base have reacted in stoichiometric amounts.";
    $("chemEquation").textContent = acid === "hcl" ? "H⁺ + OH⁻ → H₂O" : "CH₃COOH + OH⁻ → CH₃COO⁻ + H₂O";
    $("chemValues").textContent = `Acid: ${acidMmol.toFixed(3)} mmol · base: ${baseMmol.toFixed(3)} mmol`;
  } else if (balance > 0 && acid === "acet" && baseMmol > 0) {
    $("chemState").textContent = "Buffer region";
    $("chemText").textContent = "Acetic acid and its conjugate base are both present, so the pH changes gradually.";
    $("chemEquation").textContent = "CH₃COOH + OH⁻ → CH₃COO⁻ + H₂O";
    $("chemValues").textContent = `CH₃COOH left: ${balance.toFixed(3)} mmol · CH₃COO⁻: ${baseMmol.toFixed(3)} mmol`;
  } else if (balance > 0) {
    $("chemState").textContent = "Excess acid";
    $("chemText").textContent = "Acid remains in the flask. Added hydroxide is consumed by neutralization.";
    $("chemEquation").textContent = "H⁺ + OH⁻ → H₂O";
    $("chemValues").textContent = `Acid excess: ${balance.toFixed(3)} mmol`;
  } else {
    $("chemState").textContent = "Excess base";
    $("chemText").textContent = "The acid is used up; additional hydroxide remains in solution.";
    $("chemEquation").textContent = "OH⁻ excess = n(NaOH) − n(acid)";
    $("chemValues").textContent = `Hydroxide excess: ${Math.abs(balance).toFixed(3)} mmol`;
  }
}

function animateDrop() {
  const drop = $("drop");
  drop.classList.remove("falling");
  void drop.offsetWidth;
  drop.classList.add("falling");
  window.setTimeout(() => {
    const spot = $("pinkSpot");
    spot.classList.remove("visible");
    void spot.offsetWidth;
    spot.classList.add("visible");
  }, 320);
  if ($("soundToggle").checked) playDropSound();
}

function playDropSound() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return;
  const audio = new AudioContextClass();
  const oscillator = audio.createOscillator();
  const gain = audio.createGain();
  oscillator.type = "sine";
  oscillator.frequency.setValueAtTime(760, audio.currentTime);
  oscillator.frequency.exponentialRampToValueAtTime(430, audio.currentTime + 0.07);
  gain.gain.setValueAtTime(0.045, audio.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.09);
  oscillator.connect(gain);
  gain.connect(audio.destination);
  oscillator.start();
  oscillator.stop(audio.currentTime + 0.1);
  oscillator.onended = () => audio.close();
}

function sampleOfTheDay() {
  const date = new Date();
  const key = `${date.getUTCFullYear()}-${date.getUTCMonth() + 1}-${date.getUTCDate()}`;
  let seed = 0;
  for (const character of key) seed = (seed * 31 + character.charCodeAt(0)) >>> 0;
  const fraction = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return 0.045 + fraction / 0xffffffff * 0.145;
}

function setUnknown(enabled, concentration = null) {
  challenge = enabled;
  unknownSample = enabled ? (concentration ?? (0.045 + Math.random() * 0.145)) : null;
  $("unknownToggle").setAttribute("aria-checked", String(enabled));
  $("unknownBox").classList.toggle("visible", enabled);
  $("acidC").disabled = enabled;
  $("unknownResult").textContent = "";
  $("answerC").value = "";
  updateVolumeLimit();
  update();
}

function setStopChallenge(enabled) {
  stopChallenge = enabled;
  stopRevealed = false;
  $("stopToggle").setAttribute("aria-checked", String(enabled));
  $("stopBox").classList.toggle("visible", enabled);
  $("finishRun").hidden = !enabled;
  $("retryRun").hidden = true;
  $("exitRun").hidden = true;
  $("runResult").textContent = "";
  $("volume").value = "0";
  lastVolume = 0;
  update();
}

function finishChallenge() {
  const { ca, va, cb } = getValues();
  const target = ca * va / cb * 1000;
  const actual = Number($("volume").value);
  const difference = actual - target;
  const dropsOff = Math.abs(difference) / DROP_ML;
  const score = Math.max(0, Math.round(100 - dropsOff * 8));
  const detail = difference >= 0
    ? `You went ${difference.toFixed(2)} mL past the target.`
    : `You stopped ${Math.abs(difference).toFixed(2)} mL before the target.`;
  lastScoreText = `Equilibrium titration: ${score}/100 — ${detail} Target ${target.toFixed(2)} mL; stopped at ${actual.toFixed(2)} mL.`;
  $("runResult").innerHTML = `<b>${score} / 100</b><br>${detail}<br>Target: ${target.toFixed(2)} mL · Your endpoint: ${actual.toFixed(2)} mL`;
  stopRevealed = true;
  $("finishRun").hidden = true;
  $("retryRun").hidden = false;
  $("exitRun").hidden = false;
  update();
}

function checkUnknownAnswer() {
  const answer = Number.parseFloat($("answerC").value);
  if (!Number.isFinite(answer) || answer <= 0) {
    $("unknownResult").textContent = "Enter a concentration above zero first.";
    return;
  }
  const error = Math.abs(answer - unknownSample) / unknownSample * 100;
  const score = Math.max(0, Math.round(100 - error * 2));
  lastScoreText = `Unknown acid sample: ${score}/100 — ${error.toFixed(1)}% error. My answer ${answer.toFixed(3)} mol/L; sample ${unknownSample.toFixed(3)} mol/L.`;
  $("unknownResult").textContent = `Sample: ${unknownSample.toFixed(3)} mol/L · percentage error: ${error.toFixed(1)}% · score ${score}/100`;
}

function setVolume(nextVolume, animate = false) {
  const max = Number($("volume").max);
  const next = Math.max(0, Math.min(max, nextVolume));
  const previous = Number($("volume").value);
  $("volume").value = next.toFixed(2);
  recordVolumeChange(previous, next);
  lastVolume = next;
  if (animate && next > previous) animateDrop();
  update();
}

function recordVolumeChange(previous, current) {
  if (!dropTracking || Math.abs(current - previous) < 0.0001) return;
  const difference = current - previous;
  if (pendingTrackedChange && Math.sign(pendingTrackedChange) !== Math.sign(difference)) pendingTrackedChange = 0;
  pendingTrackedChange += difference;
  const direction = Math.sign(pendingTrackedChange);
  const increments = Math.floor(Math.abs(pendingTrackedChange) / DROP_ML + 1e-8);
  for (let index = 1; index <= increments; index += 1) {
    const amount = direction * DROP_ML;
    const total = current - pendingTrackedChange + amount * index;
    volumeLog.push({ amount, total });
  }
  pendingTrackedChange -= direction * increments * DROP_ML;
  volumeLog = volumeLog.slice(-40);
  renderVolumeLog();
}

function setupDropTracker() {
  const controls = document.querySelector(".fine-controls");
  const toggle = document.createElement("button");
  toggle.id = "dropTrackToggle";
  toggle.type = "button";
  toggle.textContent = "Drop log";
  toggle.setAttribute("aria-expanded", "false");
  controls.append(toggle);

  const panel = document.createElement("div");
  panel.id = "dropLog";
  panel.className = "drop-log";
  panel.innerHTML = '<div><b>Drop-by-drop volume</b><span id="dropLogTotal">Total 0.00 mL</span></div><ol id="dropLogItems"><li>Add titrant to record each 0.05 mL drop.</li></ol>';
  $("volume").closest(".slider-area").append(panel);
  toggle.addEventListener("click", () => {
    dropTracking = !dropTracking;
    if (dropTracking) { volumeLog = []; pendingTrackedChange = 0; }
    toggle.setAttribute("aria-expanded", String(dropTracking));
    toggle.textContent = dropTracking ? "Hide drop log" : "Drop log";
    panel.classList.toggle("open", dropTracking);
    renderVolumeLog();
  });
}

function openTopView() {
  $("topView").hidden = false;
  $("closeTopView").focus();
}

function closeTopView() {
  $("topView").hidden = true;
  $("beakerViewTrigger").focus();
}

function renderVolumeLog() {
  $("dropLogTotal").textContent = `Total ${Number($("volume").value).toFixed(2)} mL`;
  const list = $("dropLogItems");
  list.replaceChildren();
  if (volumeLog.length === 0) {
    list.innerHTML = "<li>Add titrant to record each 0.05 mL drop.</li>";
    return;
  }
  volumeLog.slice().reverse().forEach((entry) => {
    const item = document.createElement("li");
    const sign = entry.amount >= 0 ? "+" : "−";
    item.textContent = `${sign}${Math.abs(entry.amount).toFixed(2)} mL → ${entry.total.toFixed(2)} mL`;
    list.append(item);
  });
}

function updateVolumeLimit() {
  const ca = unknownSample === null ? inputNumber("acidC", 0.1) : unknownSample;
  const va = inputNumber("acidV", 25) / 1000;
  const cb = inputNumber("baseC", 0.1);
  const equivalence = ca * va / cb * 1000;
  const max = Math.min(1000, Math.max(10, Math.ceil(equivalence * 2 / 5) * 5));
  $("volume").max = String(max);
  if (Number($("volume").value) > max) $("volume").value = String(max);
}

function setAcid(nextAcid) {
  acid = nextAcid;
  $("hclBtn").classList.toggle("active", acid === "hcl");
  $("acetBtn").classList.toggle("active", acid === "acet");
  $("hclBtn").setAttribute("aria-pressed", String(acid === "hcl"));
  $("acetBtn").setAttribute("aria-pressed", String(acid === "acet"));
  update();
}

function setupChart() {
  const context = $("chart").getContext("2d");
  chart = new Chart(context, {
    type: "line",
    data: { datasets: [
      { data: [], parsing: false, borderColor: "#788f7b", borderWidth: 2, pointRadius: 0, tension: 0.12 },
      { type: "scatter", data: [], parsing: false, backgroundColor: "#343c35", borderColor: "#fff", borderWidth: 2, pointRadius: 5, pointHoverRadius: 6 },
    ] },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      indexAxis: "x",
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: {
          title: (items) => `${items[0].parsed.x.toFixed(2)} mL`,
          label: (item) => `pH ${item.parsed.y.toFixed(2)}`,
        } },
      },
      scales: {
        x: { type: "linear", position: "bottom", reverse: false, min: 0, max: 50, title: { display: true, text: "NaOH added (mL)", color: "#858e87", font: { size: 10 } }, ticks: { color: "#9ba39c", maxTicksLimit: 6, font: { size: 9 } }, grid: { color: "#f0f2f0" }, border: { display: false } },
        y: { position: "left", reverse: false, min: 0, max: 14, title: { display: true, text: "pH", color: "#858e87", font: { size: 10 } }, ticks: { stepSize: 2, color: "#9ba39c", font: { size: 9 } }, grid: { color: "#f0f2f0" }, border: { display: false } },
      },
    },
    plugins: [transitionBand],
  });
  update();
}

$("hclBtn").addEventListener("click", () => setAcid("hcl"));
$("acetBtn").addEventListener("click", () => setAcid("acet"));
$("volume").addEventListener("input", () => {
  const current = Number($("volume").value);
  if (current - lastVolume >= DROP_ML) animateDrop();
  recordVolumeChange(lastVolume, current);
  lastVolume = current;
  update();
});
$("indicator").addEventListener("change", () => update());
["acidC", "acidV", "baseC"].forEach((id) => $(id).addEventListener("input", () => { updateVolumeLimit(); update(); }));
$("plusDrop").addEventListener("click", () => setVolume(Number($("volume").value) + DROP_ML, true));
$("minusDrop").addEventListener("click", () => setVolume(Number($("volume").value) - DROP_ML));
$("plusMl").addEventListener("click", () => setVolume(Number($("volume").value) + 1, true));
$("unknownToggle").addEventListener("click", () => {
  if (!challenge) setStopChallenge(false);
  setUnknown(!challenge);
});
$("stopToggle").addEventListener("click", () => {
  if (!stopChallenge) setUnknown(false);
  setStopChallenge(!stopChallenge);
});
$("finishRun").addEventListener("click", finishChallenge);
$("retryRun").addEventListener("click", () => setStopChallenge(true));
$("exitRun").addEventListener("click", () => setStopChallenge(false));
$("checkAnswer").addEventListener("click", checkUnknownAnswer);
$("dailySample").addEventListener("click", () => {
  setAcid("hcl");
  setUnknown(true, sampleOfTheDay());
  $("unknownResult").textContent = "Today's shared HCl sample is ready. Titrate, calculate, then check your answer.";
});
$("copyScore").addEventListener("click", async () => {
  if (!lastScoreText) {
    $("unknownResult").textContent = "Complete an answer check first.";
    return;
  }
  try {
    await navigator.clipboard.writeText(lastScoreText);
    $("copyScore").textContent = "Copied!";
  } catch {
    $("unknownResult").textContent = lastScoreText;
  }
});
$("shake").addEventListener("click", () => {
  const flask = document.querySelector(".beaker-wrap");
  const spot = $("pinkSpot");
  spot.classList.remove("visible");
  flask.classList.remove("mixing");
  void flask.offsetWidth;
  flask.classList.add("mixing");
  window.setTimeout(() => flask.classList.remove("mixing"), 1500);
});
$("showCurve").addEventListener("click", () => setStopChallenge(false));
$("beakerViewTrigger").addEventListener("click", openTopView);
$("beakerViewTrigger").addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    openTopView();
  }
});
$("closeTopView").addEventListener("click", closeTopView);
$("topView").addEventListener("click", (event) => {
  if (event.target.matches("[data-close-top]")) closeTopView();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !$("topView").hidden) closeTopView();
});
$("themeToggle").addEventListener("click", () => {
  const dark = document.body.classList.toggle("dark-mode");
  $("themeToggle").setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
  $("themeToggle").title = dark ? "Switch to light mode" : "Switch to dark mode";
  if (nativeGraph) update();
});
$("languageToggle").addEventListener("click", () => {
  const expanded = $("languageToggle").getAttribute("aria-expanded") === "true";
  $("languageToggle").setAttribute("aria-expanded", String(!expanded));
  $("languageMenu").classList.toggle("open", !expanded);
});
$("languageMenu").addEventListener("click", (event) => {
  const choice = event.target.closest("[data-language]");
  if (!choice) return;
  currentLanguage = choice.dataset.language;
  const dictionary = languageText[currentLanguage];
  document.documentElement.lang = currentLanguage;
  document.querySelectorAll("[data-i18n]").forEach((element) => {
    const translation = dictionary[element.dataset.i18n];
    if (translation) element.textContent = translation;
  });
  $("languageLabel").textContent = currentLanguage.toUpperCase();
  $("languageMenu").classList.remove("open");
  $("languageToggle").setAttribute("aria-expanded", "false");
});
document.addEventListener("click", (event) => {
  if (!event.target.closest(".language-control")) {
    $("languageMenu").classList.remove("open");
    $("languageToggle").setAttribute("aria-expanded", "false");
  }
});
$("reset").addEventListener("click", () => {
  setVolume(0);
  if (challenge) setUnknown(true);
  if (stopChallenge) setStopChallenge(true);
});

setupDropTracker();
if (window.Chart) {
  try {
    setupChart();
  } catch {
    chart = null;
    nativeGraph = true;
    update();
  }
} else {
  nativeGraph = true;
  update();
}
