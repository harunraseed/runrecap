/* RunRecap: turns a Strava bulk export into a year-in-running story.
   Everything runs in the browser. No data is uploaded anywhere. */
(() => {
  'use strict';

  const $ = (s, el = document) => el.querySelector(s);
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MARATHON = 42195, EARTH = 40075000, EVEREST = 8849;
  const reduceMotion = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  const state = { all: [], firstName: '', year: null, sport: null, unit: 'km', stats: null, slide: 0, slides: [] };

  /* ================= Parsing ================= */

  function parseCSV(text) {
    const rows = [];
    let row = [], field = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
        } else field += c;
      } else if (c === '"') quoted = true;
      else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(field); rows.push(row); row = []; field = '';
      } else field += c;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return rows.filter(r => r.length > 1 || (r[0] && r[0].trim()));
  }

  function num(v) {
    if (v == null) return NaN;
    let s = String(v).trim();
    if (!s) return NaN;
    if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
    else if (s.includes(',') && !s.includes('.')) s = s.replace(',', '.');
    const n = parseFloat(s);
    return Number.isFinite(n) ? n : NaN;
  }

  const MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
  function to24(h, ap) {
    ap = ap && ap.toLowerCase();
    if (ap === 'pm' && h < 12) return h + 12;
    if (ap === 'am' && h === 12) return 0;
    return h;
  }
  // Strava writes "Jan 5, 2026, 6:42:10 AM" in UTC.
  function parseDate(s) {
    if (!s) return null;
    s = s.trim();
    let m = s.match(/^([A-Za-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4}),? (\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?/);
    if (m && MON[m[1].toLowerCase()] !== undefined) {
      return new Date(Date.UTC(+m[3], MON[m[1].toLowerCase()], +m[2], to24(+m[4], m[7]), +m[5], +(m[6] || 0)));
    }
    m = s.match(/^(\d{1,2}) ([A-Za-z]{3})[a-z]*\.?,? (\d{4}),? (\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?/);
    if (m && MON[m[2].toLowerCase()] !== undefined) {
      return new Date(Date.UTC(+m[3], MON[m[2].toLowerCase()], +m[1], to24(+m[4], m[7]), +m[5], +(m[6] || 0)));
    }
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
      const d = new Date(s.replace(' ', 'T'));
      return isNaN(d) ? null : d;
    }
    const d = new Date(s);
    return isNaN(d) ? null : d;
  }

  function median(arr) {
    const a = arr.filter(Number.isFinite).sort((x, y) => x - y);
    return a.length ? a[Math.floor(a.length / 2)] : 0;
  }

  function parseActivities(text) {
    const rows = parseCSV(text.replace(/^﻿/, ''));
    if (rows.length < 2) throw new Error('empty');
    const H = rows[0].map(h => h.trim().toLowerCase());
    const cols = n => H.reduce((a, h, i) => (h === n ? a.concat(i) : a), []);
    const pick = (...names) => { for (const n of names) { const a = cols(n); if (a.length) return a; } return []; };

    const cDate = pick('activity date', 'start_date_local', 'start_date', 'date')[0];
    const cType = pick('activity type', 'type', 'sport_type')[0];
    const cName = pick('activity name', 'name', 'title')[0];
    const cDist = pick('distance');
    const cMove = pick('moving time', 'moving_time')[0];
    const cElap = pick('elapsed time', 'elapsed_time')[0];
    const cElev = pick('elevation gain', 'total_elevation_gain')[0];
    if (cDate === undefined || !cDist.length) throw new Error('format');
    const isStrava = H.includes('activity date');

    const out = [];
    for (let r = 1; r < rows.length; r++) {
      const row = rows[r];
      const date = parseDate(row[cDate]);
      if (!date) continue;
      // Strava's export has two Distance columns: the first in km, the second in metres.
      let m;
      if (cDist.length > 1) {
        m = num(row[cDist[cDist.length - 1]]);
        if (!Number.isFinite(m)) m = num(row[cDist[0]]) * 1000;
      } else {
        m = num(row[cDist[0]]);
        if (isStrava) m *= 1000;
      }
      if (!Number.isFinite(m) || m < 0) m = 0;
      let sec = cMove !== undefined ? num(row[cMove]) : NaN;
      if (!Number.isFinite(sec) || sec <= 0) sec = cElap !== undefined ? num(row[cElap]) : 0;
      if (!Number.isFinite(sec) || sec < 0) sec = 0;
      const elev = cElev !== undefined ? num(row[cElev]) : 0;
      out.push({
        date,
        type: ((cType !== undefined && row[cType]) || 'Activity').trim() || 'Activity',
        name: (cName !== undefined && row[cName] || '').trim(),
        m, sec,
        elev: Number.isFinite(elev) && elev > 0 ? elev : 0
      });
    }
    if (cDist.length === 1 && isStrava && median(out.map(a => a.m)) > 1e6) out.forEach(a => { a.m /= 1000; });
    if (!out.length) throw new Error('nodata');
    return out;
  }

  function firstNameFromProfile(text) {
    const p = parseCSV(text.replace(/^﻿/, ''));
    if (p.length < 2) return '';
    const i = p[0].findIndex(h => h.trim().toLowerCase() === 'first name');
    return i >= 0 ? (p[1][i] || '').trim().split(' ')[0] : '';
  }

  async function readZip(file) {
    if (!window.zip) throw new Error('zipmissing');
    zip.configure({ useWebWorkers: false });
    const reader = new zip.ZipReader(new zip.BlobReader(file));
    try {
      const entries = await reader.getEntries();
      const find = name => entries
        .filter(e => !e.directory && e.filename.split('/').pop().toLowerCase() === name)
        .sort((a, b) => a.filename.split('/').length - b.filename.split('/').length)[0];
      const act = find('activities.csv');
      if (!act) throw new Error('noact');
      const text = await act.getData(new zip.TextWriter());
      let first = '';
      const prof = find('profile.csv');
      if (prof) { try { first = firstNameFromProfile(await prof.getData(new zip.TextWriter())); } catch (e) { /* optional */ } }
      return { text, first };
    } finally {
      await reader.close();
    }
  }

  /* ================= Sports ================= */

  function group(type) {
    const t = type.toLowerCase();
    if (t.includes('run')) return 'Run';
    if (t.includes('walk')) return 'Walk';
    if (t.includes('hike')) return 'Hike';
    if (t.includes('ride') || t.includes('cycl') || t.includes('bike')) return 'Ride';
    if (t.includes('swim')) return 'Swim';
    return type;
  }
  const SPORTS = {
    Run:  { one: 'run',  many: 'runs',  ing: 'running',  verb: 'ran',    who: 'runner',  fast: 'pace',  cap: 7 },
    Walk: { one: 'walk', many: 'walks', ing: 'walking',  verb: 'walked', who: 'walker',  fast: 'pace',  cap: 3.5 },
    Hike: { one: 'hike', many: 'hikes', ing: 'hiking',   verb: 'hiked',  who: 'hiker',   fast: 'pace',  cap: 3.5 },
    Ride: { one: 'ride', many: 'rides', ing: 'riding',   verb: 'rode',   who: 'rider',   fast: 'speed', cap: 25 },
    Swim: { one: 'swim', many: 'swims', ing: 'swimming', verb: 'swam',   who: 'swimmer', fast: 'swim',  cap: 3 },
    All:  { one: 'activity', many: 'activities', ing: 'moving', verb: 'covered', who: 'athlete', fast: null }
  };
  function sportInfo(s) {
    if (SPORTS[s]) return SPORTS[s];
    const l = s.toLowerCase();
    return { one: l, many: l + 's', ing: l, verb: 'covered', who: 'athlete', fast: null };
  }

  /* ================= Stats ================= */

  const dayKey = d => d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();

  function filterActs(year, sport) {
    return state.all
      .filter(a => a.date.getFullYear() === year && (sport === 'All' || group(a.type) === sport))
      .sort((a, b) => a.date - b.date);
  }

  function compute(year, sport) {
    const list = filterActs(year, sport);
    if (!list.length) return null;
    const info = sportInfo(sport);
    const S = { year, sport, info, list, count: list.length };
    S.meters = list.reduce((t, a) => t + a.m, 0);
    S.sec = list.reduce((t, a) => t + a.sec, 0);
    S.elev = list.reduce((t, a) => t + a.elev, 0);

    const withDist = list.filter(a => a.m > 0);
    S.longest = withDist.length ? withDist.reduce((b, a) => (a.m > b.m ? a : b)) : null;

    if (info.fast) {
      const ok = list.filter(a => a.m > 0 && a.sec > 0 && a.m / a.sec <= info.cap);
      const [hi, lo] = info.fast === 'swim' ? [1000, 200] : [5000, 1000];
      let pool = ok.filter(a => a.m >= hi);
      if (pool.length < 3) pool = ok.filter(a => a.m >= lo);
      S.fastest = pool.length ? pool.reduce((b, a) => (a.sec / a.m < b.sec / b.m ? a : b)) : null;
    }

    S.months = Array(12).fill(0);
    S.monthCount = Array(12).fill(0);
    S.week = Array(7).fill(0);
    const buckets = { early: 0, morning: 0, midday: 0, afternoon: 0, evening: 0, night: 0 };
    S.byDay = new Map();
    for (const a of list) {
      const d = a.date;
      S.months[d.getMonth()] += a.m;
      S.monthCount[d.getMonth()]++;
      S.week[d.getDay()]++;
      const h = d.getHours();
      buckets[h >= 4 && h < 9 ? 'early' : h < 12 && h >= 9 ? 'morning' : h >= 12 && h < 15 ? 'midday' : h >= 15 && h < 18 ? 'afternoon' : h >= 18 && h < 21 ? 'evening' : 'night']++;
      const k = dayKey(d);
      S.byDay.set(k, (S.byDay.get(k) || 0) + Math.max(a.m, 1));
    }
    const useCount = S.meters <= 0;
    const mArr = useCount ? S.monthCount : S.months;
    S.bestMonth = mArr.indexOf(Math.max(...mArr));
    S.favDay = S.week.indexOf(Math.max(...S.week));
    S.persona = Object.entries(buckets).sort((a, b) => b[1] - a[1])[0][0];
    S.activeDays = S.byDay.size;

    // longest streak of consecutive days
    const days = [...new Set(list.map(a => dayKey(a.date)))].map(k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); }).sort((a, b) => a - b);
    let best = { len: 1, start: days[0], end: days[0] }, cur = { len: 1, start: days[0] };
    for (let i = 1; i < days.length; i++) {
      const gap = Math.round((days[i] - days[i - 1]) / 864e5);
      if (gap === 1) cur.len++; else cur = { len: 1, start: days[i] };
      if (cur.len > best.len) best = { len: cur.len, start: cur.start, end: days[i] };
    }
    S.streak = best;

    const prev = filterActs(year - 1, sport);
    S.prevMeters = prev.reduce((t, a) => t + a.m, 0);
    S.prevCount = prev.length;
    return S;
  }

  const PERSONAS = {
    early:     { icon: '🌅', name: 'Early Bird',          when: 'before 9am',           line: 'While most people were still asleep, you were already out there.' },
    morning:   { icon: '☀️', name: 'Morning Mover',       when: 'in the morning',       line: 'Coffee, then go. A classic.' },
    midday:    { icon: '🥪', name: 'Lunch Break Legend',  when: 'around lunchtime',     line: 'Who needs a lunch break when you can do this?' },
    afternoon: { icon: '🌤️', name: 'Afternoon Cruiser',   when: 'in the afternoon',     line: 'Peak sunshine, peak you.' },
    evening:   { icon: '🌆', name: 'Sunset Chaser',       when: 'in the evening',       line: 'The best way to shake off the day.' },
    night:     { icon: '🌙', name: 'Night Owl',           when: 'late at night',        line: 'Streetlights and quiet roads. Respect.' }
  };

  /* ================= Formatting ================= */

  const fmt = (n, d = 0) => n.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d });
  const isKm = () => state.unit === 'km';
  const unit = () => (isKm() ? 'km' : 'mi');
  const dist = m => (isKm() ? m / 1000 : m / 1609.344);
  const elevV = m => (isKm() ? m : m * 3.28084);
  const elevU = () => (isKm() ? 'm' : 'ft');
  const fmtDist = (m, d = 1) => fmt(dist(m), d) + ' ' + unit();
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtDate = d => d.toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
  const mmss = s => { s = Math.round(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

  function fmtDur(sec) {
    const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
    if (h >= 48) return `${Math.floor(h / 24)}d ${h % 24}h`;
    return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m} min`;
  }
  function fmtFast(a, kind) {
    if (kind === 'speed') return { v: fmt(dist(a.m) / (a.sec / 3600), 1), u: isKm() ? 'km/h' : 'mph' };
    if (kind === 'swim') return { v: mmss(a.sec / (a.m / 100)), u: '/100m' };
    return { v: mmss(a.sec / dist(a.m)), u: '/' + unit() };
  }
  function bigTime(sec) {
    const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.round((sec % 3600) / 60);
    if (d) return { v: d, u: d === 1 ? 'day' : 'days', rest: `${h} hours` };
    if (h) return { v: h, u: h === 1 ? 'hour' : 'hours', rest: `${m} minutes` };
    return { v: m, u: 'minutes', rest: '' };
  }
  const count = (to, dec = 0) => `<span class="count" data-to="${to}" data-dec="${dec}">${reduceMotion ? fmt(to, dec) : '0'}</span>`;
  const blobs = '<div class="blob b1"></div><div class="blob b2"></div>';
  const slide = (theme, body, extra = '') => ({ theme, html: `<div class="slide ${theme}">${blobs}<div class="inner">${body}</div>${extra}</div>` });

  /* ================= Slides ================= */

  function heatmapSVG(S) {
    const start = new Date(S.year, 0, 1);
    const off = start.getDay();
    const daysInYear = Math.round((new Date(S.year + 1, 0, 1) - start) / 864e5);
    const vals = [...S.byDay.values()].sort((a, b) => a - b);
    const q = p => vals[Math.min(vals.length - 1, Math.floor(vals.length * p))];
    const t1 = q(.25), t2 = q(.5), t3 = q(.75);
    const cell = 11, gap = 3, step = cell + gap;
    const cols = Math.ceil((daysInYear + off) / 7);
    let rects = '', labels = '';
    for (let i = 0; i < daysInYear; i++) {
      const d = new Date(S.year, 0, 1 + i);
      const v = S.byDay.get(dayKey(d)) || 0;
      const op = !v ? .14 : v <= t1 ? .4 : v <= t2 ? .6 : v <= t3 ? .8 : 1;
      const c = Math.floor((i + off) / 7), r = (i + off) % 7;
      rects += `<rect x="${c * step}" y="${16 + r * step}" width="${cell}" height="${cell}" rx="2.5" fill="currentColor" fill-opacity="${op}"/>`;
      if (d.getDate() === 1) labels += `<text x="${c * step}" y="10" font-size="10" font-weight="700" fill="currentColor" fill-opacity=".85">${MONTHS[d.getMonth()][0]}</text>`;
    }
    return `<svg class="heat" viewBox="0 0 ${cols * step} ${16 + 7 * step}" role="img" aria-label="Calendar of active days">${labels}${rects}</svg>`;
  }

  function buildSlides(S) {
    const I = S.info, out = [];
    const name = state.firstName;

    out.push(slide('t-orange',
      `<p class="pill">${S.year} recap</p>
       <p class="big">Hey ${esc(name || I.who)} 👋</p>
       <p class="sub">${S.year} was quite a year. Let's look back at every ${I.one} you logged.</p>`,
      '<div class="hint">Tap to start</div>'));

    if (S.meters > 0) {
      const mar = S.meters / MARATHON, earth = S.meters / EARTH * 100;
      const comp = mar >= 1
        ? `That's like <b>${fmt(mar, mar < 10 ? 1 : 0)} marathons</b> back to back.`
        : `That's <b>${fmt(mar * 100, 0)}%</b> of a marathon. Every step counts.`;
      out.push(slide('t-purple',
        `<p class="kicker">In ${S.year} you ${I.verb}</p>
         <p class="huge">${count(dist(S.meters), dist(S.meters) < 1000 ? 1 : 0)}<small>${unit()}</small></p>
         <p class="sub">${comp}</p>
         ${earth >= 0.5 ? `<p class="note">Or ${fmt(earth, 1)}% of the way around the Earth 🌍</p>` : ''}`));
    }

    const T = bigTime(S.sec);
    out.push(slide('t-teal',
      `<p class="kicker">Across</p>
       <p class="huge">${count(S.count)}<small>${S.count === 1 ? I.one : I.many}</small></p>
       ${S.sec > 0 ? `<p class="sub">you spent <b>${T.v} ${T.u}${T.rest ? ' ' + T.rest : ''}</b> on the move.</p>` : ''}
       <p class="note">You showed up on ${S.activeDays} different days.</p>`));

    if (S.longest) {
      const L = S.longest;
      out.push(slide('t-pink',
        `<p class="kicker">Your longest ${I.one}</p>
         <p class="huge">${count(dist(L.m), 1)}<small>${unit()}</small></p>
         <p class="sub">${L.name ? `<b>${esc(L.name)}</b> on ` : 'On '}${fmtDate(L.date)}${L.sec ? `, in ${fmtDur(L.sec)}` : ''}.</p>
         <p class="note">Bet your legs remember that one.</p>`));
    }

    if (S.fastest) {
      const F = S.fastest, f = fmtFast(F, I.fast);
      out.push(slide('t-sun',
        `<p class="kicker">${I.fast === 'speed' ? 'Your fastest ride' : 'Your quickest pace'}</p>
         <p class="huge">${f.v}<small>${f.u}</small></p>
         <p class="sub">over ${fmtDist(F.m)}${F.name ? ` on <b>${esc(F.name)}</b>` : ''}, ${fmtDate(F.date)}.</p>
         <p class="note">Speedy. ⚡</p>`));
    }

    if (S.elev > 50) {
      const ev = S.elev / EVEREST;
      out.push(slide('t-blue',
        `<p class="kicker">You climbed</p>
         <p class="huge">${count(elevV(S.elev))}<small>${elevU()}</small></p>
         <p class="sub">${ev >= 1 ? `That's <b>${fmt(ev, 1)} Mount Everests</b> 🏔️` : `That's <b>${fmt(ev * 100, 0)}%</b> of Mount Everest 🏔️`}</p>`));
    }

    {
      const arr = S.meters > 0 ? S.months : S.monthCount;
      const max = Math.max(...arr) || 1;
      const bars = arr.map((v, i) => `<div class="col"><div class="b${i === S.bestMonth ? ' top' : ''}" style="height:${Math.max(2, v / max * 100)}%;animation-delay:${i * 45}ms"></div><span class="l">${MONTHS[i][0]}</span></div>`).join('');
      const detail = S.meters > 0 ? `${fmtDist(S.months[S.bestMonth])} over ${S.monthCount[S.bestMonth]} ${S.monthCount[S.bestMonth] === 1 ? I.one : I.many}` : `${S.monthCount[S.bestMonth]} ${I.many}`;
      out.push(slide('t-lime',
        `<p class="kicker">Your biggest month</p>
         <p class="big">${MONTHS[S.bestMonth]}</p>
         <p class="sub">${detail}.</p>
         <div class="months">${bars}</div>`));
    }

    {
      const P = PERSONAS[S.persona];
      out.push(slide('t-night',
        `<p class="emoji">${P.icon}</p>
         <p class="kicker">You're a</p>
         <p class="big">${P.name}</p>
         <p class="sub">Most of your ${I.many} started ${P.when}. ${P.line}</p>
         <p class="note">Favourite day: <b>${DAYS[S.favDay]}</b> (${S.week[S.favDay]} ${I.many})</p>`));
    }

    out.push(slide('t-orange',
      `<p class="kicker">Longest streak</p>
       <p class="huge">${count(S.streak.len)}<small>${S.streak.len === 1 ? 'day' : 'days in a row'}</small></p>
       ${S.streak.len > 1 ? `<p class="sub">From ${fmtDate(S.streak.start)} to ${fmtDate(S.streak.end)}.</p>` : `<p class="sub">Consistency comes next year. 😉</p>`}
       ${heatmapSVG(S)}`));

    if (S.prevMeters > 0 && S.meters > 0) {
      const pct = (S.meters - S.prevMeters) / S.prevMeters * 100;
      const up = pct >= 0;
      out.push(slide(up ? 't-teal' : 't-purple',
        `<p class="kicker">Compared with ${S.year - 1}</p>
         <p class="huge">${up ? '+' : '−'}${count(Math.abs(pct))}<small>%</small></p>
         <p class="sub">${up
           ? `You ${I.verb} <b>${fmtDist(S.meters - S.prevMeters, 0)}</b> more than last year. Big progress! 📈`
           : `A little lighter than last year. That's okay, rest is part of training too. 💛`}</p>`));
    }

    // Summary
    const tiles = [];
    tiles.push([fmtDist(S.meters, dist(S.meters) < 100 ? 1 : 0), 'Distance']);
    tiles.push([fmt(S.count), I.many[0].toUpperCase() + I.many.slice(1)]);
    if (S.sec) tiles.push([fmtDur(S.sec), 'Time moving']);
    if (S.longest) tiles.push([fmtDist(S.longest.m), 'Longest']);
    if (S.fastest) { const f = fmtFast(S.fastest, I.fast); tiles.push([f.v + ' ' + f.u, I.fast === 'speed' ? 'Top speed' : 'Best pace']); }
    if (S.elev > 50) tiles.push([fmt(elevV(S.elev)) + ' ' + elevU(), 'Climbed']);
    tiles.push([S.streak.len + (S.streak.len === 1 ? ' day' : ' days'), 'Best streak']);
    tiles.push([MONTHS[S.bestMonth], 'Top month']);
    S.tiles = tiles.slice(0, 8);
    const P = PERSONAS[S.persona];
    const canShare = !!(navigator.canShare && window.File && navigator.canShare({ files: [new File([''], 'x.png', { type: 'image/png' })] }));
    out.push(slide('t-pink',
      `<div class="sum-head"><p class="kicker">${name ? esc(name) + "'s " : 'Your '}${S.year} in ${I.ing}</p></div>
       <p class="big">${P.icon} ${P.name}</p>
       <div class="tiles">${S.tiles.map(t => `<div class="tile"><b>${esc(t[0])}</b><span>${esc(t[1])}</span></div>`).join('')}</div>
       <div class="actions">
         <button class="btn" type="button" data-act="save">⬇ Save image</button>
         ${canShare ? '<button class="btn" type="button" data-act="share">↗ Share</button>' : '<button class="btn alt" type="button" data-act="replay">↺ Watch again</button>'}
         ${canShare ? '<button class="btn alt" type="button" data-act="replay">↺ Watch again</button>' : ''}
         <button class="btn alt${canShare ? '' : ' wide'}" type="button" data-act="setup">Change year or sport</button>
       </div>`));
    return out;
  }

  /* ================= Story player ================= */

  function animateCounts(root) {
    root.querySelectorAll('.count').forEach(el => {
      const to = parseFloat(el.dataset.to), dec = +el.dataset.dec || 0;
      if (reduceMotion) { el.textContent = fmt(to, dec); return; }
      const t0 = performance.now(), dur = 1300;
      const tick = now => {
        const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3);
        el.textContent = fmt(to * e, dec);
        if (p < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }

  function show(i) {
    const n = state.slides.length;
    i = Math.max(0, Math.min(n - 1, i));
    state.slide = i;
    const els = $('#slides').children;
    [...els].forEach((el, k) => {
      const on = k === i;
      if (on && !el.classList.contains('active')) {
        // restart CSS animations
        el.classList.remove('active'); void el.offsetWidth; el.classList.add('active');
        animateCounts(el);
      } else if (!on) el.classList.remove('active');
    });
    [...$('#bars').children].forEach((b, k) => { b.className = 'bar' + (k < i ? ' done' : k === i ? ' on' : ''); });
    $('#prev').hidden = i === 0;
    $('#next').style.display = i === n - 1 ? 'none' : '';
    $('#storyEl').classList.toggle('last', i === n - 1);
  }

  function openStory() {
    state.stats = compute(state.year, state.sport);
    if (!state.stats) return;
    state.slides = buildSlides(state.stats);
    $('#slides').innerHTML = state.slides.map(s => s.html).join('');
    $('#bars').innerHTML = state.slides.map(() => '<div class="bar"><i></i></div>').join('');
    showView('story');
    state.slide = -1;
    show(0);
    $('#next').focus({ preventScroll: true });
  }

  /* ================= Share image ================= */

  function rr(x, cx, cy, w, h, r) {
    x.beginPath();
    x.moveTo(cx + r, cy); x.arcTo(cx + w, cy, cx + w, cy + h, r); x.arcTo(cx + w, cy + h, cx, cy + h, r);
    x.arcTo(cx, cy + h, cx, cy, r); x.arcTo(cx, cy, cx + w, cy, r); x.closePath();
  }

  function drawCard(S) {
    const W = 1080, H = 1920, c = document.createElement('canvas');
    c.width = W; c.height = H;
    const x = c.getContext('2d');
    const F = 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
    const g = x.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#ff8a1f'); g.addColorStop(.45, '#ff3d7a'); g.addColorStop(1, '#4b1a9e');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    [[900, 260, 460], [120, 1700, 420], [980, 1500, 260]].forEach(([cx, cy, r]) => {
      const rg = x.createRadialGradient(cx, cy, 0, cx, cy, r);
      rg.addColorStop(0, 'rgba(255,255,255,.28)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = rg; x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fill();
    });
    const I = S.info, P = PERSONAS[S.persona];
    x.fillStyle = '#fff'; x.textBaseline = 'alphabetic';
    x.font = `800 40px ${F}`;
    x.fillText(`${state.firstName ? state.firstName.toUpperCase() + "'S " : 'MY '}${S.year} IN ${I.ing.toUpperCase()}`, 90, 200);

    x.font = `900 250px ${F}`;
    const big = fmt(dist(S.meters), dist(S.meters) < 1000 ? 1 : 0);
    x.fillText(big, 80, 470);
    const bw = x.measureText(big).width;
    x.font = `800 90px ${F}`;
    x.fillText(unit(), 80 + bw + 24, 470);
    x.font = `600 44px ${F}`; x.globalAlpha = .92;
    x.fillText(`${fmt(S.count)} ${S.count === 1 ? I.one : I.many} · ${S.activeDays} active days`, 90, 560);
    x.globalAlpha = 1;

    const tiles = S.tiles.slice(2, 8);
    const tw = 430, th = 190, gx = 90, gy = 660, gap = 40;
    tiles.forEach((t, k) => {
      const cx = gx + (k % 2) * (tw + gap), cy = gy + Math.floor(k / 2) * (th + gap);
      x.fillStyle = 'rgba(255,255,255,.18)'; rr(x, cx, cy, tw, th, 34); x.fill();
      x.fillStyle = '#fff';
      x.font = `900 60px ${F}`;
      let s = t[0];
      while (x.measureText(s).width > tw - 60 && s.length > 3) s = s.slice(0, -2) + '…';
      x.fillText(s, cx + 32, cy + 96);
      x.font = `600 34px ${F}`; x.globalAlpha = .85; x.fillText(t[1], cx + 32, cy + 148); x.globalAlpha = 1;
    });

    const py = gy + Math.ceil(tiles.length / 2) * (th + gap) + 40;
    x.fillStyle = 'rgba(0,0,0,.18)'; rr(x, 90, py, 900, 200, 40); x.fill();
    x.fillStyle = '#fff';
    x.font = `100px ${F}`; x.fillText(P.icon, 130, py + 135);
    x.font = `600 34px ${F}`; x.globalAlpha = .85; x.fillText("I'm a", 280, py + 82); x.globalAlpha = 1;
    x.font = `900 64px ${F}`; x.fillText(P.name, 280, py + 150);

    x.font = `700 36px ${F}`; x.globalAlpha = .85;
    x.fillText('Made with RunRecap' + (location.host ? '  ·  ' + location.host : ''), 90, H - 110);
    x.globalAlpha = 1;
    return c;
  }

  function cardBlob() {
    return new Promise(res => drawCard(state.stats).toBlob(res, 'image/png'));
  }
  async function saveImage() {
    const blob = await cardBlob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `runrecap-${state.year}.png`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  async function shareImage() {
    const blob = await cardBlob();
    const file = new File([blob], `runrecap-${state.year}.png`, { type: 'image/png' });
    try { await navigator.share({ files: [file], title: `My ${state.year} recap` }); }
    catch (e) { if (e && e.name !== 'AbortError') saveImage(); }
  }

  /* ================= Setup screen ================= */

  function chips(el, options, current, onPick) {
    el.innerHTML = options.map(o => `<button class="chip" type="button" data-v="${esc(o.value)}" aria-pressed="${String(o.value) === String(current)}">${esc(o.label)}${o.note ? `<small>${esc(o.note)}</small>` : ''}</button>`).join('');
    el.onclick = e => {
      const b = e.target.closest('.chip');
      if (!b) return;
      onPick(b.dataset.v);
    };
  }

  function renderSetup() {
    const years = [...new Set(state.all.map(a => a.date.getFullYear()))].sort((a, b) => b - a);
    chips($('#years'), years.map(y => ({ value: y, label: y })), state.year, v => { state.year = +v; pickSport(); renderSetup(); });

    const counts = {};
    state.all.filter(a => a.date.getFullYear() === state.year).forEach(a => { const g = group(a.type); counts[g] = (counts[g] || 0) + 1; });
    const groups = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);
    const opts = groups.map(g => ({ value: g, label: g, note: counts[g] }));
    if (groups.length > 1) opts.push({ value: 'All', label: 'Everything', note: Object.values(counts).reduce((a, b) => a + b, 0) });
    chips($('#sports'), opts, state.sport, v => { state.sport = v; renderSetup(); });

    chips($('#units'), [{ value: 'km', label: 'Kilometres' }, { value: 'mi', label: 'Miles' }], state.unit, v => { state.unit = v; try { localStorage.setItem('rr-unit', v); } catch (e) { /* ignore */ } renderSetup(); });

    const n = filterActs(state.year, state.sport).length;
    const first = Math.min(...years), last = Math.max(...years);
    $('#found').textContent = `Found ${fmt(state.all.length)} activities${first !== last ? ` (${first}–${last})` : ''}`;
    $('#play').disabled = !n;
  }

  function pickSport() {
    const counts = {};
    state.all.filter(a => a.date.getFullYear() === state.year).forEach(a => { const g = group(a.type); counts[g] = (counts[g] || 0) + 1; });
    if (state.sport && (counts[state.sport] || state.sport === 'All')) return;
    state.sport = counts.Run ? 'Run' : Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
  }

  function guessUnit() {
    try { const u = localStorage.getItem('rr-unit'); if (u) return u; } catch (e) { /* ignore */ }
    const loc = (navigator.language || '').toUpperCase();
    return /-(US|GB|LR|MM)$/.test(loc) ? 'mi' : 'km';
  }

  function loaded(acts, first) {
    state.all = acts;
    state.firstName = first || '';
    const years = [...new Set(acts.map(a => a.date.getFullYear()))];
    const now = new Date();
    // In early January, default to the year that just ended.
    const target = now.getMonth() === 0 && now.getDate() < 20 ? now.getFullYear() - 1 : now.getFullYear();
    state.year = years.includes(target) ? target : Math.max(...years);
    state.sport = null;
    state.unit = guessUnit();
    pickSport();
    renderSetup();
    setStatus('');
    showView('setup');
  }

  /* ================= File handling ================= */

  function setStatus(msg, kind) {
    const el = $('#status');
    el.className = 'status' + (kind === 'error' ? ' error' : '');
    el.innerHTML = kind === 'busy' ? `<span class="spin"></span>${esc(msg)}` : esc(msg);
  }

  const ERRORS = {
    noact: "We couldn't find activities.csv in that zip. Make sure it's the archive Strava emailed you.",
    format: "This doesn't look like a Strava activities file. Try the .zip from your Strava export.",
    empty: 'That file looks empty.',
    nodata: "We couldn't find any activities with dates in that file.",
    zipmissing: "The zip reader didn't load. Please refresh the page and try again."
  };

  async function handleFile(file) {
    if (!file) return;
    setStatus('Reading your file…', 'busy');
    try {
      const isZip = /\.zip$/i.test(file.name) || file.type.includes('zip');
      let text, first = '';
      if (isZip) ({ text, first } = await readZip(file));
      else text = await file.text();
      const acts = parseActivities(text);
      loaded(acts, first);
    } catch (e) {
      console.error(e);
      setStatus(ERRORS[e.message] || "Something went wrong reading that file. Is it the Strava export .zip?", 'error');
    }
  }

  /* ================= Sample data ================= */

  function sampleCSV() {
    let seed = 20261216;
    const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    const M3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const stamp = d => {
      let h = d.getUTCHours(); const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12;
      return `${M3[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}, ${h}:${String(d.getUTCMinutes()).padStart(2, '0')}:${String(d.getUTCSeconds()).padStart(2, '0')} ${ap}`;
    };
    const q = v => `"${String(v).replace(/"/g, '""')}"`;
    const head = ['Activity ID', 'Activity Date', 'Activity Name', 'Activity Type', 'Activity Description', 'Elapsed Time', 'Distance', 'Max Heart Rate', 'Relative Effort', 'Commute', 'Activity Private Note', 'Activity Gear', 'Filename', 'Athlete Weight', 'Bike Weight', 'Elapsed Time', 'Moving Time', 'Distance', 'Max Speed', 'Average Speed', 'Elevation Gain'];
    const lines = [head.map(q).join(',')];
    const now = new Date(), yr = now.getFullYear();
    let id = 9000000000;
    const names = ['Morning Run', 'Easy shakeout', 'Tempo Tuesday', 'Run, then coffee', 'Hill repeats', 'Lunch Run', 'Recovery jog', 'Evening Run'];
    for (const y of [yr - 1, yr]) {
      const end = y === yr ? now : new Date(y, 11, 31);
      for (let d = new Date(y, 0, 1); d <= end; d.setDate(d.getDate() + 1)) {
        const dow = d.getDay(), mon = d.getMonth();
        const season = 0.75 + 0.35 * Math.sin((mon - 2) / 12 * Math.PI * 2);
        const p = (dow === 0 ? 0.85 : dow === 6 ? 0.6 : dow === 1 ? 0.25 : 0.45) * season * (y === yr ? 1 : 0.8);
        if (rnd() < p) {
          const long = dow === 0;
          const km = long ? 14 + rnd() * 14 + (mon >= 8 && mon <= 9 ? 6 : 0) : 4 + rnd() * 7;
          const pace = (long ? 330 : 300) + rnd() * 60 - (y === yr ? 8 : 0);
          const hour = rnd() < 0.68 ? 6 + Math.floor(rnd() * 2) : rnd() < 0.5 ? 12 : 18 + Math.floor(rnd() * 2);
          const start = new Date(y, mon, d.getDate(), hour, Math.floor(rnd() * 60), Math.floor(rnd() * 60));
          const mv = Math.round(km * pace), el = Math.round(km * (5 + rnd() * 12));
          const nm = long ? 'Sunday Long Run' : names[Math.floor(rnd() * names.length)];
          const desc = rnd() < 0.05 ? 'Felt great\nlegs fresh' : '';
          lines.push([id++, stamp(start), nm, 'Run', desc, mv + 40, km.toFixed(2), 170, 40, 'false', '', 'Shoes', `activities/${id}.fit.gz`, '', '', (mv + 40).toFixed(1), mv.toFixed(1), (km * 1000).toFixed(1), 4.5, (km * 1000 / mv).toFixed(3), el].map(q).join(','));
        }
        if (rnd() < 0.08) {
          const start = new Date(y, mon, d.getDate(), 17, 30, 0), km = 3 + rnd() * 4, mv = Math.round(km * 720);
          lines.push([id++, stamp(start), 'Evening Walk', 'Walk', '', mv, km.toFixed(2), '', '', 'false', '', '', '', '', '', mv.toFixed(1), mv.toFixed(1), (km * 1000).toFixed(1), 2, 1.4, 20].map(q).join(','));
        }
      }
    }
    return lines.join('\n');
  }

  /* ================= Views & events ================= */

  function showView(v) {
    $('#landing').hidden = v !== 'landing';
    $('#setup').hidden = v !== 'setup';
    $('#story').hidden = v !== 'story';
    document.body.style.overflow = v === 'story' ? 'hidden' : '';
    if (v !== 'story') window.scrollTo(0, 0);
  }

  const drop = $('#drop'), input = $('#file');
  input.addEventListener('change', () => { handleFile(input.files[0]); input.value = ''; });
  drop.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
  ['dragenter', 'dragover'].forEach(t => document.addEventListener(t, e => { e.preventDefault(); if (!$('#landing').hidden) drop.classList.add('drag'); }));
  ['dragleave', 'drop'].forEach(t => document.addEventListener(t, e => { e.preventDefault(); if (t === 'drop' || e.target === document.documentElement || !e.relatedTarget) drop.classList.remove('drag'); }));
  document.addEventListener('drop', e => { if (!$('#landing').hidden && e.dataTransfer && e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]); });

  $('#sample').addEventListener('click', () => {
    try { loaded(parseActivities(sampleCSV()), 'Alex'); } catch (e) { console.error(e); setStatus('Could not load sample data.', 'error'); }
  });
  $('#play').addEventListener('click', openStory);
  $('#back').addEventListener('click', () => showView('landing'));
  $('#next').addEventListener('click', () => show(state.slide + 1));
  $('#prev').addEventListener('click', () => show(state.slide - 1));
  $('#close').addEventListener('click', () => showView('setup'));
  $('#slides').addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'save') saveImage();
    else if (act === 'share') shareImage();
    else if (act === 'replay') show(0);
    else if (act === 'setup') showView('setup');
  });
  document.addEventListener('keydown', e => {
    if ($('#story').hidden) return;
    if (e.key === 'ArrowRight' || (e.key === ' ' && e.target === document.body)) { e.preventDefault(); show(state.slide + 1); }
    else if (e.key === 'ArrowLeft') show(state.slide - 1);
    else if (e.key === 'Escape') showView('setup');
  });

  // Exposed for testing only.
  window.__runrecap = { parseActivities, parseDate, compute, sampleCSV, state };
})();
