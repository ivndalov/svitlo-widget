const URL = "https://raw.githubusercontent.com/ivndalov/svitlo-widget/main/data/schedule.json";
const CACHE_NAME = "svitlo_13_1_cache.json";

const C = {
  bgTop: new Color("#0B0F17"),
  bgBot: new Color("#151C2C"),
  cardOn: new Color("#10B981", 0.16),
  cardOff: new Color("#EF4444", 0.18),
  on: new Color("#10B981"),
  off: new Color("#EF4444"),
  amber: new Color("#FBBF24"),
  blue: new Color("#60A5FA"),
  text: new Color("#F3F4F6"),
  muted: new Color("#9CA3AF"),
  dim: new Color("#6B7280"),
  track: new Color("#263042"),
  now: new Color("#FFFFFF"),
};

const fm = FileManager.local();
const cachePath = fm.joinPath(fm.documentsDirectory(), CACHE_NAME);

async function loadData() {
  try {
    const req = new Request(URL);
    req.timeoutInterval = 10;
    const data = await req.loadJSON();
    fm.writeString(cachePath, JSON.stringify(data));
    return { data, offline: false };
  } catch (e) {
    if (fm.fileExists(cachePath)) {
      return { data: JSON.parse(fm.readString(cachePath)), offline: true };
    }
    throw e;
  }
}

function fmtHM(d) {
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function fmtUpdated(raw) {
  if (!raw) return "—";
  const d = new Date(raw);
  if (!isNaN(d.getTime())) return fmtHM(d);
  // якщо формат виду "21.12.2026 20:35"
  const m = String(raw).match(/(\d{1,2}:\d{2})/);
  return m ? m[1] : String(raw).slice(0, 16);
}

function getDayBounds(now) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
  return { start, end };
}

function getTodaySegments(outages, now) {
  const { start: dayStart, end: dayEnd } = getDayBounds(now);
  const segs = [];

  for (const o of outages) {
    const s = new Date(o.start);
    const e = new Date(o.end);
    if (isNaN(s) || isNaN(e)) continue;
    const clampedStart = new Date(Math.max(s.getTime(), dayStart.getTime()));
    const clampedEnd = new Date(Math.min(e.getTime(), dayEnd.getTime()));
    if (clampedEnd > clampedStart) {
      segs.push({ start: clampedStart, end: clampedEnd });
    }
  }
  return segs.sort((a, b) => a.start - b.start);
}

function getStatus(outages, now) {
  const sorted = outages
    .map(o => ({ start: new Date(o.start), end: new Date(o.end) }))
    .filter(o => !isNaN(o.start) && !isNaN(o.end))
    .sort((a, b) => a.start - b.start);

  for (const slot of sorted) {
    if (now >= slot.start && now < slot.end) {
      return {
        isOn: false,
        nextChange: slot.end,
        badge: "НЕМАЄ СВІТЛА",
        nextText: `Увімкнення о ${fmtHM(slot.end)}`,
      };
    }
    if (slot.start > now) {
      return {
        isOn: true,
        nextChange: slot.start,
        badge: "СВІТЛО Є",
        nextText: `Вимкнення о ${fmtHM(slot.start)}`,
      };
    }
  }
  return {
    isOn: true,
    nextChange: null,
    badge: "СВІТЛО Є",
    nextText: "Відключень не заплановано",
  };
}

function formatHours(ms) {
  const h = ms / 3600000;
  const rounded = Math.round(h * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}` : `${rounded}`.replace(".", ",");
}

function drawTimeline(segments, now) {
  const W = 316;
  const H = 44;
  const padX = 2;
  const barY = 10;
  const barH = 14;
  const barW = W - padX * 2;

  const { start: dayStart, end: dayEnd } = getDayBounds(now);
  const totalMs = dayEnd.getTime() - dayStart.getTime();

  const ctx = new DrawContext();
  ctx.size = new Size(W, H);
  ctx.opaque = false;
  ctx.respectScreenScale = true;

  // Базова шкала (світло є)
  ctx.setFillColor(C.on);
  const bgPath = new Path();
  bgPath.addRoundedRect(new Rect(padX, barY, barW, barH), 5, 5);
  ctx.addPath(bgPath);
  ctx.fillPath();

  // Сегменти відключень
  ctx.setFillColor(C.off);
  for (const seg of segments) {
    const x1 = padX + ((seg.start - dayStart) / totalMs) * barW;
    const x2 = padX + ((seg.end - dayStart) / totalMs) * barW;
    const segW = Math.max(2, x2 - x1);
    const p = new Path();
    p.addRoundedRect(new Rect(x1, barY, segW, barH), 2, 2);
    ctx.addPath(p);
    ctx.fillPath();
  }

  // Тонкі розділювачі кожні 3 години
  ctx.setFillColor(new Color("#0B0F17", 0.35));
  for (let h = 3; h < 24; h += 3) {
    const tx = padX + (h / 24) * barW;
    ctx.fillRect(new Rect(tx - 0.5, barY, 1, barH));
  }

  // Вертикальна лінія поточного часу
  const nowRatio = Math.min(1, Math.max(0, (now - dayStart) / totalMs));
  const nowX = padX + nowRatio * barW;

  ctx.setFillColor(C.now);
  const line = new Path();
  line.addRoundedRect(new Rect(nowX - 1.25, barY - 4, 2.5, barH + 8), 1.5, 1.5);
  ctx.addPath(line);
  ctx.fillPath();

  const dot = new Path();
  dot.addEllipse(new Rect(nowX - 3.5, barY - 6, 7, 7));
  ctx.addPath(dot);
  ctx.fillPath();

  // Підписи часу 00:00 → 00:00
  const labels = [
    { t: "00:00", r: 0, align: "left" },
    { t: "06:00", r: 0.25, align: "center" },
    { t: "12:00", r: 0.5, align: "center" },
    { t: "18:00", r: 0.75, align: "center" },
    { t: "00:00", r: 1, align: "right" },
  ];

  ctx.setFont(Font.mediumMonospacedSystemFont(9.5));
  ctx.setTextColor(C.muted);

  for (const l of labels) {
    const lw = 38;
    let lx = padX + l.r * barW - lw / 2;
    if (l.align === "left") {
      lx = padX;
      ctx.setTextAlignedLeft();
    } else if (l.align === "right") {
      lx = W - padX - lw;
      ctx.setTextAlignedRight();
    } else {
      ctx.setTextAlignedCenter();
    }
    ctx.drawTextInRect(l.t, new Rect(lx, barY + barH + 6, lw, 14));
  }

  return ctx.getImage();
}

const { data, offline } = await loadData();
const now = new Date();
const outages = data.outages || [];
const todaySegs = getTodaySegments(outages, now);
const status = getStatus(outages, now);

const offMs = todaySegs.reduce((sum, s) => sum + (s.end - s.start), 0);
const onMs = Math.max(0, 86400000 - offMs);

const w = new ListWidget();
const grad = new LinearGradient();
grad.colors = [C.bgTop, C.bgBot];
grad.locations = [0, 1];
w.backgroundGradient = grad;
w.setPadding(12, 14, 11, 14);

// === 1. ВЕРХНІЙ РЯДОК: статус-бейдж + черга ===
const top = w.addStack();
top.layoutHorizontally();
top.centerAlignContent();

const pill = top.addStack();
pill.layoutHorizontally();
pill.centerAlignContent();
pill.backgroundColor = status.isOn ? C.cardOn : C.cardOff;
pill.cornerRadius = 8;
pill.setPadding(3, 8, 3, 8);

const dotTxt = pill.addText("● ");
dotTxt.font = Font.systemFont(9);
dotTxt.textColor = status.isOn ? C.on : C.off;

const badgeTxt = pill.addText(status.badge);
badgeTxt.font = Font.boldSystemFont(11);
badgeTxt.textColor = status.isOn ? C.on : C.off;

top.addSpacer();

const groupTxt = top.addText(`Черга ${data.group || "13.1"}${offline ? " • офлайн" : ""}`);
groupTxt.font = Font.mediumSystemFont(11);
groupTxt.textColor = offline ? C.amber : C.muted;

w.addSpacer(8);

// === 2. ОСНОВНИЙ БЛОК: наступна подія + живий таймер ===
const mid = w.addStack();
mid.layoutHorizontally();
mid.centerAlignContent();

const nextLbl = mid.addText(status.nextText);
nextLbl.font = Font.semiboldSystemFont(16);
nextLbl.textColor = C.text;
nextLbl.lineLimit = 1;
nextLbl.minimumScaleFactor = 0.8;

mid.addSpacer();

if (status.nextChange) {
  const timer = mid.addDate(status.nextChange);
  timer.applyTimerStyle();
  timer.font = Font.boldMonospacedSystemFont(15);
  timer.textColor = status.isOn ? C.amber : C.blue;
}

w.addSpacer(8);

// === 3. ШКАЛА 00:00 → 00:00 ===
const timelineImg = w.addImage(drawTimeline(todaySegs, now));
timelineImg.resizable = true;

w.addSpacer(4);

// === 4. НИЗ: інтервали або години + час оновлення ===
const bottom = w.addStack();
bottom.layoutHorizontally();
bottom.centerAlignContent();

let summary;
if (todaySegs.length === 0) {
  summary = `Зі світлом: 24 год`;
} else if (todaySegs.length <= 2) {
  const slotsStr = todaySegs.map(s => `${fmtHM(s.start)}–${fmtHM(s.end)}`).join(", ");
  summary = `Без світла: ${slotsStr}`;
} else {
  summary = `Є ${formatHours(onMs)} год • Немає ${formatHours(offMs)} год`;
}

const sumTxt = bottom.addText(summary);
sumTxt.font = Font.systemFont(10.5);
sumTxt.textColor = C.muted;
sumTxt.lineLimit = 1;
sumTxt.minimumScaleFactor = 0.75;

bottom.addSpacer();

const updTxt = bottom.addText(`Оновл. ${fmtUpdated(data.updated_at)}`);
updTxt.font = Font.monospacedSystemFont(9.5);
updTxt.textColor = C.dim;

if (config.runsInWidget) {
  Script.setWidget(w);
} else {
  await w.presentMedium();
}
Script.complete();
