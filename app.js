// Tschick Counter PWA - alles lokal/offline
// Datenmodell: history = [{d:"YYYY-MM-DD", c:number}]
// Settings: dailyGoal, mode, packPrice, cigsPerPack

const $ = (id) => document.getElementById(id);

const STORAGE_KEY = "tschick-counter:v1";

const DEFAULT_STATE = {
    settings: {
        dailyGoal: 10,
        mode: "balanced", // balanced | hardcore | off
        packPrice: 8.0,
        cigsPerPack: 20
    },
    history: [],
    smokeEvents: [], // ISO datetime entries for each logged cigarette
    xp: 0,
    level: 1,
    lastCigaretteAt: null, // ISO datetime string
    lastAction: null // {date, prevCount, prevLastCigaretteAt, prevSmokeEvents}
};

function todayISO() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
}

function parseISO(s) {
    // local date (avoid timezone shifts)
    const [y, m, d] = s.split("-").map(Number);
    return new Date(y, m - 1, d);
}

function daysBetween(aISO, bISO) {
    const a = parseISO(aISO);
    const b = parseISO(bISO);
    const ms = (b - a);
    return Math.round(ms / (24 * 60 * 60 * 1000));
}

function lastNDaysISO(n) {
    const out = [];
    const now = new Date();
    for (let i = n - 1; i >= 0; i--) {
        const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
        const y = dt.getFullYear();
        const m = String(dt.getMonth() + 1).padStart(2, "0");
        const d = String(dt.getDate()).padStart(2, "0");
        out.push(`${y}-${m}-${d}`);
    }
    return out;
}

function loadState() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return structuredClone(DEFAULT_STATE);
        const s = JSON.parse(raw);

        // basic migrations/sanity
        if (!s.settings || typeof s.settings !== "object") s.settings = {};
        s.settings = { ...structuredClone(DEFAULT_STATE.settings), ...s.settings };
        if (!Array.isArray(s.history)) s.history = [];
        if (!Array.isArray(s.smokeEvents)) s.smokeEvents = [];
        if (typeof s.xp !== "number") s.xp = 0;
        if (typeof s.level !== "number") s.level = 1;
        if (typeof s.lastCigaretteAt !== "string") s.lastCigaretteAt = null;
        if (!Number.isFinite(Number(s.settings.dailyGoal))) s.settings.dailyGoal = DEFAULT_STATE.settings.dailyGoal;
        if (!["balanced", "hardcore", "off"].includes(s.settings.mode)) s.settings.mode = DEFAULT_STATE.settings.mode;
        if (!Number.isFinite(Number(s.settings.packPrice))) s.settings.packPrice = DEFAULT_STATE.settings.packPrice;
        if (!Number.isFinite(Number(s.settings.cigsPerPack)) || Number(s.settings.cigsPerPack) <= 0) {
            s.settings.cigsPerPack = DEFAULT_STATE.settings.cigsPerPack;
        }

        return s;
    } catch {
        return structuredClone(DEFAULT_STATE);
    }
}

function saveState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function getCountForDate(iso) {
    const row = state.history.find(x => x.d === iso);
    return row ? row.c : 0;
}

function dateFromDateTimeISO(iso) {
    const dt = new Date(iso);
    if (!Number.isFinite(dt.getTime())) return null;
    return isoFromDate(dt);
}

function setCountForDate(iso, count) {
    count = Math.max(0, Math.floor(count));
    const row = state.history.find(x => x.d === iso);
    if (row) row.c = count;
    else state.history.push({ d: iso, c: count });

    // keep history sorted
    state.history.sort((a, b) => a.d.localeCompare(b.d));
}

function addToToday(delta) {
    const iso = todayISO();
    const prev = getCountForDate(iso);
    const next = Math.max(0, prev + delta);
    state.lastAction = {
        date: iso,
        prevCount: prev,
        prevLastCigaretteAt: state.lastCigaretteAt,
        prevSmokeEvents: state.smokeEvents.slice()
    };
    adjustSmokeEvents(next - prev, iso);
    if (next > prev) state.lastCigaretteAt = new Date().toISOString();
    setCountForDate(iso, next);
    applyGamification(prev, next);
    saveState();
    render();
}

function setTodayExplicit(count) {
    const iso = todayISO();
    const prev = getCountForDate(iso);
    state.lastAction = {
        date: iso,
        prevCount: prev,
        prevLastCigaretteAt: state.lastCigaretteAt,
        prevSmokeEvents: state.smokeEvents.slice()
    };
    adjustSmokeEvents(count - prev, iso);
    if (count > prev) state.lastCigaretteAt = new Date().toISOString();
    setCountForDate(iso, count);
    applyGamification(prev, count);
    saveState();
    render();
}

function undoLast() {
    const a = state.lastAction;
    if (!a) return;
    setCountForDate(a.date, a.prevCount);
    state.lastCigaretteAt = a.prevLastCigaretteAt ?? null;
    if (Array.isArray(a.prevSmokeEvents)) state.smokeEvents = a.prevSmokeEvents;
    state.lastAction = null;
    saveState();
    render();
}

function adjustSmokeEvents(delta, targetDateISO) {
    if (!Number.isFinite(delta) || delta === 0) return;
    if (!Array.isArray(state.smokeEvents)) state.smokeEvents = [];

    if (delta > 0) {
        const nowISO = new Date().toISOString();
        for (let i = 0; i < delta; i++) state.smokeEvents.push(nowISO);
        return;
    }

    let remove = Math.abs(delta);
    for (let i = state.smokeEvents.length - 1; i >= 0 && remove > 0; i--) {
        const eventDateISO = dateFromDateTimeISO(state.smokeEvents[i]);
        if (eventDateISO === targetDateISO) {
            state.smokeEvents.splice(i, 1);
            remove--;
        }
    }
    while (remove > 0 && state.smokeEvents.length > 0) {
        state.smokeEvents.pop();
        remove--;
    }
}

function sumLastDays(n) {
    const days = lastNDaysISO(n);
    let sum = 0;
    for (const d of days) sum += getCountForDate(d);
    return sum;
}

function avgLastDays(n) {
    return sumLastDays(n) / n;
}

function isoFromDate(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
}

function lastWeekMonToSun() {
    const now = new Date();
    const monBasedDay = (now.getDay() + 6) % 7; // Mon=0..Sun=6
    const currentWeekMonday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - monBasedDay);
    const start = new Date(currentWeekMonday.getFullYear(), currentWeekMonday.getMonth(), currentWeekMonday.getDate() - 7);

    const days = [];
    for (let i = 0; i < 7; i++) {
        const dt = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
        days.push(isoFromDate(dt));
    }
    return days;
}

function avgLastWeekMonToSun() {
    const days = lastWeekMonToSun();
    let sum = 0;
    for (const d of days) sum += getCountForDate(d);
    return sum / 7;
}

function sumCurrentWeek() {
    const now = new Date();
    const monBasedDay = (now.getDay() + 6) % 7; // Mon=0..Sun=6
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - monBasedDay);
    let sum = 0;
    for (let i = 0; i <= monBasedDay; i++) {
        const dt = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
        sum += getCountForDate(isoFromDate(dt));
    }
    return sum;
}

function sumCurrentMonth() {
    const now = new Date();
    const first = new Date(now.getFullYear(), now.getMonth(), 1);
    const dayOfMonth = now.getDate();
    let sum = 0;
    for (let i = 0; i < dayOfMonth; i++) {
        const dt = new Date(first.getFullYear(), first.getMonth(), first.getDate() + i);
        sum += getCountForDate(isoFromDate(dt));
    }
    return sum;
}

function totalCigarettes() {
    return state.history.reduce((acc, row) => acc + (Number(row.c) || 0), 0);
}

function totalCost() {
    const packPrice = Number(state.settings.packPrice) || 0;
    const cigsPerPack = Math.max(1, Math.floor(Number(state.settings.cigsPerPack) || 20));
    return (totalCigarettes() / cigsPerPack) * packPrice;
}

function formatCurrencyEUR(value) {
    return new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(value || 0);
}

function topAndLeastDay() {
    if (!state.history.length) return { max: null, min: null };
    let max = state.history[0];
    let min = state.history[0];
    for (const row of state.history) {
        if (row.c > max.c) max = row;
        if (row.c < min.c) min = row;
    }
    return { max, min };
}

function weekdayAggregates() {
    const names = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
    const totals = Array.from({ length: 7 }, (_, i) => ({ name: names[i], count: 0, days: 0 }));
    for (const row of state.history) {
        const dt = parseISO(row.d);
        const idx = dt.getDay();
        totals[idx].count += row.c;
        totals[idx].days += 1;
    }
    return totals;
}

function topWeekdayStats() {
    const weekdays = weekdayAggregates();
    if (!weekdays.some((w) => w.days > 0)) return null;
    let top = weekdays[0];
    for (const w of weekdays) if (w.count > top.count) top = w;
    const avg = top.days > 0 ? top.count / top.days : 0;
    return { name: top.name, avg, total: top.count, weekdays };
}

function daypartLabel(index) {
    const from = String(index * 2).padStart(2, "0");
    const to = String(index * 2 + 1).padStart(2, "0");
    return `${from}-${to}`;
}

function daypartAggregates() {
    const parts = Array.from({ length: 12 }, (_, i) => ({ label: daypartLabel(i), count: 0 }));
    for (const eventISO of state.smokeEvents) {
        const dt = new Date(eventISO);
        if (!Number.isFinite(dt.getTime())) continue;
        const idx = Math.floor(dt.getHours() / 2);
        parts[idx].count += 1;
    }
    return parts;
}

function topDaypartStats() {
    const parts = daypartAggregates();
    if (!parts.some((p) => p.count > 0)) return null;
    let top = parts[0];
    for (const p of parts) if (p.count > top.count) top = p;
    return { label: `${top.label} Uhr`, total: top.count, parts };
}

function renderBarList(containerId, items) {
    const root = $(containerId);
    if (!root) return;
    root.innerHTML = "";
    const max = Math.max(1, ...items.map((x) => x.count));
    for (const item of items) {
        const row = document.createElement("div");
        row.className = "bar-row";
        row.innerHTML = `
            <div class="bar-label">${item.label}</div>
            <div class="bar-track"><div class="bar-fill" style="width:${Math.round((item.count / max) * 100)}%"></div></div>
            <div class="bar-value">${item.count}</div>
        `;
        root.appendChild(row);
    }
}

function formatDuration(ms) {
    if (!Number.isFinite(ms) || ms < 1000) return "0 Sek";
    const total = Math.floor(ms / 1000);
    const d = Math.floor(total / 86400);
    const h = Math.floor((total % 86400) / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;

    const parts = [];
    if (d > 0) parts.push(`${d} Tag${d === 1 ? "" : "e"}`);
    if (h > 0) parts.push(`${h} Std`);
    if (m > 0) parts.push(`${m} Min`);
    if (d === 0 && h === 0 && m === 0) parts.push(`${s} Sek`);
    return parts.slice(0, 2).join(" ");
}

function currentPauseMs() {
    if (!state.lastCigaretteAt) return null;
    const last = new Date(state.lastCigaretteAt).getTime();
    if (!Number.isFinite(last)) return null;
    return Math.max(0, Date.now() - last);
}

function longestPauseMs() {
    const smokingDays = state.history
        .filter((x) => x.c > 0)
        .map((x) => x.d)
        .sort((a, b) => a.localeCompare(b));

    if (smokingDays.length === 0 && !state.lastCigaretteAt) return null;

    let maxMs = 0;
    for (let i = 1; i < smokingDays.length; i++) {
        const gapDays = Math.max(0, daysBetween(smokingDays[i - 1], smokingDays[i]) - 1);
        maxMs = Math.max(maxMs, gapDays * 24 * 60 * 60 * 1000);
    }

    const current = currentPauseMs();
    if (current !== null) maxMs = Math.max(maxMs, current);
    return maxMs;
}

function renderSinceLast() {
    const el = $("sinceLastText");
    if (!el) return;
    const ms = currentPauseMs();
    el.textContent = ms === null
        ? "Seit letzter Tschick: keine erfasst"
        : `Seit letzter Tschick: ${formatDuration(ms)}`;
}

function peakAllTime() {
    if (!state.history.length) return { c: 0, d: null };
    let best = state.history[0];
    for (const r of state.history) if (r.c > best.c) best = r;
    return { c: best.c, d: best.d };
}

function streakUnderGoal() {
    const goal = Number(state.settings.dailyGoal) || 0;
    if (goal <= 0) return 0;

    // count consecutive days up to today where count <= goal
    let streak = 0;
    const days = lastNDaysISO(365); // enough
    for (let i = days.length - 1; i >= 0; i--) {
        const d = days[i];
        if (getCountForDate(d) <= goal) streak++;
        else break;
    }
    return streak;
}

/**
 * Gamification: XP/Level/Badges
 * Idee:
 *  - weniger ist besser. XP gibt es "für Reduktion" (oder fürs Einhalten des Ziels).
 *  - pro Änderung vergleichen wir prev->next am selben Tag.
 */
function applyGamification(prev, next) {
    const mode = state.settings.mode || "balanced";
    if (mode === "off") return;

    const goal = Number(state.settings.dailyGoal) || 0;

    // Base XP: wenn man reduziert, gib XP. Erhöhen gibt wenig/keine XP.
    let xpGain = 0;

    if (next < prev) {
        // Reduktion belohnen
        const diff = prev - next;
        xpGain += diff * (mode === "hardcore" ? 6 : 4);
    } else if (next > prev) {
        // optional: kleine "Tracking XP", damit man nicht cheatet durch -/+
        xpGain += 1;
    }

    // Bonus: Ziel eingehalten (bei jedem Update prüfen)
    if (goal > 0 && next <= goal) xpGain += (mode === "hardcore" ? 3 : 2);

    state.xp = Math.max(0, Math.floor(state.xp + xpGain));
    recomputeLevel();
}

function xpForLevel(lvl) {
    // leicht ansteigend
    // Level 1->2: 50, dann +25 je Level
    return 50 + (lvl - 1) * 25;
}

function recomputeLevel() {
    let lvl = state.level || 1;
    let xp = state.xp || 0;

    while (xp >= xpForLevel(lvl)) {
        xp -= xpForLevel(lvl);
        lvl++;
    }
    // keep "total xp" stored, but we need progress inside level for UI
    state.level = lvl;
}

/**
 * For UI: compute XP progress within current level
 */
function xpProgress() {
    let lvl = 1;
    let xp = state.xp || 0;
    while (xp >= xpForLevel(lvl)) {
        xp -= xpForLevel(lvl);
        lvl++;
    }
    return { lvl, inLevel: xp, need: xpForLevel(lvl) };
}

function badges() {
    // simple local achievements
    const iso = todayISO();
    const today = getCountForDate(iso);
    const goal = Number(state.settings.dailyGoal) || 0;

    const s7 = sumLastDays(7);
    const s30 = sumLastDays(30);
    const st = streakUnderGoal();

    const list = [
        { id: "first", name: "Erster Eintrag", ok: state.history.length > 0 },
        { id: "zero", name: "0-Day", ok: today === 0 && state.history.length > 0 },
        { id: "goal", name: "Ziel eingehalten", ok: goal > 0 && today <= goal },
        { id: "streak3", name: "Streak 3", ok: st >= 3 },
        { id: "streak7", name: "Streak 7", ok: st >= 7 },
        { id: "weekLow", name: "7 Tage ≤ Ziel (Sum)", ok: goal > 0 && s7 <= goal * 7 },
        { id: "monthLow", name: "30 Tage ≤ Ziel (Sum)", ok: goal > 0 && s30 <= goal * 30 },
        { id: "lvl5", name: "Level 5", ok: (state.level || 1) >= 5 },
        { id: "lvl10", name: "Level 10", ok: (state.level || 1) >= 10 }
    ];
    return list;
}

// ---- Chart ----
function drawChart() {
    const canvas = $("chart");
    const ctx = canvas.getContext("2d");
    const w = canvas.width, h = canvas.height;

    // clear
    ctx.clearRect(0, 0, w, h);

    const days = lastNDaysISO(14);
    const values = days.map(d => getCountForDate(d));
    const maxV = Math.max(1, ...values);

    // padding
    const padL = 34, padR = 12, padT = 16, padB = 30;
    const innerW = w - padL - padR;
    const innerH = h - padT - padB;

    // grid
    ctx.globalAlpha = 0.6;
    ctx.strokeStyle = "rgba(255,255,255,0.14)";
    ctx.lineWidth = 1;

    const steps = 4;
    for (let i = 0; i <= steps; i++) {
        const y = padT + (innerH * i / steps);
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(w - padR, y);
        ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // y labels (0 and max)
    ctx.fillStyle = "rgba(255,255,255,0.65)";
    ctx.font = "12px system-ui";
    ctx.textAlign = "right";
    ctx.fillText(String(maxV), padL - 6, padT + 4);
    ctx.fillText("0", padL - 6, padT + innerH + 4);

    // bars
    const barW = innerW / values.length;
    ctx.fillStyle = "rgba(98,168,255,0.55)";

    values.forEach((v, i) => {
        const x = padL + i * barW + 4;
        const bw = Math.max(6, barW - 8);
        const bh = (v / maxV) * innerH;
        const y = padT + innerH - bh;

        roundRect(ctx, x, y, bw, bh, 8);
        ctx.fill();
    });

    // x labels: show 3 labels (old, mid, today)
    ctx.fillStyle = "rgba(255,255,255,0.55)";
    ctx.textAlign = "center";
    const labelIdx = [0, 6, 13];
    for (const i of labelIdx) {
        const d = days[i].slice(5); // MM-DD
        const x = padL + i * barW + barW / 2;
        ctx.fillText(d, x, h - 10);
    }

    $("chartNote").textContent = `Max in 14 Tagen: ${maxV}`;
}

function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}

function drawHomeArc(progressRatio, overAverage) {
    const arc = $("counterArcProgress");
    const track = $("counterArcTrack");
    if (!arc || !track) return;

    const length = arc.getTotalLength();
    const clamped = Math.max(0, Math.min(1, progressRatio));
    const visible = length * clamped;

    arc.style.strokeDasharray = `${length}`;
    arc.style.strokeDashoffset = `${Math.max(0, length - visible)}`;
    arc.style.stroke = overAverage ? "rgba(255, 92, 122, .9)" : "rgba(57, 217, 138, .9)";
}

// ---- UI Render ----
function render() {
    const iso = todayISO();
    const today = getCountForDate(iso);
    $("countToday").textContent = String(today);
    $("homeToday").textContent = String(today);
    $("homeWeek").textContent = String(sumCurrentWeek());
    $("homeMonth").textContent = String(sumCurrentMonth());
    $("homeTotal").textContent = String(totalCigarettes());
    $("homeCostText").textContent = formatCurrencyEUR(totalCost());

    // Stats
    const s7 = sumLastDays(7);
    const s30 = sumLastDays(30);
    $("sum7").textContent = String(s7);
    $("sum30").textContent = String(s30);
    $("avg7").textContent = `Ø ${avgLastDays(7).toFixed(1)}/Tag`;
    $("avg30").textContent = `Ø ${avgLastDays(30).toFixed(1)}/Tag`;

    const pk = peakAllTime();
    $("peak").textContent = String(pk.c);
    $("peakDate").textContent = pk.d ? pk.d : "—";

    $("streak").textContent = String(streakUnderGoal());
    const longest = longestPauseMs();
    $("longestPause").textContent = longest === null ? "—" : formatDuration(longest);
    $("longestPauseMeta").textContent = "ohne Tschick";

    const dayExtremes = topAndLeastDay();
    $("mostDayCount").textContent = dayExtremes.max ? String(dayExtremes.max.c) : "—";
    $("mostDayDate").textContent = dayExtremes.max ? dayExtremes.max.d : "—";
    $("leastDayCount").textContent = dayExtremes.min ? String(dayExtremes.min.c) : "—";
    $("leastDayDate").textContent = dayExtremes.min ? dayExtremes.min.d : "—";

    const topWeekday = topWeekdayStats();
    $("topWeekday").textContent = topWeekday ? topWeekday.name : "—";
    $("topWeekdayAvg").textContent = topWeekday ? `Ø ${topWeekday.avg.toFixed(1)} (${topWeekday.total} gesamt)` : "Keine Daten";
    renderBarList("weekdayBars", weekdayAggregates().map((w) => ({ label: w.name, count: w.count })));

    const topDaypart = topDaypartStats();
    $("topDaypart").textContent = topDaypart ? topDaypart.label : "—";
    $("topDaypartMeta").textContent = topDaypart ? `${topDaypart.total} Einträge` : "Noch keine Zeitdaten";
    renderBarList("daypartBars", (topDaypart?.parts || daypartAggregates()).map((p) => ({ label: p.label, count: p.count })));

    // Average progress (previous full week: Mon-Sun)
    const weekDays = lastWeekMonToSun();
    const weekAvg = avgLastWeekMonToSun();
    const weekLabel = `${weekDays[0]} bis ${weekDays[6]}`;

    $("goalText").textContent = `${today} / ${weekAvg.toFixed(1)}`;
    const p = weekAvg <= 0 ? (today > 0 ? 1 : 0) : Math.min(1, today / weekAvg);
    $("goalBar").style.width = `${Math.round(p * 100)}%`;
    $("goalBar").style.background = (today <= weekAvg) ? "rgba(57,217,138,.75)" : "rgba(255,92,122,.75)";
    $("goalHint").textContent =
        weekAvg <= 0 ? `Letzte Woche (${weekLabel}) ohne Einträge.` :
            (today <= weekAvg
                ? `${(weekAvg - today).toFixed(1)} unter dem Schnitt (${weekLabel}).`
                : `${(today - weekAvg).toFixed(1)} über dem Schnitt (${weekLabel}).`);

    $("homeAvgText").textContent = `Durchschnitt letzte Woche: ${weekAvg.toFixed(1)}`;
    drawHomeArc(p, today > weekAvg);
    renderSinceLast();

    // XP/Level
    const xp = xpProgress();
    $("levelText").textContent = String(xp.lvl);
    $("xpBar").style.width = `${Math.round((xp.inLevel / xp.need) * 100)}%`;
    $("xpBar").style.background = "rgba(98,168,255,.75)";
    $("xpHint").textContent = `${xp.inLevel} / ${xp.need} XP bis Level ${xp.lvl + 1}`;

    // badges
    const b = badges();
    $("badges").innerHTML = "";
    for (const it of b) {
        const el = document.createElement("div");
        el.className = "badge" + (it.ok ? "" : " locked");
        el.textContent = it.ok ? `✓ ${it.name}` : `• ${it.name}`;
        $("badges").appendChild(el);
    }

    // undo
    $("undoHint").textContent = state.lastAction ? `Undo verfügbar (von ${state.lastAction.prevCount} zurück).` : "—";

    drawChart();
}

function setupLongPress(btn, onTap, onLong) {
    let timer = null;
    let longFired = false;

    const start = (e) => {
        e.preventDefault();
        longFired = false;
        timer = setTimeout(() => {
            longFired = true;
            onLong();
        }, 350);
    };
    const end = (e) => {
        e.preventDefault();
        if (timer) clearTimeout(timer);
        timer = null;
        if (!longFired) onTap();
    };

    btn.addEventListener("touchstart", start, { passive: false });
    btn.addEventListener("touchend", end, { passive: false });
    btn.addEventListener("mousedown", start);
    btn.addEventListener("mouseup", end);
    btn.addEventListener("mouseleave", () => { if (timer) clearTimeout(timer); timer = null; });
}

// ---- Export/Import ----
function exportJSON() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `tschick-counter-backup-${todayISO()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
}

function importFromObject(obj) {
    // minimal validation
    if (!obj || typeof obj !== "object") throw new Error("Invalid JSON");
    if (!obj.settings || typeof obj.settings !== "object") obj.settings = structuredClone(DEFAULT_STATE.settings);
    obj.settings = { ...structuredClone(DEFAULT_STATE.settings), ...obj.settings };
    if (!Array.isArray(obj.history)) obj.history = [];
    if (!Array.isArray(obj.smokeEvents)) obj.smokeEvents = [];
    if (typeof obj.xp !== "number") obj.xp = 0;
    if (typeof obj.level !== "number") obj.level = 1;
    if (typeof obj.lastCigaretteAt !== "string") obj.lastCigaretteAt = null;

    state = obj;
    saveState();
    syncSettingsForm();
    render();
}

// ---- Wiring ----
let state = loadState();
let sinceLastTimer = null;

function syncSettingsForm() {
    const goalInput = $("goalInput");
    const modeInput = $("modeInput");
    const packPriceInput = $("packPriceInput");
    const cigsPerPackInput = $("cigsPerPackInput");
    const backupText = $("backupText");

    if (goalInput) goalInput.value = String(state.settings.dailyGoal ?? 10);
    if (modeInput) modeInput.value = state.settings.mode ?? "balanced";
    if (packPriceInput) packPriceInput.value = String(state.settings.packPrice ?? 8);
    if (cigsPerPackInput) cigsPerPackInput.value = String(state.settings.cigsPerPack ?? 20);
    if (backupText && document.activeElement !== backupText) {
        backupText.value = JSON.stringify(state);
    }
}

function setupTabs() {
    const tabs = Array.from(document.querySelectorAll(".tab"));
    const views = Array.from(document.querySelectorAll(".tab-view"));

    const setActiveTab = (tabId) => {
        tabs.forEach((tab) => {
            const active = tab.dataset.tab === tabId;
            tab.classList.toggle("active", active);
        });

        views.forEach((view) => {
            const active = view.dataset.view === tabId;
            view.classList.toggle("active", active);
        });
    };

    tabs.forEach((tab) => {
        tab.addEventListener("click", () => setActiveTab(tab.dataset.tab));
    });
}

window.addEventListener("load", () => {
    if ("serviceWorker" in navigator) {
        navigator.serviceWorker.register("./sw.js").catch(() => { });
    }

    setupTabs();
    if (!sinceLastTimer) {
        sinceLastTimer = setInterval(renderSinceLast, 1000);
    }

    setupLongPress($("btnPlus"), () => addToToday(+1), () => addToToday(+5));
    setupLongPress($("btnMinus"), () => addToToday(-1), () => addToToday(-5));

    $("btnUndo").addEventListener("click", undoLast);

    $("btnSet").addEventListener("click", () => {
        const cur = getCountForDate(todayISO());
        const raw = prompt("Heute setzen auf:", String(cur));
        if (raw === null) return;
        const n = Number(raw);
        if (!Number.isFinite(n) || n < 0) return alert("Bitte eine gültige Zahl eingeben.");
        setTodayExplicit(Math.floor(n));
    });

    $("btnReset").addEventListener("click", () => {
        const ok = confirm("Wirklich ALLES löschen? (Historie, XP, Settings bleiben auf Default)");
        if (!ok) return;
        state = structuredClone(DEFAULT_STATE);
        saveState();
        syncSettingsForm();
        render();
    });

    syncSettingsForm();

    $("btnSaveSettings").addEventListener("click", () => {
        const goal = Math.max(0, Math.floor(Number($("goalInput").value || 0)));
        const mode = $("modeInput").value;
        const packPrice = Math.max(0, Number($("packPriceInput").value || 0));
        const cigsPerPack = Math.max(1, Math.floor(Number($("cigsPerPackInput").value || 20)));
        state.settings.dailyGoal = goal;
        state.settings.mode = mode;
        state.settings.packPrice = packPrice;
        state.settings.cigsPerPack = cigsPerPack;
        saveState();
        syncSettingsForm();
        render();
    });

    $("btnExport").addEventListener("click", (e) => {
        e.preventDefault();
        exportJSON();
    });

    $("importFile").addEventListener("change", async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const text = await file.text();
            const obj = JSON.parse(text);
            importFromObject(obj);
            alert("Import erfolgreich.");
        } catch (err) {
            alert("Import fehlgeschlagen: " + (err?.message || String(err)));
        } finally {
            e.target.value = "";
        }
    });

    $("btnImportText").addEventListener("click", (e) => {
        e.preventDefault();
        try {
            const obj = JSON.parse($("backupText").value);
            importFromObject(obj);
            alert("Import erfolgreich.");
        } catch (err) {
            alert("Import fehlgeschlagen: " + (err?.message || String(err)));
        }
    });

    render();
});
