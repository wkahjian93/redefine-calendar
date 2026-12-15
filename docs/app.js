/* REDEFINE Calendar - phone app. Screens: Calendar (month / team day / list), event + comments, editor, confirm, comments feed, stats, me, import.
   All times are Malaysia time. Talks to the team server with small JSON posts (see core.js for the rules). */
(function () {
  'use strict';
  var C = CORE, CFG = self.RCAL_CONFIG || {};
  var $app = document.getElementById('app'), $scroll = document.getElementById('scroll') || document.body;
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var APP_VERSION = '103';
  var H8 = 8 * 3600e3, DAY = 864e5, SELLING = {approach: 1, open: 1, present: 1, followup: 1, close: 1, joinfield: 1, recruit: 1};

  /* ---------- storage (each phone) ---------- */
  var LS = {
    get: function (k, d) { try { var v = localStorage.getItem('rcal.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem('rcal.' + k, JSON.stringify(v)); } catch (e) {} },
    del: function (k) { try { localStorage.removeItem('rcal.' + k); } catch (e) {} }
  };
  var S = {
    token: LS.get('token', ''), data: LS.get('cache', null), ver: 0, range: null,
    view: LS.get('view', 'month') === 'list' ? 'agenda' : LS.get('view', 'month'), filter: LS.get('filter', 'all'), kind: LS.get('kind', 'all'),
    cursor: null, sel: null, dayView: null, stats: {}, statsPeriod: LS.get('statsPeriod', 'month'),
    lastRead: LS.get('lastRead', {}), reminded: LS.get('reminded', {}), importRows: null, busy: false, online: true
  };

  /* ---------- helpers ---------- */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]; }); }
  function pad(n) { return ('0' + n).slice(-2); }
  function P(ms) { var d = new Date(ms + H8); return {y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), w: d.getUTCDay(), h: d.getUTCHours(), mi: d.getUTCMinutes()}; }
  function dayKey(ms) { return new Date(ms + H8).toISOString().slice(0, 10); }
  function keyMs(k) { return Date.parse(k + 'T00:00:00+08:00'); }
  function addDays(k, n) { return dayKey(keyMs(k) + n * DAY + 3600e3); }
  function hm(ms) { var p = P(ms); return ((p.h % 12) || 12) + (p.mi ? ':' + pad(p.mi) : '') + (p.h < 12 ? 'am' : 'pm'); }
  function hm24(ms) { var p = P(ms); return pad(p.h) + ':' + pad(p.mi); }
  function dayLabel(k, long) { var p = P(keyMs(k)); var t = dayKey(Date.now()); var pre = k === t ? 'Today · ' : k === addDays(t, 1) ? 'Tomorrow · ' : k === addDays(t, -1) ? 'Yesterday · ' : ''; return pre + DOW[p.w] + ', ' + p.d + ' ' + (long ? MONTH[p.m] : MON[p.m]); }
  function ago(iso) {
    var s = (Date.now() - Date.parse(iso)) / 1000; if (s < 60) return 'now'; if (s < 3600) return Math.floor(s / 60) + 'm';
    if (s < 86400) return Math.floor(s / 3600) + 'h'; var k = dayKey(Date.parse(iso)); return k === addDays(dayKey(Date.now()), -1) ? 'Yesterday' : P(Date.parse(iso)).d + ' ' + MON[P(Date.parse(iso)).m];
  }
  function money(n) { return (Math.round(n * 100) / 100).toLocaleString('en-MY', {maximumFractionDigits: 2}); }   // 23,705.65 / 93,400
  function rm(n) { return 'RM' + money(n); }
  function pct(x) { return x == null ? '–' : Math.round(x * 100) + '%'; }
  var tCache = new WeakMap();
  function times(e) { var t = tCache.get(e); if (!t || t[2] !== e.start || t[3] !== e.end) { t = [C.startMs(e), C.endMs(e), e.start, e.end]; tCache.set(e, t); } return t; }
  function sMs(e) { return times(e)[0]; }
  function eMs(e) { return times(e)[1]; }
  function members() { return (S.data && S.data.members) || []; }
  var memIdx = {list: null, map: {}};
  function mem(id) { var l = members(); if (memIdx.list !== l) { memIdx = {list: l, map: {}}; l.forEach(function (m) { memIdx.map[m.id] = m; }); } return memIdx.map[id] || {id: id, name: 'Former member', color: '#999'}; }
  function me() { return (S.data && S.data.me) || {}; }
  function isLeader() { return !!me().leader; }
  /* Units: GM sees the whole group and every unit; a UM sees their own unit in full; agents see the team board only. */
  function myRank() { return me().rank || ''; }
  function heads() { return members().filter(function (m) { return m.active !== false && (m.rank === 'gm' || m.rank === 'um'); }).sort(function (a, b) { return (a.rank === 'gm' ? 0 : 1) - (b.rank === 'gm' ? 0 : 1) || shortName(a).localeCompare(shortName(b)); }); }
  function unitOf(m) {
    if (m.rank === 'gm' || m.rank === 'um') return m.id;
    var hs = heads(), h = m.unit && hs.filter(function (x) { return x.id === m.unit; })[0]; if (h) return h.id;
    return '';   // not ticked by any manager: in no unit, shown in Whole group only
  }
  function statsScopes() {
    var r = myRank(), my = me().id;
    if (r === 'gm') return [['all', 'Whole group']].concat(heads().map(function (h) { return ['u:' + h.id, h.id === my ? 'My unit' : shortName(h) + ' unit']; }));
    if (r === 'um') return [['all', 'Whole group'], ['u:' + my, 'My unit']];
    return null;
  }
  function statsScope() { var o = statsScopes(); if (!o) return 'all'; var s = S.statsScope || LS.get('statsScope', ''); return o.some(function (x) { return x[0] === s; }) ? s : o[0][0]; }
  /* the Activity switch by rank: GM = Whole group + every unit + My figure; UM = Whole group + My unit + My figure; agent = Whole group + My figure */
  function scopeOpts() { return (statsScopes() || [['all', 'Whole group']]).concat([['ps', 'My figure']]); }
  function psOn() { return (S.statsScope || LS.get('statsScope', '')) === 'ps'; }
  function scopeName(sc) { var o = statsScopes(); var x = o && o.filter(function (y) { return y[0] === sc; })[0]; return x ? x[1] : 'Whole group'; }
  function inScope(m, sc) { return sc === 'all' || unitOf(m) === sc.slice(2); }
  function seeDetail(sc) { var r = myRank(); if (r === 'gm') return true; if (r === 'um') return sc === 'u:' + me().id; return false; }   // by rank only: a leader with no GM/UM rank sees what an agent sees
  function totLabel(sc) { return sc !== 'all' ? 'Unit total' : 'Group total'; }
  function unitTitle(sc) { return shortName(mem(sc.slice(2))) + ' unit'; }
  function shortName(m) { return (m && (m.short || C.defaultShort(m.name))) || '?'; }
  function initials(n) { return String(n || '?').split(/\s+/).map(function (w) { return w[0]; }).join('').slice(0, 2).toUpperCase(); }
  /* 成功宝典 Color System: green = sales (prospecting, fact-find, presentation, follow-up, closing);
     yellow = client building & admin (service, CRM, paperwork); orange = recruiting; blue = meeting / learning;
     red = personal. Team events stay black with the logo; other people's private events stay grey "Busy". */
  var GROUP = {approach: 'g', open: 'g', present: 'g', followup: 'g', close: 'g', joinfield: 'g', service: 'y', crm: 'y', paperwork: 'y', recruit: 'o', meeting: 'b', personal: 'r'};
  var GROUP_COLOR = {g: '#22A049', y: '#F2C200', o: '#F08A24', b: '#3B82F6', r: '#E5484D'};
  function evGroup(e) { return GROUP[e.type || e.t] || 'b'; }
  function evColor(e) { if (e.bday) return '#EC4899'; if (e.busy) return '#9CA3AF'; if (e.all) return '#000000'; return GROUP_COLOR[evGroup(e)]; }
  function evStyle(e) { return '--c:' + evColor(e) + (!e.busy && !e.all && !e.bday && (evGroup(e) === 'y' || evGroup(e) === 'o') ? ';--fg:#1F2937' : ''); }
  function legend() { return '<div class="legend"><span><b class="ph-dot">8</b>Public holiday</span><span><i class="sch-dot"></i>School holiday</span><span><i style="background:#EC4899"></i>Birthday</span><span><i style="background:#22A049"></i>Sales</span><span><i style="background:#F2C200"></i>Client & admin</span><span><i style="background:#F08A24"></i>Recruit</span><span><i style="background:#3B82F6"></i>Meeting / learning</span><span><i style="background:#E5484D"></i>Personal</span></div>'; }
  /* portraits: downloaded only when a member's photo version changes, kept on the phone */
  var photoCache = LS.get('photos', {});
  function photoOf(m) { var p = m && m.photoV && photoCache[m.id]; return p && p.v === m.photoV ? p.d : ''; }
  function loadPhotos() {
    var need = members().filter(function (m) { return m.photoV && (!photoCache[m.id] || photoCache[m.id].v !== m.photoV); }).map(function (m) { return m.id; });
    if (!need.length) return;
    api('photos', {ids: need}).then(function (j) { Object.keys(j.photos || {}).forEach(function (id) { photoCache[id] = j.photos[id]; }); try { LS.set('photos', photoCache); } catch (x) {} render(); }, function () {});
  }
  function avatar(m, size) {
    var ph = photoOf(m); if (ph) return '<img class="av' + (size ? ' av-' + size : '') + ' photo" src="data:image/jpeg;base64,' + ph + '" alt="' + esc(shortName(m)) + '">'; var sh = shortName(m), t = Array.from(sh).length <= 3 ? sh.toUpperCase() : initials(sh); return '<span class="av' + (size ? ' av-' + size : '') + '" style="background:' + esc(m.color || '#999') + '">' + esc(t) + '</span>'; }
  function T(type) { return C.TYPES[type] || {label: 'Event', emoji: '📌', work: 0}; }
  function evTitle(e) { return e.busy ? 'Busy' : (T(e.type).emoji + ' ' + e.title); }
  function evTime(e) { if (e.allDay) return 'All day'; return hm(sMs(e)) + ' – ' + hm(eMs(e)); }
  var ansCache = {ver: -1, map: {}};
  function ansOf(e) {   // {memberId: 'yes'|'no'} for this event (invitations + team-event attendance)
    if (ansCache.ver !== S.ver || ansCache.data !== S.data) { ansCache = {ver: S.ver, data: S.data, map: {}}; ((S.data && S.data.msgs) || []).forEach(function (m) { if (m.kind === 'rsvp') { var k = m.to.slice(3); (ansCache.map[k] = ansCache.map[k] || {})[m.from] = m.text; } }); }
    return ansCache.map[e.base || e.id] || {};
  }
  function invited(e, id) { return !e.all && e.ownerId !== id && (e.with || []).indexOf(id) >= 0; }
  function pendingFor(e, id) { return invited(e, id) && !ansOf(e)[id]; }
  /* light colour: an invitation not answered yet, or a team event this person has not said Going to (the creator counts as going) */
  function faded(e, id) { return pendingFor(e, id) || (!!e.all && e.ownerId !== id && ansOf(e)[id] !== 'yes'); }
  function involves(e, id) { return e.ownerId === id || ((e.with || []).indexOf(id) >= 0 && ansOf(e)[id] !== 'no') || !!e.all; }
  function myInvites() { var my = me().id; return events().filter(function (e) { return pendingFor(e, my) && eMs(e) > Date.now() && e.out !== 'cancel'; }).sort(function (a, b) { return sMs(a) - sMs(b); }); }
  /* Am I free for this invitation / team event? Worked out on the phone from my own calendar (no AI call, so it is instant
     and nothing leaves the phone). Firm = events I own or said yes to; "maybe" = other invitations / team events I have not
     answered. Shows what clashes, and what I have in the hour before and the hour after. */
  function freeCheck(e) {
    var my = me().id, s = sMs(e), en = eMs(e), HOUR = 3600e3, base = e.base || e.id;
    var mine = events().filter(function (x) {
      if (x.id === e.id || (x.base || x.id) === base || x.bday || x.busy || x.out === 'cancel' || x.rep === 'y') return false;
      if (String(x.id).indexOf('td-') === 0 && (x.allDay || /^✅/.test(x.title))) return false;   // to-dos without a time, or already done
      return involves(x, my);
    }).map(function (x) { return {x: x, s: sMs(x), e: eMs(x), soft: faded(x, my)}; }).sort(function (a, b) { return a.s - b.s; });
    var r = {allDay: !!e.allDay, clash: [], maybe: [], before: [], after: [], day: [], whole: []};
    var d0 = keyMs(dayKey(s)), d1 = keyMs(dayKey(en - 1)) + DAY;
    mine.forEach(function (o) {
      if (o.e <= d0 || o.s >= d1) return;
      if (o.x.allDay) { r.whole.push(o); return; }
      r.day.push(o);
      if (r.allDay) return;
      if (o.s < en && o.e > s) (o.soft ? r.maybe : r.clash).push(o);
      else if (o.e <= s && o.e > s - HOUR) r.before.push(o);
      else if (o.s >= en && o.s < en + HOUR) r.after.push(o);
    });
    r.level = r.allDay ? (r.day.length ? 'info' : 'free') : r.clash.length ? 'busy' : r.maybe.length ? 'maybe' : (r.before.length || r.after.length) ? 'tight' : 'free';
    return r;
  }
  function gapTxt(ms) { var m = Math.round(ms / 60e3); return m <= 0 ? 'back to back' : m + ' min'; }
  function freeCheckHtml(e) {
    if (eMs(e) <= Date.now() || e.out === 'cancel') return '';
    var r = freeCheck(e), s = sMs(e), en = eMs(e);
    var line = function (o, extra) { return '<li><b>' + esc(evTime(o.x)) + '</b> ' + esc(T(o.x.type).emoji + ' ' + o.x.title) + (o.soft ? ' <i>(not answered yet)</i>' : '') + (extra ? ' <span class="muted">· ' + esc(extra) + '</span>' : '') + '</li>'; };
    var head = r.level === 'busy' ? '❌ You are not free: it clashes with ' + r.clash.length + ' of your events'
      : r.level === 'maybe' ? '⚠️ Maybe: it overlaps something you have not answered yet'
      : r.level === 'tight' ? '⚠️ You are free, but it is tight'
      : r.level === 'info' ? 'ℹ️ All-day event: you have ' + r.day.length + ' timed event' + (r.day.length > 1 ? 's' : '') + ' that day'
      : '✅ You are free';
    var h = '<div class="freechk ' + r.level + '"><p class="fc-head">' + head + '</p>';
    if (r.allDay) { if (r.day.length) h += '<ul>' + r.day.map(function (o) { return line(o); }).join('') + '</ul>'; }
    else {
      if (r.clash.length || r.maybe.length) h += '<p class="fc-sub">Same time</p><ul>' + r.clash.concat(r.maybe).map(function (o) { return line(o); }).join('') + '</ul>';
      h += '<p class="fc-sub">1 hour before (' + esc(hm(s - 3600e3)) + ' – ' + esc(hm(s)) + ')</p>' + (r.before.length ? '<ul>' + r.before.map(function (o) { return line(o, 'ends ' + gapTxt(s - o.e) + (s - o.e > 0 ? ' before' : '')); }).join('') + '</ul>' : '<p class="fc-none">Nothing</p>');
      h += '<p class="fc-sub">1 hour after (' + esc(hm(en)) + ' – ' + esc(hm(en + 3600e3)) + ')</p>' + (r.after.length ? '<ul>' + r.after.map(function (o) { return line(o, 'starts ' + gapTxt(o.s - en) + (o.s - en > 0 ? ' after' : '')); }).join('') + '</ul>' : '<p class="fc-none">Nothing</p>');
    }
    if (r.whole.length) h += '<p class="fc-sub">All day that day</p><ul>' + r.whole.map(function (o) { return '<li>' + esc(T(o.x.type).emoji + ' ' + o.x.title) + (o.soft ? ' <i>(not answered yet)</i>' : '') + '</li>'; }).join('') + '</ul>';
    return h + '<button class="link" data-act="goto-day" data-k="' + dayKey(s) + '">📅 See my whole day (' + r.day.length + ' event' + (r.day.length === 1 ? '' : 's') + ')</button><p class="tiny muted">Checked against your own calendar on this phone.</p></div>';
  }
  /* Invitation at a glance: who invited me, the DAY of the week, the date, the time and whether I am free, all in big
     type so it can be read in one look (owner's request). Used on Invitations, the event page and unanswered team events. */
  function inviteHero(e, teamEv) {
    var o = mem(e.ownerId), s = sMs(e), k = dayKey(s), p = P(keyMs(k)), today = dayKey(Date.now());
    var days = Math.round((keyMs(k) - keyMs(today)) / DAY);
    var rel = days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : days > 1 && days < 7 ? 'In ' + days + ' days' : days >= 7 && days < 14 ? 'Next week' : days >= 14 ? 'In ' + Math.round(days / 7) + ' weeks' : '';
    var r = eMs(e) > Date.now() && e.out !== 'cancel' ? freeCheck(e) : null;
    var verdict = !r ? '' : r.level === 'busy' ? ['busy', '❌ NOT FREE', 'Clashes with ' + r.clash.length + ' of your events']
      : r.level === 'maybe' ? ['maybe', '⚠️ MAYBE', 'Overlaps something not answered yet']
      : r.level === 'tight' ? ['tight', '⚠️ FREE, BUT TIGHT', 'Something within 1 hour before or after']
      : r.level === 'info' ? ['info', 'ℹ️ ALL DAY', r.day.length + ' other event' + (r.day.length === 1 ? '' : 's') + ' that day']
      : ['free', '✅ YOU ARE FREE', 'Nothing at that time'];
    return '<div class="ihero">' +
      '<div class="ih-from">' + avatar(o, 'md') + '<div><b>' + esc(shortName(o)) + '</b><span>' + (teamEv ? 'team event · are you going?' : 'invited you') + '</span></div></div>' +
      '<div class="ih-when"><div class="ih-day">' + WEEKDAY[p.w] + (rel ? ' <em>' + rel + '</em>' : '') + '</div>' +
      '<div class="ih-date">' + p.d + ' ' + MONTH[p.m] + ' ' + p.y + '</div>' +
      '<div class="ih-time">' + (e.allDay ? 'All day' : esc(hm(s)) + ' – ' + esc(hm(eMs(e)))) + '</div></div>' +
      '<div class="ih-what">' + esc(T(e.type).emoji + ' ' + e.title) + (e.place ? '<span>📍 ' + esc(e.place) + '</span>' : '') + '</div>' +
      (verdict ? '<div class="ih-free ' + verdict[0] + '"><b>' + verdict[1] + '</b><span>' + esc(verdict[2]) + '</span></div>' : '') +
      '</div>';
  }
  function isWork(e) { var t = e.type || e.t; return !!(C.TYPES[t] && C.TYPES[t].work); }
  function needsConfirm(e) { return !e.occ && !e.bday && C.creditId(e) === me().id && !e.busy && isWork(e) && !e.out && eMs(e) <= Date.now(); }
  function rawEvents() { return (S.data && S.data.events) || []; }
  /* Repeating events are expanded into their dates; team birthdays (Me → My birthday) appear for everyone. Cached per data version. */
  var expCache = {k: null, src: null, v: []};
  function events() {
    var src = rawEvents(), ms = members(), k = S.ver + '|' + mutSeq + '|' + src.length + '|' + (S.range ? S.range.from + S.range.to : '') + '|' + ms.map(function (m) { return m.bday || ''; }).join(',') + '|' + todos().map(function (x) { return x.id + x.due + (x.at || '') + (x.done ? 1 : 0) + x.text; }).join(',');
    if (expCache.src === src && expCache.k === k) return expCache.v;
    var A = S.range ? Date.parse(S.range.from) : Date.now() - 60 * DAY, B = S.range ? Date.parse(S.range.to) : Date.now() + 120 * DAY, out = [];
    src.forEach(function (e) {
      if (!e.rep) { out.push(e); return; }
      C.occurrences(e, A, B).forEach(function (o) {
        if (o.n === 0) { out.push(e); return; }
        var c = Object.assign({}, e, {id: e.id + '~' + dayKey(o.s), base: e.id, occ: dayKey(o.s), out: '', anp: 0, noc: 0, cases: []});
        if (e.allDay) { c.start = dayKey(o.s); c.end = dayKey(o.e - 1); } else { c.start = new Date(o.s).toISOString(); c.end = new Date(o.e).toISOString(); }
        out.push(c);
      });
    });
    var y0 = P(A).y, y1 = P(B).y;
    ms.forEach(function (m) {
      if (!m.bday || m.active === false) return;
      for (var y = y0; y <= y1; y++) { var kk = y + '-' + m.bday; if (keyMs(kk) >= A - DAY && keyMs(kk) < B) out.push({id: 'bd-' + m.id + '-' + y, ownerId: m.id, title: '🎂 ' + shortName(m) + '’s birthday', type: 'personal', allDay: true, start: kk, end: kk, vis: 'team', with: [], out: '', bday: true}); }
    });
    var my = me().id;   // my to-dos with a date: on my calendar (only I see them)
    todos().forEach(function (x) {
      if (isNote(x) || x.daily || !x.due || x.noCal) return;
      var s0 = x.at ? Date.parse(x.due + 'T' + x.at + ':00+08:00') : keyMs(x.due); if (s0 < A - DAY || s0 >= B) return;
      out.push({id: 'td-' + x.id, ownerId: my, title: (x.done ? '✅ ' : '☑️ ') + x.text, type: 'personal', allDay: !x.at, start: x.at ? new Date(s0).toISOString() : x.due, end: x.at ? new Date(s0 + 30 * 60e3).toISOString() : x.due, vis: 'private', with: [], out: '', todo: x.id, place: '', notes: x.notes || ''});
    });
    expCache = {k: k, src: src, v: out};
    return out;
  }
  var fCache = {k: null, v: null};
  function filtered() {
    var key = S.filter + '|' + kindNow() + '|' + S.ver + '|' + mutSeq + '|' + (S.data && S.data.events && S.data.events.length);
    if (fCache.k === key && fCache.d === S.data && fCache.e === (S.data && S.data.events)) return fCache.v;
    fCache = {k: key, d: S.data, e: S.data && S.data.events, v: filteredRaw()};
    return fCache.v;
  }
  function filteredRaw() {
    var f = S.filter, id = me().id;
    var group = f.indexOf('me+') === 0 ? f.slice(3).split('.') : null;   // merged view: me + one or several teammates
    var list = events().filter(function (e) { return f === 'all' || (f === 'me' ? involves(e, id) : group ? involves(e, id) || group.some(function (g) { return involves(e, g); }) : involves(e, f)); });
    var kind = kindNow();
    if (kind === 'work') return list.filter(function (e) { return !e.busy && !e.bday && evGroup(e) !== 'r'; });
    if (kind === 'personal') return list.filter(function (e) { return !e.busy && !e.bday && !e.all && evGroup(e) === 'r'; });   // the red ones
    if (kind === 'together') return togetherOnly(list, [id].concat(group));
    return list;
  }
  /* which Show filter is on (Together only exists in a "Me + someone" view) */
  function kindNow() { var k = S.kind || 'all'; return k === 'together' && S.filter.indexOf('me+') !== 0 ? 'all' : k; }
  /* Events that ALL these people attend: one of them owns it and the others are invited (and did not say no), a team event none of
     them said no to, or each of them wrote the same thing at the same time in their own calendar. */
  function togetherOnly(list, people) {
    var norm = function (e) { return String(e.title || '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, ''); }, same = {};
    list.forEach(function (e) { if (e.busy || e.bday || e.todo) return; var k = sMs(e) + '|' + norm(e); (same[k] = same[k] || {})[e.ownerId] = 1; });
    var goes = function (e, p) { var a = ansOf(e)[p]; return e.ownerId === p || ((e.with || []).indexOf(p) >= 0 && a !== 'no') || (!!e.all && a !== 'no'); };
    return list.filter(function (e) {
      if (e.bday || e.todo || e.out === 'cancel') return false;
      var dup = !e.busy && same[sMs(e) + '|' + norm(e)];
      return people.every(function (p) { return goes(e, p) || !!(dup && dup[p]); });
    });
  }
  function kindRow() {
    var grp = S.filter.indexOf('me+') === 0, k = kindNow(), ids = grp ? groupIds(S.filter.slice(3)) : [];
    var opts = [['all', 'All'], ['work', '💼 Work'], ['personal', '🏠 Personal']];
    if (grp) opts.push(['together', '🤝 ' + [shortName(me())].concat(ids.slice(0, 2).map(function (x) { return shortName(mem(x)); })).join(' + ') + (ids.length > 2 ? ' +' + (ids.length - 2) : '') + ' together']);
    return '<div class="kinds">' + opts.map(function (o) { return '<button class="kind k-' + o[0] + (k === o[0] ? ' on' : '') + '" data-act="kind" data-k="' + o[0] + '">' + esc(o[1]) + '</button>'; }).join('') + '</div>';
  }
  var dayIdx = new WeakMap();
  function onDay(list, k) {
    var idx = dayIdx.get(list);
    if (!idx) {
      idx = {};
      list.forEach(function (e) {
        var s = sMs(e), en = eMs(e), kk = dayKey(s), last = dayKey(Math.max(s, en - 1));
        for (var i = 0; i < 62; i++) { (idx[kk] = idx[kk] || []).push(e); if (kk >= last) break; kk = addDays(kk, 1); }
      });
      dayIdx.set(list, idx);
    }
    return (idx[k] || []).slice().sort(function (x, y) { return (y.allDay ? 1 : 0) - (x.allDay ? 1 : 0) || sMs(x) - sMs(y); });
  }
  function toast(msg, kind) {
    var t = document.createElement('div'); t.className = 'toast' + (kind ? ' ' + kind : ''); t.textContent = msg;
    document.getElementById('toasts').appendChild(t); setTimeout(function () { t.classList.add('out'); }, 2800); setTimeout(function () { t.remove(); }, 3300);
  }
  var ERR = {
    pr_bad_code: 'That Prospecting code is not valid (it may have been replaced). Make a new one in Prospecting → Me → Connected apps.',
    pr_unreachable: 'Could not reach REDEFINE Prospecting. Try again in a minute.',
    ms_bad_code: 'That Meeting App link is not valid (it may have been replaced). In the Meeting App: ☰ Menu → Connect my REDEFINE Calendar.',
    ms_unreachable: 'Could not reach the REDEFINE Meeting App. Try again in a minute.',
    already_done: 'It already happened (Done / Closed), so it can’t be postponed.', same_time: 'Pick a different date or time.',
    not_an_appointment: 'That didn’t sound like an appointment. Say what, which day and what time.',
    bad_audio: 'That recording couldn’t be used. Try again (up to 60 seconds).', nothing_heard: 'Nothing was heard. Hold the phone closer and try again.', owner_only: 'Only the owner can change celebration themes.', bad_theme: 'Please pick the colours again.', bad_music: 'Use an MP3 or M4A file up to 5 MB.',
    wrong_code: 'That team code is not right.', wrong_pin: 'Wrong PIN for that name.', pin_4_digits: 'PIN must be 4–6 digits.', name_needed: 'Please type your name.',
    too_many_tries: 'Too many wrong tries. Wait 15 minutes.', no_login_match: 'No login account has this phone number. Check the number.', already_linked: 'This person is already linked to a login.', leader_only: 'Only a leader can link logins.', removed: 'Your leader removed this account.', signed_out: 'Please sign in again.',
    server_not_set_up: 'The team server is not set up yet.', title_needed: 'Please add a title.', date_needed: 'Please pick a date and time.',
    not_yours: 'Only the owner can change this.', not_found: 'That was deleted.', not_yet: 'This has not happened yet.', bad_anp: 'ANP looks wrong.',
    daily_limit: 'Daily photo limit reached. Try again tomorrow.', bad_photo: 'That photo could not be read. Try a smaller or clearer one.',
    ai_unreadable: 'The AI reply was messy. Please try that photo again.', no_api_key: 'Photo reading is not set up on the server yet.',
    no_credit: 'The AI account has no credit left. Tell your leader.', rate_limited: 'AI is busy. Try again in a minute.', ai_unavailable: 'AI is not available right now.',
    bad_api_key: 'The AI key on the server is wrong.', too_long: 'An event can be at most 14 days.', leader_only: 'Only leaders can do that.', manager_only: 'Only a GM or UM can choose direct agents.', unit_taken: 'That agent is already in another manager’s unit. Ask the GM to move them.',
    network: 'No connection. Check your internet.', busy: 'The server is busy right now. Please try again in a moment.', too_many: 'Too many events at once (max 300).', cannot_close: 'Only open / present / follow-up / closing can be closed.', bad_noc: 'NOC must be 1 to 50 cases.', plan_needed: 'Please type the plan name for each case.', mode_needed: 'Please pick M / Q / HY / Y for each case.', cases_needed: 'Add at least one case.', not_team_event: 'Attendance is only for whole-team events.', ended: 'This event has ended.', cancelled: 'This event was cancelled.', already_linked: 'One of you is already linked to someone else.', no_request: 'That request is no longer there.', not_linked: 'You are not linked.', short_taken: 'Someone already uses that short name. Try another.', bad_short: 'Use letters, numbers or emoji (up to 12).'
  };
  function errText(e) { return ERR[e && e.code] || ERR[e && e.message] || 'Something went wrong (' + ((e && (e.code || e.message)) || 'error') + ')'; }

  /* ---------- server ---------- */
  var live = [];   // requests on the way. A phone freezes them (and their timers) while the app is in the background, so their age is checked by the clock
  function dropFrozen(all) {   // all: also drop unfinished refreshes (safe to ask again); saves are only dropped once past their time limit
    var now = Date.now();
    live.slice().forEach(function (x) { if (now - x.at > x.max + 1000) x.kill(false); else if (all && x.op === 'sync') x.kill(true); });
  }
  function api(op, body) {
    if (!CFG.api) return Promise.reject({code: 'server_not_set_up'});
    var q = Object.assign({op: op, token: S.token}, body || {});
    var ctl = window.AbortController ? new AbortController() : null, slow = /^(voice|voicetodo|read|readtext|import|themeai|photo)$/.test(op);
    var max = slow ? 180e3 : op === 'sync' && wakeTry ? 15e3 : 30e3, timedOut = false, stale = false; if (op === 'sync') wakeTry = false;
    var rec = {op: op, at: Date.now(), max: max, kill: function (old) { if (!ctl) return; stale = old; timedOut = !old; ctl.abort(); }};
    var timer = setTimeout(function () { rec.kill(false); }, max);   // weak signal: give up instead of waiting forever
    var done = function () { clearTimeout(timer); live = live.filter(function (x) { return x !== rec; }); };
    var lost = function (x) {
      done(); if (stale) throw {code: 'network', stale: true};   // dropped on purpose: a fresh one is already on its way
      S.online = false;
      S.netWhy = timedOut ? 'Server did not answer in ' + Math.round(max / 1000) + ' s' : !navigator.onLine ? 'Phone has no internet' : 'Cannot reach the server (' + ((x && x.message) || 'blocked') + ')';
      fixBar(); throw {code: 'network'};
    };
    live.push(rec);
    return fetch(CFG.api, {method: 'POST', headers: {'Content-Type': 'text/plain;charset=utf-8'}, body: JSON.stringify(q), signal: ctl ? ctl.signal : undefined})
      .then(function (r) { return r.text().then(function (t) { return {t: t, st: r.status}; }); })
      .then(function (r) {
        done(); S.online = true; S.netWhy = '';   // the server answered, so the phone is online
        var j; try { j = JSON.parse(r.t); } catch (x) { S.netWhy = 'Server reply unreadable (HTTP ' + r.st + ')'; }
        fixBar(); if (!j) throw {code: 'bad_reply'};
        return j;
      }, lost)
      .then(function (j) {
        if (j.error) { if ((j.error === 'signed_out' || j.error === 'removed') && op !== 'signin' && op !== 'rlsignin') signOutLocal(j.error); throw {code: j.error}; }
        return j;
      });
  }
  function rangeFor() {
    var c = S.cursor, a = Date.UTC(c.y, c.m - 1, 1) - H8 - 7 * DAY, b = Date.UTC(c.y, c.m + 2, 1) - H8 + 7 * DAY;
    var t = Math.floor((Date.now() + H8) / DAY) * DAY - H8; a = Math.min(a, t - 40 * DAY); b = Math.max(b, t + 91 * DAY);   // whole days: the same question all day, so the server can answer "nothing changed"
    return {from: new Date(a).toISOString(), to: new Date(b).toISOString()};
  }
  var syncing = null, syncGen = 0, pendingOps = 0, mutSeq = 0, wakeTry = false;
  function sync(force) {
    if (!S.token) return Promise.resolve();
    if (syncing) return syncing;
    if (outbox().length) return flushOutbox().then(function (left) { if (left) { render(); return false; } return sync(true); });
    var r = rangeFor(), same = S.range && S.range.from === r.from && S.range.to === r.to, seq = mutSeq, gen = ++syncGen;
    if (Date.now() - (S.fullAt || 0) > 10 * 60e3) force = true;   // safety net: a complete copy at least every 10 minutes
    syncing = api('sync', {from: r.from, to: r.to, ver: same && !force ? S.ver : 0}).then(function (j) {
      if (gen !== syncGen) return false;   // a newer refresh took over
      syncing = null;
      if (seq !== mutSeq || pendingOps) { S.ver = 0; if (!pendingOps) setTimeout(function () { quietSync(true); }, 0); return false; }   // stale: a change happened meanwhile
      if (j.same) { if (Date.now() - (S.drawnAt || 0) > 60e3) render(); return false; }   // nothing new: only move the clock-based parts (past events, to confirm)
      var old = S.data; S.data = j; S.ver = j.ver; S.fullAt = Date.now(); S.range = r; S.stats = {};
      LS.set('cache', j);
      if (!LS.get('since', '')) LS.set('since', j.now);
      notifyNew(old, j);
      setTimeout(loadPhotos, 0);
      setTimeout(morningCheck, 900);
      if (j.me.mustChange) setTimeout(askNewPin, 300);
      else if (j.me.shortClash && j.me.shortClash.length) setTimeout(askNewShort, 300);
      if (pushOn() && j.me.devices === 0 && !S.repairTried) { S.repairTried = true; repairPush(false); }   // server lost this phone: reconnect quietly
      if (LS.get('mslink', '')) setTimeout(function () { linkMs(LS.get('mslink', '')); }, 0);
      else if (j.me.msLinked && !S.msPulled) { S.msPulled = true; api('mspull').then(function (x) { if (x.changed) quietSync(true); }, function () {}); }   // REDEFINE Meeting App: collect Kick Start appointments now
      if (LS.get('prlink', '')) setTimeout(function () { linkPr(LS.get('prlink', '')); }, 0);
      else if (j.me.prLinked && !S.prPulled) { S.prPulled = true; api('prpull').then(function (x) { if (x.changed) quietSync(true); }, function () {}); }   // REDEFINE Prospecting: collect new calls / appointments now
      render();
      return true;
    }, function (e) { if (gen !== syncGen) throw e; syncing = null; if (e.code === 'network') render(); throw e; });
    return syncing;
  }
  function quietSync(force) { return sync(force).catch(function () {}); }
  /* ---------- opening the app: refresh by itself ----------
     Drop anything the phone froze in the background, ask again at once, then after 1, 2, 4 and 8 s if the signal is not back yet.
     After that the normal timer keeps trying every 5 s while offline. */
  var WAKE_GAPS = [1e3, 2e3, 4e3, 8e3], wakeRun = 0, lastWake = 0;
  function wake() {
    if (!S.token || document.hidden || Date.now() - lastWake < 800) return;   // the phone reports one opening in several ways
    lastWake = Date.now(); var run = ++wakeRun, n = 0;
    dropFrozen(true); syncGen++; syncing = null; S.waking = true; fixBar();
    var end = function () { if (run === wakeRun) { S.waking = false; fixBar(); } };
    (function go() {
      if (run !== wakeRun) return;
      if (document.hidden || !S.token) return end();
      wakeTry = n === 0;
      quietSync().then(function () {
        if (run !== wakeRun) return;
        if (S.online || n >= WAKE_GAPS.length) return end();
        setTimeout(go, WAKE_GAPS[n++]);
      });
    })();
  }

  /* ---------- instant changes: update the screen first, save in the background ----------
     If the server refuses or there is no signal, the change is undone and a message explains why. */
  function optimistic(apply, op, body, ok, after) {
    var backup = JSON.stringify(S.data);
    if (apply) { try { apply(S.data); } catch (x) {} }
    mutSeq++; pendingOps++; ansCache.ver = -2; S.stats = {}; LS.set('cache', S.data); render();
    return apiRetry(op, body, 0).then(function (j) {
      pendingOps--; if (ok) toast(ok, 'good'); if (after) { try { after(j); } catch (x) {} render(); }
      quietSync(true); return j;
    }, function (e) {
      pendingOps--;
      if (e && e.code === 'network' && QUEUE_OK[op]) {   // no signal: keep it on this phone, send it when back online
        var box = outbox(); box.push({op: op, body: body, t: Date.now()}); LS.set('outbox', box); LS.set('cache', S.data);
        toast('📴 No signal. Saved on this phone; it will be sent when you are back online.', 'good'); render(); throw {code: 'queued'};
      }
      mutSeq++; S.data = JSON.parse(backup); ansCache.ver = -2; S.stats = {}; render();
      toast('Not saved: ' + errText(e), 'bad'); quietSync(true); throw e;
    });
  }
  /* ---------- outbox: changes made with no signal, sent in order once the phone is online again ---------- */
  var QUEUE_OK = {save: 1, del: 1, repone: 1, outcome: 1, postpone: 1, rsvp: 1, send: 1, delmsg: 1, checked: 1, todo: 1, tododel: 1, goal: 1, profile: 1, photo: 1};
  function outbox() { var b = LS.get('outbox', []); return Array.isArray(b) ? b : []; }
  var flushing = null;
  function flushOutbox() {   // resolves with how many are still waiting (0 = all sent)
    if (flushing) return flushing;
    flushing = (function next(sent) {
      var box = outbox(); if (!box.length) return Promise.resolve(0).then(function (x) { if (sent) toast('✅ ' + sent + ' change' + (sent > 1 ? 's' : '') + ' made offline ' + (sent > 1 ? 'were' : 'was') + ' sent.', 'good'); return x; });
      var it = box[0];
      return apiRetry(it.op, it.body, 0).then(function () { LS.set('outbox', outbox().slice(1)); return next(sent + 1); }, function (e) {
        var code = e && e.code;
        if (code === 'network' || code === 'busy' || code === 'bad_reply' || code === 'server_error') {
          // Is the phone really offline, or does only this one change fail? A small check tells them apart.
          return (code === 'network' ? probe() : Promise.resolve(true)).then(function (online) {
            if (!online) return box.length;                                                // really offline: try again later
            var b2 = outbox(); if (!b2.length) return 0;
            b2[0].tries = (b2[0].tries || 0) + 1;
            if (b2[0].tries < 3) { LS.set('outbox', b2); return b2.length; }               // try this one again on the next round
            setAside(b2[0], code); LS.set('outbox', b2.slice(1)); return next(sent);       // it keeps failing while online: move it aside so the app is not stuck offline
          });
        }
        LS.set('outbox', outbox().slice(1)); toast('Not saved (made offline): ' + errText(e), 'bad'); return next(sent);   // refused by the server: drop that one
      });
    })(0).then(function (left) { flushing = null; return left; }, function () { flushing = null; return outbox().length; });
    return flushing;
  }
  function probe() {   // true when the server answers at all (a cheap "anything new?" sync)
    var r = rangeFor();
    return api('sync', {from: r.from, to: r.to, ver: S.ver || 0, probe: 1}).then(function () { return true; }, function (e) { return !(e && e.code === 'network'); });
  }
  var OP_WORD = {save: 'an event', del: 'a delete', repone: 'a reply', outcome: 'a result', postpone: 'a postpone', rsvp: 'a going / can’t go', send: 'a message', delmsg: 'a message delete', checked: 'a check-in', todo: 'a to-do', tododel: 'a to-do delete', goal: 'a goal', profile: 'your profile', photo: 'your photo'};
  function setAside(it, code) {   // keep a copy on the phone (never lost), tell the person once
    var keep = LS.get('outboxStuck', []); if (!Array.isArray(keep)) keep = [];
    keep.push({op: it.op, body: it.body, t: it.t, code: code, at: Date.now()}); LS.set('outboxStuck', keep.slice(-20));
    var title = it.body && (it.body.title || (it.body.ev && it.body.ev.title)) || '';
    toast('⚠️ One change made offline (' + (OP_WORD[it.op] || it.op) + (title ? ': ' + String(title).slice(0, 40) : '') + ') could not be sent. Please do it again.', 'bad');
  }
  function apiRetry(op, body, n) {
    return api(op, body).catch(function (e) {
      if (e && e.code === 'busy' && n < 3) return new Promise(function (ok) { setTimeout(ok, 1200 * (n + 1) + Math.random() * 800); }).then(function () { return apiRetry(op, body, n + 1); });
      throw e;
    });
  }
  function applyFor(op, q) {
    var my = me().id, now = new Date().toISOString(), tmp = 'tmp' + Math.random().toString(36).slice(2);
    var ev = function (d) { return (d.events || []).filter(function (x) { return x.id === q.id; })[0]; };
    if (op === 'outcome') return function (d) {
      var e = ev(d); if (!e) return; e.out = q.out || '';
      if (q.out === 'closed') {
        var cs = (q.cases || []).map(function (c) { return {plan: c.plan, anp: c.anp === '' || c.anp == null ? '' : Math.round(+c.anp * 100) / 100, mode: String(c.mode || '').toUpperCase()}; });
        if (cs.length) { e.cases = cs; e.noc = cs.length; e.anp = cs.reduce(function (t, c) { return t + (+c.anp || 0); }, 0); } else { e.noc = +q.noc || 1; e.anp = +q.anp || 0; e.cases = []; }
      } else { e.cases = []; e.noc = 0; e.anp = 0; }
      if (q.count != null && e.type === 'approach') e.count = +q.count;
    };
    if (op === 'myunit') return function (d) { var my = d.me && d.me.id; (d.members || []).forEach(function (m) { if (m.id === q.id) m.unit = q.on ? my : (m.unit === my ? '' : m.unit); }); };
    if (op === 'member' && (q.rank != null || q.unit != null)) return function (d) {
      (d.members || []).forEach(function (m) {
        if (m.id === q.id) { if (q.rank != null) { m.rank = q.rank; if (q.rank) m.unit = ''; } if (q.unit != null) m.unit = q.unit; }
        else if (q.rank === '' && m.unit === q.id) m.unit = '';
      });
    };
    if (op === 'rsvp') return function (d) {
      d.msgs = d.msgs.filter(function (m) { return !(m.to === 'ev:' + q.id && m.from === my && m.kind === 'rsvp'); });
      if (q.answer) d.msgs.push({id: tmp, to: 'ev:' + q.id, from: my, kind: 'rsvp', text: q.answer, created: now});
    };
    if (op === 'send') return function (d) {
      if (q.kind === 'cheer') {
        var had = d.msgs.some(function (m) { return m.to === q.to && m.from === my && m.kind === 'cheer'; });
        d.msgs = d.msgs.filter(function (m) { return !(m.to === q.to && m.from === my && m.kind === 'cheer'); });
        if (!had) d.msgs.push({id: tmp, to: q.to, from: my, kind: 'cheer', text: '👏', created: now});
      } else d.msgs.push({id: tmp, to: q.to, from: my, kind: 'text', text: q.text, created: now});
    };
    if (op === 'delmsg') return function (d) { d.msgs = d.msgs.filter(function (m) { return m.id !== q.id; }); };
    if (op === 'profile' && q.bday != null) return function (d) { var b = String(q.bday), md = b.length === 10 ? b.slice(5) : b; d.me.bday = md; d.me.bdayYear = md && b.length === 10 ? b.slice(0, 4) : ''; d.members.forEach(function (m) { if (m.id === my) m.bday = md; }); };
    if (op === 'profile') return function (d) { [d.me].concat(d.members.filter(function (m) { return m.id === my; })).forEach(function (m) { if (q.color) m.color = q.color; if (q.short) { m.short = q.short; d.me.shortSet = true; } }); };
    if (op === 'todo') return function (d) {
      var it = q.item; d.todos = d.todos || []; var ex = d.todos.filter(function (x) { return x.id === it.id; })[0], note = ex ? ex.kind === 'note' : it.kind === 'note';
      var dl = note ? '' : C.repNorm(it.daily), at = note ? '' : it.at || '', due = note || dl ? '' : (it.due || (at ? dayKey(Date.now()) : ''));
      if (ex) { ex.text = it.text; ex.updated = now; if (!note) { ex.q = String(it.q || '1'); ex.due = due; ex.at = at; var sameRep = ex.daily === dl; ex.daily = dl; if (it.noCal != null) ex.noCal = it.noCal && due ? '1' : ''; ex.done = !it.done ? '' : dl ? (ex.done && sameRep && C.repDone(ex, dayKey(Date.now())) ? ex.done : now) : (ex.done || now); if (it.notes != null) ex.notes = it.notes; } }
      else d.todos.push({id: it.id || tmp, kind: note ? 'note' : '', text: it.text, q: note ? '' : String(it.q || '1'), due: due, at: at, daily: dl, noCal: it.noCal && due ? '1' : '', notes: it.notes || '', done: '', created: now, updated: now});
    };
    if (op === 'checked') return function (d) { (d.events || []).forEach(function (x) { if (x.id === q.id) x.source = 'voiceok'; }); };
    if (op === 'postpone') return function (d) { (d.events || []).forEach(function (x) { if (x.id !== q.id) return; var s0 = sMs(x), dur = Math.max(0, eMs(x) - s0) || 3600e3; if (x.allDay) { x.start = q.date; x.end = q.date; } else { var ns = Date.parse(q.date + 'T' + q.time + ':00+08:00'); x.start = new Date(ns).toISOString(); x.end = new Date(ns + dur).toISOString(); } x.out = ''; }); };
    if (op === 'tododel') return function (d) { d.todos = (d.todos || []).filter(function (x) { return x.id !== q.id; }); };
    if (op === 'goal') return function (d) { d.goals = (d.goals || []).filter(function (g) { return g.key !== q.key; }); if (q.anp !== '') d.goals.push({key: q.key, anp: String(q.anp)}); };
    if (op === 'repone') return function (d) {
      var b = ev(d); if (!b) return; var sk = b.skip ? String(b.skip).split(',') : []; if (sk.indexOf(q.date) < 0) sk.push(q.date); b.skip = sk.join(',');
      if (q.event) d.events.push(Object.assign({}, q.view || {}, {id: tmp, ownerId: my, rep: '', repEnd: '', skip: '', out: '', anp: 0, noc: 0, cases: []}));
    };
    if (op === 'del') return function (d) { d.events = d.events.filter(function (x) { return x.id !== q.id; }); };
    return null;
  }

  /* ---------- WhatsApp-style banners, sound, reminders ---------- */
  var audio = null;
  function ding() {
    try {
      if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
      var t = audio.currentTime;[880, 1320].forEach(function (f, i) {
        var o = audio.createOscillator(), g = audio.createGain(); o.frequency.value = f; o.type = 'sine';
        g.gain.setValueAtTime(0.0001, t + i * 0.12); g.gain.exponentialRampToValueAtTime(0.18, t + i * 0.12 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.12 + 0.3);
        o.connect(g); g.connect(audio.destination); o.start(t + i * 0.12); o.stop(t + i * 0.12 + 0.35);
      });
      if (navigator.vibrate) navigator.vibrate(80);
    } catch (e) {}
  }
  var bannerTimer = null;
  function banner(who, title, body, url) {
    var el = document.getElementById('banner');
    el.innerHTML = '<div class="bn">' + (who ? avatar(who) : '<span class="av" style="background:#14213D">🔔</span>') + '<div class="bn-t"><b>' + esc(title) + '</b><span>' + esc(body) + '</span></div></div>';
    el.className = 'show'; el.onclick = function () { el.className = ''; if (url) location.hash = url; };
    var y0 = null; el.ontouchstart = function (t) { y0 = t.touches[0].clientY; };
    el.ontouchmove = function (t) { if (y0 != null && y0 - t.touches[0].clientY > 25) { el.className = ''; y0 = null; } };
    clearTimeout(bannerTimer); bannerTimer = setTimeout(function () { el.className = ''; }, 5500);
    ding();
    if (document.hidden && 'Notification' in window && Notification.permission === 'granted' && !pushOn()) {
      navigator.serviceWorker && navigator.serviceWorker.ready.then(function (reg) { reg.showNotification(title, {body: body, icon: 'icons/icon-192.png', tag: url || 'rcal', data: {rcal: 1, url: url}}); }).catch(function () {});
    }
  }
  function evById(id, data) { return ((data || S.data).events || []).filter(function (x) { return x.id === id; })[0]; }
  /* Is this comment / cheer meant for me? Same rule as the server's pop-ups (core.js commentTargets). */
  function forMe(m, data) {
    data = data || S.data; var my = data.me.id; if (m.from === my || m.kind === 'rsvp') return false;
    var e = evById(m.to.slice(3), data); if (!e || e.busy) return false;
    if (m.kind === 'cheer') return e.ownerId === my;
    var earlier = data.msgs.filter(function (x) { return x.to === m.to && x.created < m.created; });
    return C.commentTargets(e, earlier, m.from, data.members).indexOf(my) >= 0;
  }
  function notifyNew(old, now) {
    if (!old || !old.msgs || old.me.id !== now.me.id) return;
    var seen = {}; old.msgs.forEach(function (m) { seen[m.id] = 1; });
    var fresh = now.msgs.filter(function (m) { return !seen[m.id] && Date.now() - Date.parse(m.created) < 15 * 60e3 && forMe(m, now); });
    // someone just closed: 🎉 to everyone (the pop-up when the app is closed comes from the server)
    var was = {}; old.events.forEach(function (e) { was[e.id] = e.out; });
    var wins = now.events.filter(function (e) { return e.out === 'closed' && was[e.id] !== undefined && was[e.id] !== 'closed' && e.ownerId !== now.me.id; });
    if (wins.length) { var w = wins[0], wm = mem(w.ownerId); banner(wm, '🎉 ' + wm.name + ' closed ' + (w.noc > 1 ? w.noc + ' cases' : 'a case') + '!', 'Tap to cheer them on 👏', '#/e/' + w.id); }
    var last = fresh[fresh.length - 1]; if (!last) return;
    var url = '#/e/' + last.to.slice(3) + '/c'; if (location.hash.indexOf('#/e/' + last.to.slice(3)) === 0) { markRead(); return; }
    var e = evById(last.to.slice(3), now), who = mem(last.from);
    banner(who, (last.kind === 'cheer' ? who.name + ' cheered 👏' : who.name + ' 💬 ' + (e ? e.title : '')) + (fresh.length > 1 ? ' (+' + (fresh.length - 1) + ')' : ''), last.kind === 'cheer' ? 'on ' + (e ? e.title : 'your event') : last.text, url);
  }
  // In-app reminders while the app is open (pop-ups when closed come from the server through Firebase)
  function checkReminders() {
    if (!S.data) return;
    var now = Date.now(), my = me().id, changed = false;
    events().forEach(function (e) {
      if (e.busy || e.allDay || e.out === 'cancel' || !involves(e, my) || S.reminded[e.id]) return;
      var lead = e.all ? C.TEAM_REMIND : e.ownerId === my && e.remind !== '' && e.remind != null ? +e.remind : 15, st = sMs(e);
      if (!e.all && e.ownerId === my && e.remind === '') return;
      if (now >= st - lead * 60e3 && now < st + 5 * 60e3) {
        S.reminded[e.id] = 1; changed = true;
        banner(mem(e.ownerId), '⏰ ' + e.title, (st > now ? 'In ' + Math.max(1, Math.round((st - now) / 60e3)) + ' min' : 'Starting now') + ' · ' + hm(st) + (e.place ? ' · ' + e.place : ''), '#/e/' + e.id);
      }
    });
    if (changed) { var keep = {}; Object.keys(S.reminded).slice(-300).forEach(function (k) { keep[k] = 1; }); S.reminded = keep; LS.set('reminded', keep); }
  }

  /* ---------- unread comments ---------- */
  function markRead() { S.lastRead.feed = new Date().toISOString(); LS.set('lastRead', S.lastRead); }
  function feedItems() { return S.data ? (S.data.msgs || []).filter(function (m) { return forMe(m); }).sort(function (a, b) { return a.created < b.created ? 1 : -1; }) : []; }
  function unreadAll() { var since = S.lastRead.feed || LS.get('since', '') || ''; return feedItems().filter(function (m) { return m.created > since; }).length; }
  function toConfirm() { return events().filter(function (e) { return needsConfirm(e) && Date.now() - eMs(e) < 45 * DAY; }).sort(function (a, b) { return sMs(a) - sMs(b); }); }

  /* ---------- push (Firebase) ---------- */
  function pushOn() { return !!(CFG.firebase && LS.get('pushToken', '') && 'Notification' in window && Notification.permission === 'granted'); }
  function isIOS() { return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }
  function standalone() { return window.navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches); }
  function loadScript(src) { return new Promise(function (ok, bad) { var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = bad; document.head.appendChild(s); }); }
  var fbReady = null;
  function firebaseMessaging() {
    if (!fbReady) fbReady = loadScript('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js')
      .then(function () { return loadScript('https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js'); })
      .then(function () {
        if (!firebase.apps.length) firebase.initializeApp(CFG.firebase);
        var m = firebase.messaging();
        return m;
      });
    return fbReady;
  }
  function enablePush() {
    if (!('Notification' in window) || !('serviceWorker' in navigator)) {
      if (isIOS() && !standalone()) return modal(installHelp(true));
      return toast('This browser cannot show notifications. Try Chrome or Safari.', 'bad');
    }
    if (isIOS() && !standalone()) return modal(installHelp(true));
    return Notification.requestPermission().then(function (p) {
      if (p !== 'granted') { toast('Notifications are blocked. Allow them in your phone settings for this app.', 'bad'); render(); return; }
      if (!CFG.firebase) { toast('Banners work while the app is open. Pop-ups when closed are not set up yet.'); render(); return; }
      return navigator.serviceWorker.ready.then(function (reg) {
        return firebaseMessaging().then(function (m) { return m.getToken({vapidKey: CFG.vapidKey, serviceWorkerRegistration: reg}); });
      }).then(function (t) {
        if (!t) throw {code: 'no_token'};
        return api('pushreg', {pushToken: t}).then(function () { LS.set('pushToken', t); toast('Pop-ups are on for this phone 🔔', 'good'); return api('pushtest'); });
      }).then(function () { quietSync(true); }, function (e) { toast('Could not turn on pop-ups: ' + errText(e), 'bad'); });
    });
  }
  /* Make a brand-new registration: drop the old one (it may have been cancelled by Apple / Google) and ask again. */
  var repairing = false;
  function repairPush(loud) {
    if (repairing || !CFG.firebase || !('Notification' in window) || Notification.permission !== 'granted') { if (loud) enablePush(); return Promise.resolve(); }
    repairing = true;
    if (loud) toast('Reconnecting pop-ups…');
    return navigator.serviceWorker.ready.then(function (reg) {
      return firebaseMessaging().then(function (m) {
        return m.deleteToken().catch(function () {}).then(function () { return reg.pushManager.getSubscription(); })
          .then(function (sub) { return sub ? sub.unsubscribe().catch(function () {}) : null; })
          .then(function () { return m.getToken({vapidKey: CFG.vapidKey, serviceWorkerRegistration: reg}); });
      });
    }).then(function (t) {
      if (!t) throw {code: 'no_token'};
      return api('pushreg', {pushToken: t}).then(function () { LS.set('pushToken', t); });
    }).then(function () {
      repairing = false; if (loud) toast('Pop-ups reconnected 🔔 Try the 15-second test.', 'good'); return quietSync(true);
    }, function (e) { repairing = false; if (loud) toast('Could not reconnect: ' + errText(e), 'bad'); });
  }
  function refreshPush() {   // tokens can change; re-register quietly on each start
    if (!CFG.firebase || !LS.get('pushToken', '') || !('Notification' in window) || Notification.permission !== 'granted') return;
    navigator.serviceWorker.ready.then(function (reg) {
      return firebaseMessaging().then(function (m) { return m.getToken({vapidKey: CFG.vapidKey, serviceWorkerRegistration: reg}); });
    }).then(function (t) { if (t && t !== LS.get('pushToken', '')) return api('pushreg', {pushToken: t}).then(function () { LS.set('pushToken', t); }); }).catch(function () {});
  }

  // A pop-up arrived while the app is on screen: show the in-app banner (iPhone already shows its own notification).
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', function (ev) {
    var m = ev.data && ev.data.rcalPush; if (!m) return;
    if (!isIOS()) banner(null, m.title, m.body, m.url);
    quietSync(true);
  });

  /* ---------- modal ---------- */
  function modal(html, onMount) {
    var root = document.getElementById('modal-root');
    root.innerHTML = '<div class="scrim" data-act="close-modal"></div><div class="sheet" role="dialog" aria-modal="true">' + html + '</div>';
    root.className = 'open'; document.body.classList.add('locked');
    var sh = root.querySelector('.sheet');
    if (onMount) onMount(sh);
    var scr = root.querySelector('.scrim'); if (scr && scr.dataset.act === 'close-modal' && sh === root.querySelector('.sheet')) sh.classList.add('can-swipe');
    segPills();
  }
  /* closing slides the sheet down: a copy of it animates out on its own layer, so the real modal is empty at once
     (code that closes one box and opens the next straight away keeps working) */
  function closeModal() {
    var r = document.getElementById('modal-root'), sh = r.querySelector('.sheet');
    if (sh && r.className === 'open' && !reducedMotion()) {
      var g = document.createElement('div'); g.className = 'modal-ghost'; g.setAttribute('aria-hidden', 'true');
      var cs = sh.cloneNode(true), sc = r.querySelector('.scrim'), top = sh.scrollTop, cur = sh.style.transform;
      cs.classList.remove('dragging', 'snap'); cs.style.transform = '';
      if (sc) { var sc2 = sc.cloneNode(false); sc2.style.opacity = sc.style.opacity; g.appendChild(sc2); }
      g.appendChild(cs); document.body.appendChild(g); cs.scrollTop = top;
      if (cur) { cs.style.animation = 'none'; cs.style.transform = cur; cs.offsetWidth; cs.style.transition = 'transform .3s cubic-bezier(.32,.72,0,1)'; cs.style.transform = 'translate3d(0,105%,0)'; }
      setTimeout(function () { g.remove(); }, 360);
    }
    r.className = ''; r.innerHTML = ''; document.body.classList.remove('locked');
  }
  function reducedMotion() { return !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); }
  /* ---------- iPhone feel: a pill slides between the choices of every segmented control ---------- */
  var SEGX = {};
  function segPills() {
    document.querySelectorAll('.seg').forEach(function (seg, i) {
      var on = seg.querySelector(':scope > button.on'), pill = seg.querySelector(':scope > .seg-pill');
      var key = (seg.closest('.sheet') ? 'm' : 'p') + i + ':' + ((seg.querySelector(':scope > button') || {dataset: {}}).dataset.act || '');
      if (!on) { if (pill) pill.remove(); seg.classList.remove('pilled'); return; }
      var box = {x: on.offsetLeft, y: on.offsetTop, w: on.offsetWidth, h: on.offsetHeight};
      if (!box.w) return;
      var fresh = !pill;
      if (fresh) { pill = document.createElement('i'); pill.className = 'seg-pill'; seg.insertBefore(pill, seg.firstChild); seg.classList.add('pilled'); }
      var last = SEGX[key], place = function (b, anim) { pill.style.transition = anim ? '' : 'none'; pill.style.width = b.w + 'px'; pill.style.height = b.h + 'px'; pill.style.transform = 'translate3d(' + b.x + 'px,' + b.y + 'px,0)'; };
      if (fresh && last && (last.x !== box.x || last.y !== box.y) && !reducedMotion()) { place(last, false); pill.offsetWidth; place(box, true); }
      else place(box, !fresh);
      SEGX[key] = box;
    });
  }
  window.addEventListener('resize', function () { SEGX = {}; document.querySelectorAll('.seg-pill').forEach(function (p) { p.remove(); }); segPills(); });
  document.addEventListener('click', function () { requestAnimationFrame(segPills); });   // boxes that flip their own buttons without a full redraw
  /* ---------- swipe a sheet down to close it (only from the top of the sheet, like iPhone) ---------- */
  var SW = null;
  document.addEventListener('touchstart', function (ev) {
    SW = null;
    var sh = ev.target.closest && ev.target.closest('#modal-root .sheet.can-swipe'); if (!sh || ev.touches.length > 1 || innerWidth >= 760) return;
    if (ev.target.closest('input, textarea, select, .chips, [data-noswipe]') || sh.scrollTop > 0) return;
    SW = {sh: sh, y: ev.touches[0].clientY, x: ev.touches[0].clientX, t: Date.now(), dy: 0, on: false};
  }, {passive: true});
  document.addEventListener('touchmove', function (ev) {
    if (!SW) return;
    var dy = ev.touches[0].clientY - SW.y, dx = ev.touches[0].clientX - SW.x;
    if (!SW.on) {
      if (Math.abs(dy) < 6 && Math.abs(dx) < 6) return;
      if (dy <= 0 || Math.abs(dx) > Math.abs(dy) || SW.sh.scrollTop > 0) { SW = null; return; }
      SW.on = true; SW.sh.classList.remove('snap'); SW.sh.classList.add('dragging');
    }
    if (ev.cancelable) ev.preventDefault();
    SW.dy = Math.max(0, dy); if (SW.sh.classList.contains('dirty')) SW.dy = Math.pow(SW.dy, .75);   // something typed: it stretches but won't close
    SW.sh.style.transform = 'translate3d(0,' + SW.dy + 'px,0)';
    var scr = document.querySelector('#modal-root .scrim'); if (scr) { scr.style.transition = 'none'; scr.style.opacity = String(Math.max(.15, 1 - SW.dy / (SW.sh.offsetHeight || 600))); }
  }, {passive: false});
  function sheetSwipeEnd() {
    if (!SW) return; var s = SW; SW = null; if (!s.on) return;
    var v = s.dy / Math.max(1, Date.now() - s.t), sh = s.sh;
    sh.classList.remove('dragging');
    if (!sh.classList.contains('dirty') && (s.dy > Math.min(140, sh.offsetHeight * .3) || (v > .5 && s.dy > 30))) return closeModal();
    var scr = document.querySelector('#modal-root .scrim'); if (scr) { scr.style.transition = 'opacity .3s'; scr.style.opacity = ''; }
    sh.classList.add('snap'); sh.style.transform = '';
    setTimeout(function () { sh.classList.remove('snap'); }, 460);
  }
  document.addEventListener('input', function (ev) { var sh = ev.target.closest && ev.target.closest('#modal-root .sheet'); if (sh && /INPUT|TEXTAREA/.test(ev.target.tagName) && ev.target.type !== 'checkbox' && ev.target.type !== 'radio') sh.classList.add('dirty'); });
  document.addEventListener('touchend', sheetSwipeEnd); document.addEventListener('touchcancel', sheetSwipeEnd);
  document.addEventListener('touchstart', function () {}, {passive: true});   // lets iPhone show :active (the press-down look)
  /* ---------- iPhone feel: screens push in from the right and slide back out ---------- */
  var TABR = {'': 1, feed: 1, chat: 1, stats: 1, me: 1, todo: 1};
  function navKind(from, to) {
    var a = from.split('?')[0].split('/').filter(Boolean), b = to.split('?')[0].split('/').filter(Boolean);
    var ta = TABR[a[0] || ''] && a.length <= 1, tb = TABR[b[0] || ''] && b.length <= 1;
    if (ta && tb) return 'fade';
    if (ta) return 'push'; if (tb) return 'back';
    if (a[0] === b[0]) return b.length > a.length ? 'push' : b.length < a.length ? 'back' : 'fade';
    return b[0] === 'e' ? 'push' : a[0] === 'e' ? 'back' : 'push';
  }
  function withMotion(kind, fn) {
    if (!document.startViewTransition || reducedMotion() || document.hidden || !kind) return fn();
    var de = document.documentElement; de.dataset.nav = kind;
    try {
      var vt = document.startViewTransition(fn);
      vt.ready.catch(function () {}); vt.updateCallbackDone.catch(function () {});
      vt.finished.then(function () { if (de.dataset.nav === kind) delete de.dataset.nav; }, function () { delete de.dataset.nav; });
    } catch (e) { delete de.dataset.nav; fn(); }
  }
  function chooseBox(title, text, a, b) {   // resolves 'a', 'b' or null (cancel)
    return new Promise(function (ok) {
      modal('<h3>' + esc(title) + '</h3><p class="muted">' + esc(text) + '</p><div class="choose"><button class="btn primary big" data-x="a">' + esc(a) + '</button><button class="btn big" data-x="b">' + esc(b) + '</button><button class="btn ghost" data-x="no">Cancel</button></div>', function (sh) {
        sh.querySelector('[data-x=a]').onclick = function () { closeModal(); ok('a'); };
        sh.querySelector('[data-x=b]').onclick = function () { closeModal(); ok('b'); };
        sh.querySelector('[data-x=no]').onclick = function () { closeModal(); ok(null); };
      });
    });
  }
  function confirmBox(title, text, yes, danger) {
    return new Promise(function (ok) {
      modal('<h3>' + esc(title) + '</h3><p class="muted">' + esc(text) + '</p><div class="row end"><button class="btn ghost" data-x="no">Cancel</button><button class="btn ' + (danger ? 'danger' : 'primary') + '" data-x="yes">' + esc(yes) + '</button></div>', function (sh) {
        sh.querySelector('[data-x=no]').onclick = function () { closeModal(); ok(false); };
        sh.querySelector('[data-x=yes]').onclick = function () { closeModal(); ok(true); };
      });
    });
  }

  /* ---------- sign in ---------- */
  /* REDEFINE Login: the same phone + email + PIN on every REDEFINE app. The phone talks to the login service;
     the Calendar server then checks the login token and finds (or links) the member. */
  var RL = {step: 'login', phone: '', email: '', code: '', rltoken: '', old: false};
  var RL_ERR = {
    no_match: 'Phone, email or PIN is not right. 资料不对，请再试一次。', wrong: 'Wrong PIN or code. 密码或验证码不对。',
    code_expired: 'This code has expired. Ask your leader for a new code. 验证码已过期，请向领导要新的。',
    locked: 'Too many tries. Wait 15 minutes. 试太多次了，请等 15 分钟。', pin_format: 'PIN must be 6 digits. PIN 必须是 6 位数。',
    pin_too_simple: 'That PIN is too easy to guess. Choose another. 这个 PIN 太容易猜，请换一个。',
    offline: 'No connection. Check your internet. 没有网络。', login_failed: 'Please sign in again. 请重新登入。',
    wrong_old: 'That old name or old PIN is not right. Ask a leader if you forgot. 旧名字或旧 PIN 不对。',
    name_in_use: 'A member with your name is already in Calendar. Choose “I used Calendar before”. 日历里已有你的名字，请选“我以前用过”。',
    already_linked: 'That old account is already linked to another login. Ask a leader. 这个旧账号已被别人连接，请问领导。',
    removed: 'Your leader removed this account. 此账号已被移除。'
  };
  function rlText(e, left) { var c = e && (e.code || e.error); return (RL_ERR[c] || errText(e)) + (c === 'wrong' && left != null ? ' (' + left + ' tries left 次)' : ''); }
  function rlStored() { try { return localStorage.getItem('rl.token') || ''; } catch (e) { return ''; } }
  function rlStoredName() { try { return localStorage.getItem('rl.agent') || ''; } catch (e) { return ''; } }
  function rlPost(path, data) {
    if (!CFG.loginApi) return Promise.reject({code: 'server_not_set_up'});
    return fetch(CFG.loginApi + path, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(data || {})})
      .then(function (r) { return r.json().catch(function () { return {ok: false, error: 'offline'}; }); }, function () { return {ok: false, error: 'offline'}; });
  }
  function rlScreen() {
    var top = '<div class="signin"><div class="logo"><img class="signin-logo" src="icons/redefine-logo.png" alt="REDEFINE"></div><h1>Calendar</h1>';
    if (RL.old && RL.step === 'login') return signInScreen();
    if (RL.step === 'setpin') return top + '<p class="muted"><b>Choose your own 6-digit PIN.</b><br>The same PIN works on every REDEFINE app. 请设定你自己的 6 位数 PIN，所有 REDEFINE 应用都用这个。</p>' +
      '<form id="rlpin" autocomplete="off"><label>New PIN 新 PIN<input name="p1" required inputmode="numeric" pattern="\\d{6}" maxlength="6" type="password"></label>' +
      '<label>Type it again 再输入一次<input name="p2" required inputmode="numeric" pattern="\\d{6}" maxlength="6" type="password"></label>' +
      '<button class="btn primary big" type="submit">Save PIN 保存</button></form></div>';
    if (RL.step === 'choose') return top + '<p class="muted"><b>First time on Calendar with your REDEFINE login.</b><br>第一次用 REDEFINE 登入打开日历。</p>' +
      '<button class="btn primary big wide" data-act="rl-old">I used Calendar before 我以前用过日历</button>' +
      '<p class="tiny muted">Keeps all your events and numbers. You type your OLD Calendar name and OLD PIN once. 保留你所有的记录。只需输入一次旧名字和旧 PIN。</p>' +
      '<button class="btn big wide" data-act="rl-new">I am new to Calendar 我是新来的</button>' +
      '<p class="tiny muted"><a href="#" data-act="rl-restart">Back 返回</a></p></div>';
    if (RL.step === 'oldacct') return top + '<p class="muted"><b>Your OLD Calendar sign-in</b> (one time only). 输入你以前的日历名字和 PIN（只需一次）。</p>' +
      '<form id="rlold" autocomplete="off"><label>Old Calendar name 旧名字<input name="name" required maxlength="40" placeholder="the name you used to sign in"></label>' +
      '<label>Old Calendar PIN 旧 PIN<input name="pin" required inputmode="numeric" pattern="\\d{4,6}" maxlength="6" type="password"></label>' +
      '<button class="btn primary big" type="submit">Link my account 连接</button></form>' +
      '<p class="tiny muted">Forgot it? Ask a leader to link you (Me → Manage members → 🔗 Link login). 忘记了？请领导帮你连接。</p><p class="tiny muted"><a href="#" data-act="rl-back">Back 返回</a></p></div>';
    var have = rlStored(), nm = rlStoredName();
    return top + '<p class="muted">Sign in with your <b>REDEFINE login</b> — the same on every REDEFINE app. You stay signed in on this phone. 用 REDEFINE 登入，所有应用都一样，登入后一直保持登入。</p>' +
      (have ? '<button class="btn primary big wide" data-act="rl-continue">Continue as ' + esc(nm || 'me') + ' 继续</button><p class="tiny muted">or sign in below 或在下面登入</p>' : '') +
      '<form id="rlsignin" autocomplete="on"><label>Phone number 手机号码<input name="phone" required inputmode="tel" autocomplete="tel" placeholder="e.g. 012-345 6789" value="' + esc(RL.phone) + '"></label>' +
      '<label>Email 电邮<input name="email" required type="email" autocomplete="email" autocapitalize="off" value="' + esc(RL.email) + '"></label>' +
      '<label>PIN, or the 6-digit code from your leader<br><span class="tiny">PIN，或领导给你的 6 位数验证码</span><input name="secret" required inputmode="numeric" pattern="\\d{6}" maxlength="6" type="password" autocomplete="current-password"></label>' +
      '<button class="btn primary big" type="submit">Sign in 登入</button></form>' +
      '<p class="tiny muted"><b>Forgot your PIN?</b> Ask your leader for a new code. 忘记 PIN？请向领导要新的验证码。</p>' +
      '<p class="tiny muted"><a href="#" data-act="rl-oldway">Leader: sign in with team code</a></p></div>';
  }
  function rlFinish(extra) {
    var after = /^#\/new(\?|$)/.test(location.hash) ? location.hash : '#/';
    return api('rlsignin', Object.assign({rltoken: RL.rltoken, device: navigator.userAgent.slice(0, 60)}, extra || {})).then(function (j) {
      S.token = j.token; LS.set('token', j.token); LS.set('since', new Date().toISOString());
      RL = {step: 'login', phone: '', email: '', code: '', rltoken: '', old: false};
      toast(j.created ? 'Welcome to REDEFINE Calendar, ' + j.me.name + '!' : j.linked ? 'Linked! Welcome back, ' + j.me.name : 'Welcome back, ' + j.me.name, 'good');
      return sync(true).then(function () { location.hash = after; render(); });
    }, function (e) {
      if (e.code === 'not_linked_yet') { RL.step = 'choose'; return render(); }
      if (e.code === 'login_failed') { try { localStorage.removeItem('rl.token'); } catch (x) {} RL.step = 'login'; render(); }
      toast(rlText(e), 'bad');
      throw e;
    });
  }
  function rlGot(r) {   // a login token from the login service
    try { localStorage.setItem('rl.token', r.token); localStorage.setItem('rl.agent', (r.agent && r.agent.name) || ''); } catch (e) {}
    RL.rltoken = r.token; RL.code = '';
    return rlFinish().catch(function () {});
  }
  function rlBusy(form, on, label) { var b = form && form.querySelector('button[type=submit]'); if (b) { b.disabled = on; if (label) b.textContent = label; } }
  function doRlSignIn(form) {
    var f = new FormData(form), d = {phone: String(f.get('phone') || '').trim(), email: String(f.get('email') || '').trim(), secret: String(f.get('secret') || '').trim()};
    RL.phone = d.phone; RL.email = d.email;
    rlBusy(form, true, 'Signing in… 登入中');
    rlPost('/api/login', d).then(function (r) {
      rlBusy(form, false, 'Sign in 登入');
      if (r.ok && r.next === 'set_pin') { RL.code = d.secret; RL.step = 'setpin'; return render(); }
      if (r.ok && r.token) return rlGot(r);
      toast(rlText({code: r.error}, r.left), 'bad');
    });
  }
  function doRlPin(form) {
    var f = new FormData(form), a = String(f.get('p1') || ''), b = String(f.get('p2') || '');
    if (a !== b) return toast('The two PINs are not the same. 两次 PIN 不一样。', 'bad');
    rlBusy(form, true);
    rlPost('/api/set-pin', {phone: RL.phone, email: RL.email, code: RL.code, pin: a}).then(function (r) {
      rlBusy(form, false);
      if (r.ok && r.token) return rlGot(r);
      if (r.error === 'code_expired' || r.error === 'no_match' || r.error === 'wrong') { RL.step = 'login'; render(); }
      toast(rlText({code: r.error}), 'bad');
    });
  }
  function doRlOld(form) {
    var f = new FormData(form);
    rlBusy(form, true);
    rlFinish({oldName: f.get('name'), oldPin: f.get('pin')}).catch(function () { rlBusy(form, false); });
  }
  function signInScreen() {
    return '<div class="signin">' +
      '<div class="logo"><img class="signin-logo" src="icons/redefine-logo.png" alt="REDEFINE"></div><h1>Calendar</h1>' +
      '<p class="muted">One calendar for the whole team. See who is busy, keep private things private, and let the app count your activities.</p>' +
      (CFG.sample ? '<p class="sample-note">Test copy: team code <b>test-team</b> (leader: <b>test-leader-code</b>), any sample name e.g. <b>Kah Jian</b>, PIN <b>1234</b>.</p>' : '') +
      '<form id="signin" autocomplete="off"><label>Team code<input name="code" required autocapitalize="off" placeholder="from your leader"></label>' +
      '<label>Your name<input name="name" required maxlength="40" placeholder="e.g. Alicia Tan"></label>' +
      '<label>PIN (4–6 digits)<input name="pin" required inputmode="numeric" pattern="\\d{4,6}" maxlength="6" type="password"></label>' +
      '<button class="btn primary big" type="submit">Sign in</button></form>' +
      (CFG.loginApi ? '<p class="tiny muted">Agents: sign in with your REDEFINE login instead. <a href="#" data-act="rl-newway">Back to REDEFINE login</a></p></div>' :
      '<p class="tiny muted">First time? Type your name and choose a PIN. You stay signed in on this phone, like WhatsApp.</p><p class="tiny muted"><b>Forgot your PIN or the exact name you used?</b> Ask a leader: they can see your name and give you a temporary PIN in Me → Manage members. Your calendar and data stay safe.</p></div>');
  }
  function doSignIn(form, create) {
    var f = new FormData(form), body = {code: f.get('code'), name: f.get('name'), pin: f.get('pin'), device: navigator.userAgent.slice(0, 60), create: !!create};
    var btn = form.querySelector('button'); btn.disabled = true; btn.textContent = 'Signing in…';
    // keep a pre-filled New event link from another REDEFINE app (e.g. 90Days Kick Start) through sign-in
    var after = /^#\/new(\?|$)/.test(location.hash) ? location.hash : '#/';
    api('signin', body).then(function (j) {
      S.token = j.token; LS.set('token', j.token); LS.set('since', new Date().toISOString());
      toast(j.created ? 'Welcome to REDEFINE Calendar, ' + j.me.name + '!' : 'Welcome back, ' + j.me.name, 'good');
      return sync(true);
    }).then(function () { location.hash = after; render(); askNewPin(); }, function (e) {
      btn.disabled = false; btn.textContent = 'Sign in';
      if (e.code === 'new_name' && CFG.loginApi) return toast('New agents sign in with their REDEFINE login. 新同事请用 REDEFINE 登入。', 'bad');
      if (e.code === 'new_name') return confirmBox('New member?', 'No one called "' + body.name + '" yet. Create a new member with this name and PIN?', 'Create').then(function (y) { if (y) doSignIn(form, true); });
      toast(errText(e), 'bad');
    });
  }
  document.addEventListener('change', function (ev) {
    var el = ev.target, w = el && el.dataset && el.dataset.act; if (!w) return;
    if (w === 'music') { LS.set('music', el.checked); if (el.checked) musicStart(); else musicStop(); }
    if (w === 'btdate' && S.btOpt) { if (!el.value) return; S.btOpt[el.dataset.k] = el.value; if (S.btOpt.to < S.btOpt.from) S.btOpt.to = S.btOpt.from; return render(); }
    if (w === 'fx') { LS.set('fx', el.checked); themeKey = ''; celebrate(); }
  });
  document.addEventListener('input', function (ev) {
    var el = ev.target; if (!el || !el.dataset || el.dataset.act !== 'musicvol') return;
    var v = +el.value; LS.set('musicVol', v); if (MUS.audio) MUS.audio.volume = v; if (MUS.master && MUS.ctx) MUS.master.gain.setTargetAtTime(v, MUS.ctx.currentTime, 0.2);
  });
  /* Same short name as someone else (e.g. two "WX"): the team could not tell them apart, so this one must pick a new one. Cannot be skipped. */
  function askNewShort() {
    var c = S.data && S.data.me && S.data.me.shortClash; if (!c || !c.length) return;
    if (document.getElementById('modal-root').className) return setTimeout(askNewShort, 1500);   // another window is open: ask right after
    modal('<h3>✏️ Choose a new short name</h3><p><b>' + esc(me().short) + '</b> is already used by <b>' + esc(c.join(', ')) + '</b>, so the team cannot tell you apart on chips, Team day, attendance and the close case list.</p>' +
      '<p class="tiny muted">Pick one only you have, e.g. ' + esc(shortIdeas().join(', ')) + '.</p>' +
      '<form id="nsform"><input id="nsin" maxlength="40" autocomplete="off" placeholder="New short name"><div class="row end" style="margin-top:12px"><button class="btn primary">Save</button></div></form>', function (sh) {
      var scrim = document.querySelector('#modal-root .scrim'); if (scrim) scrim.removeAttribute('data-act');   // must answer: no tap-outside to close
      sh.querySelector('#nsform').onsubmit = function (ev) {
        ev.preventDefault(); var v = sh.querySelector('#nsin').value.trim().replace(/\s+/g, ' ');
        if (!v) return toast('Type a short name first.', 'bad');
        api('profile', {short: v}).then(function (j) {
          closeModal(); if (S.data) { S.data.me.short = j.short || v; S.data.me.shortSet = true; S.data.me.shortClash = []; (S.data.members || []).forEach(function (m) { if (m.id === S.data.me.id) m.short = j.short || v; }); }
          toast('Saved: the team now sees you as ' + (j.short || v), 'good'); render(); quietSync(true);
        }, function (e) { toast(errText(e), 'bad'); });
      };
    });
  }
  function shortIdeas() {   // a few free suggestions from my own name, e.g. Tan Wen Xuan -> WXuan, Xuan, Wen Xuan
    var w = String(me().name || '').split(/\s+/).filter(Boolean), g = w.length >= 3 ? w.slice(1) : w, out = [];
    var taken = (S.data.members || []).filter(function (m) { return m.id !== S.data.me.id && m.active !== false; }).map(function (m) { return String(m.short || '').toLowerCase(); });
    [g.length > 1 ? g[0][0] + g[g.length - 1] : '', g[g.length - 1], g.join(' '), g.map(function (x) { return x[0]; }).join('') + (w[0] ? w[0][0] : '')].forEach(function (s) {
      s = String(s || '').slice(0, 12); if (s && taken.indexOf(s.toLowerCase()) < 0 && out.indexOf(s) < 0 && s.toLowerCase() !== String(me().short).toLowerCase()) out.push(s.length <= 3 ? s.toUpperCase() : s);
    });
    return out.slice(0, 3).length ? out.slice(0, 3) : ['Rex', 'MJ'];
  }
  /* ---------- Morning reminder: from 6am, the first time the app opens that day, today's events pop up.
     After 2pm the pop-up and the "Today" bar are gone. ---------- */
  function morningOn() { var h = P(Date.now()).h; return h >= 6 && h < 14; }
  function todayMine() {
    var k = dayKey(Date.now()), my = me().id;
    return onDay(events(), k).filter(function (e) { return (involves(e, my) || e.bday) && e.out !== 'cancel' && !(e.all && ansOf(e)[my] === 'no') && !(pendingFor(e, my) && ansOf(e)[my] === 'no'); })
      .sort(function (x, y) { return (y.allDay ? 1 : 0) - (x.allDay ? 1 : 0) || sMs(x) - sMs(y); });
  }
  function firstNext(list) { var now = Date.now(); return list.filter(function (e) { return !e.allDay && eMs(e) > now; })[0] || null; }
  function morningBar() {
    if (!morningOn() || !S.data || morningDone()) return '';
    var list = todayMine(), f = firstNext(list); if (!list.length) return '';
    return '<button class="confirm-bar today-bar" data-act="morning"><span class="tb-t">📋 Today: <b>' + list.length + '</b> event' + (list.length > 1 ? 's' : '') + (f ? ' · next <b>' + hm(sMs(f)) + '</b> ' + esc(String(f.title || 'Busy').slice(0, 28)) : '') + '</span><span>›</span></button>';
  }
  /* Shows every time the app is opened (6am-2pm) until the agent taps "Got it"; then it is gone for the day. */
  function morningDone() { return LS.get('morning', '') === dayKey(Date.now()); }
  function morningCheck() {
    if (!S.data || !S.token || !morningOn() || route().replace(/^[/]+/, '')) return;
    if (morningDone() || S.mornShown) return;   // confirmed today, or already shown since the app was opened
    if (S.data.me.mustChange || (S.data.me.shortClash || []).length) return;   // those must be answered first
    if (document.getElementById('modal-root').className) return setTimeout(morningCheck, 2500);
    if (!wxFresh() && wxBusy && !S.mornWait) { S.mornWait = 1; return setTimeout(morningCheck, 3000); }   // give the weather a moment so it shows too
    S.mornShown = true; openMorning();
  }
  function openMorning() {
    var list = todayMine(), f = firstNext(list), k = dayKey(Date.now()), w = WX && WX.daily && WX.daily[k], now = Date.now(), my = me().id;
    var row = function (e) {
      var o = mem(e.ownerId), past = !e.allDay && eMs(e) <= now, isF = f && e.id === f.id;
      return '<a class="mrow' + (isF ? ' first' : '') + (past ? ' past' : '') + '" href="#/e/' + e.id + '" style="' + evStyle(e) + '"><span class="mt">' + (e.allDay ? 'All day' : hm(sMs(e))) + '</span><span class="mb"><b>' + (isF ? '⭐ ' : '') + esc(e.busy ? 'Busy' : e.title) + '</b>' +
        ((e.place && !e.busy) || e.ownerId !== my ? '<small>' + (e.place && !e.busy ? '📍 ' + esc(e.place) : '') + (e.ownerId !== my ? (e.place ? ' · ' : '') + esc(shortName(o)) + '’s' : '') + '</small>' : '') + '</span></a>';
    };
    modal('<div class="morning"><div class="row between"><h3>' + (P(now).h < 12 ? '☀️ Good morning' : '👋 Hi') + ', ' + esc(shortName(me())) + '</h3><button type="button" class="icon-btn" data-act="close-modal" aria-label="Close">✕</button></div>' +
      '<p class="muted">' + esc(dayLabel(k, true)) + (w ? ' · ' + wxIcon(w.c, 1) + ' ' + Math.round(w.min) + '–' + Math.round(w.max) + '°C' + (w.rain != null ? ' · 💧' + w.rain + '%' : '') : '') + '</p>' +
      (list.length ? (f ? '<p class="lbl">First up</p>' + row(f) : '') + (list.filter(function (e) { return !f || e.id !== f.id; }).length ? '<p class="lbl">' + (f ? 'Also today' : 'Today') + '</p>' + list.filter(function (e) { return !f || e.id !== f.id; }).map(row).join('') : '')
        : '<p class="empty">Nothing booked today.</p>') +
      '<p class="tiny muted">' + (morningDone() ? 'Confirmed for today.' : 'This pops up each time you open the app until you tap Got it (or until 2pm).') + '</p><div class="row end sheet-btns"><button class="btn primary big" data-act="morning-ok">✓ Got it</button></div></div>');
    var sh = document.querySelector('#modal-root .sheet'); if (sh) sh.querySelectorAll('a.mrow').forEach(function (a) { a.addEventListener('click', function () { setTimeout(closeModal, 0); }); });
  }
  /* ---------- Live weather (Open-Meteo, free, no key). Location from the phone (rounded to about 1 km), else Penang.
     Refreshed every 15 minutes while the app is open. ---------- */
  var WX = LS.get('wx', null), WXL = LS.get('wxLoc', null), wxBusy = false;
  var PENANG = {lat: 5.41, lon: 100.33, place: 'Penang', auto: false};
  function wxIcon(c, day) {
    c = +c;
    if (c === 0) return day === 0 ? '🌙' : '☀️'; if (c === 1) return day === 0 ? '🌙' : '🌤️'; if (c === 2) return '⛅'; if (c === 3) return '☁️';
    if (c === 45 || c === 48) return '🌫️'; if (c >= 51 && c <= 57) return '🌦️'; if (c >= 61 && c <= 67) return '🌧️'; if (c >= 71 && c <= 77) return '❄️';
    if (c >= 80 && c <= 82) return '🌦️'; if (c >= 95) return '⛈️'; return '🌡️';
  }
  function wxText(c) {
    c = +c;
    return c === 0 ? 'Clear' : c === 1 ? 'Mostly clear' : c === 2 ? 'Partly cloudy' : c === 3 ? 'Cloudy' : c === 45 || c === 48 ? 'Haze / fog' : c >= 51 && c <= 57 ? 'Drizzle' :
      c >= 61 && c <= 65 ? (c === 65 ? 'Heavy rain' : 'Rain') : c >= 66 && c <= 67 ? 'Rain' : c >= 80 && c <= 82 ? (c === 82 ? 'Heavy showers' : 'Showers') : c >= 95 ? 'Thunderstorm' : '';
  }
  /* Where to show the weather for. The phone is asked for its location ONLY when the person taps "Use my location".
     iPhone web apps forget "Allow" and would ask again and again, so after that one answer the saved place is reused.
     It refreshes by itself only while the phone says location is already allowed (no question pops up then); never by itself
     on iPhone, which may still ask even when it reports allowed. */
  function geoState() { try { return navigator.permissions && navigator.permissions.query ? navigator.permissions.query({name: 'geolocation'}).then(function (p) { return p.state; }, function () { return 'unknown'; }) : Promise.resolve('unknown'); } catch (x) { return Promise.resolve('unknown'); } }
  function wxWhere(ask) {
    return new Promise(function (ok) {
      if (!navigator.geolocation || (!ask && LS.get('wxDenied', false))) return ok(WXL || PENANG);
      if (!ask && WXL && Date.now() - WXL.at < 3 * 3600e3) return ok(WXL);
      (ask ? Promise.resolve('ask') : isIOS() ? Promise.resolve('keep') : geoState()).then(function (st) {
        if (st !== 'ask' && st !== 'granted') return ok(WXL || PENANG);   // would pop the question: keep the saved place
        navigator.geolocation.getCurrentPosition(function (p) {
        ok({lat: Math.round(p.coords.latitude * 100) / 100, lon: Math.round(p.coords.longitude * 100) / 100, auto: true, at: Date.now(), place: WXL && WXL.auto ? WXL.place : ''});
      }, function (err) { if (err && err.code === 1) LS.set('wxDenied', true); ok(WXL || PENANG); }, {timeout: 9000, maximumAge: 30 * 60e3, enableHighAccuracy: false});
      });
    });
  }
  function loadWeather(force, loud, ask) {
    if (wxBusy || (!force && WX && Date.now() - WX.at < 15 * 60e3) || !S.token) return;
    wxBusy = true;
    wxWhere(ask).then(function (L) {
      var moved = !WXL || WXL.lat !== L.lat || WXL.lon !== L.lon;
      var u = 'https://api.open-meteo.com/v1/forecast?latitude=' + L.lat + '&longitude=' + L.lon + '&timezone=Asia%2FKuala_Lumpur&forecast_days=16' +
        '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day' +
        '&hourly=temperature_2m,precipitation_probability,weather_code,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max,sunrise,sunset';
      var place = L.place ? Promise.resolve(L.place) : fetch('https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=' + L.lat + '&longitude=' + L.lon + '&localityLanguage=en')
        .then(function (r) { return r.json(); }).then(function (g) { return g.locality || g.city || g.principalSubdivision || ''; }).catch(function () { return ''; });
      return Promise.all([fetch(u).then(function (r) { if (!r.ok) throw new Error('wx'); return r.json(); }), place]).then(function (res) {
        var j = res[0], d = j.daily || {}, h = j.hourly || {}, cur = j.current || {}, daily = {}, hours = [], now = Date.now();
        (d.time || []).forEach(function (t, i) { daily[t] = {c: d.weather_code[i], max: d.temperature_2m_max[i], min: d.temperature_2m_min[i], rain: d.precipitation_probability_max ? d.precipitation_probability_max[i] : null, uv: d.uv_index_max ? d.uv_index_max[i] : null, rise: d.sunrise ? String(d.sunrise[i]).slice(11) : '', set: d.sunset ? String(d.sunset[i]).slice(11) : ''}; });
        (h.time || []).forEach(function (t, i) { var ms = Date.parse(t + ':00+08:00'); if (ms > now - 3600e3 && hours.length < 25) hours.push({ms: ms, t: h.temperature_2m[i], c: h.weather_code[i], rain: h.precipitation_probability ? h.precipitation_probability[i] : null, day: h.is_day ? h.is_day[i] : 1}); });
        L = Object.assign({}, L, {place: res[1] || L.place || (L.auto ? 'Your area' : 'Penang'), at: L.at || Date.now()});
        WXL = L; LS.set('wxLoc', L);
        WX = {at: Date.now(), place: L.place, auto: !!L.auto, cur: {t: cur.temperature_2m, feel: cur.apparent_temperature, hum: cur.relative_humidity_2m, c: cur.weather_code, day: cur.is_day}, daily: daily, hours: hours};
        LS.set('wx', WX); wxBusy = false;
        if (loud) toast('📍 Weather for ' + L.place, 'good');
        if (!route().replace(/^[/]+/, '')) render();
        if (document.querySelector('#modal-root .wxm')) openWeather();
        void moved;
      });
    }).catch(function () { wxBusy = false; if (loud) toast('Could not get the weather now. Try again later.', 'bad'); });
  }
  function wxFresh() { return WX && Date.now() - WX.at < 6 * 3600e3; }
  function wxDay(k, big) {   // icon on a Month cell / Agenda day. Today uses the weather right now.
    if (!wxFresh()) return '';
    var w = WX.daily[k], today = k === dayKey(Date.now()); if (!w) return '';
    var ic = today && WX.cur && WX.cur.c != null ? wxIcon(WX.cur.c, WX.cur.day) : wxIcon(w.c, 1);
    if (!big) return '<span class="gwx" title="' + esc(wxText(w.c)) + '">' + ic + '</span>';
    return '<span class="agwx" title="' + esc(wxText(w.c)) + '">' + ic + ' ' + (today && WX.cur.t != null ? Math.round(WX.cur.t) + '°' : Math.round(w.max) + '°') + (w.rain != null && w.rain >= 30 ? '<i>💧' + w.rain + '%</i>' : '') + '</span>';
  }
  function wxChip() {
    if (!wxFresh() || !WX.cur || WX.cur.t == null) return '<button class="wxchip" data-act="wx" aria-label="Weather">🌡️ Weather</button>';
    return '<button class="wxchip" data-act="wx" aria-label="Weather forecast">' + wxIcon(WX.cur.c, WX.cur.day) + ' <b>' + Math.round(WX.cur.t) + '°</b></button>';
  }
  function openWeather() {
    if (!wxFresh()) { loadWeather(true, true); if (!WX) return toast('🌡️ Getting the weather…'); }
    var c = WX.cur || {}, k0 = dayKey(Date.now()), t = WX.daily[k0] || {};
    var hrs = (WX.hours || []).map(function (h) { return '<div class="wh"><small>' + (h.ms <= Date.now() ? 'Now' : hm(h.ms)) + '</small><span>' + wxIcon(h.c, h.day) + '</span><b>' + Math.round(h.t) + '°</b>' + (h.rain != null ? '<i class="' + (h.rain >= 50 ? 'wet' : '') + '">💧' + h.rain + '%</i>' : '') + '</div>'; }).join('');
    var days = Object.keys(WX.daily).sort().filter(function (k) { return k >= k0; }).slice(0, 14).map(function (k) {
      var w = WX.daily[k]; return '<div class="wd"><span class="wdn">' + esc(k === k0 ? 'Today' : dayLabel(k).replace(/^.*?· /, '')) + '</span><span class="wdi">' + wxIcon(w.c, 1) + '</span><span class="wdt">' + esc(wxText(w.c)) + '</span><span class="wdr' + (w.rain >= 50 ? ' wet' : '') + '">' + (w.rain != null ? '💧' + w.rain + '%' : '') + '</span><span class="wdm">' + Math.round(w.min) + '° / <b>' + Math.round(w.max) + '°</b></span></div>';
    }).join('');
    modal('<div class="wxm"><div class="row between"><h3>' + (WX.auto ? '📍 ' : '') + esc(WX.place || 'Weather') + '</h3><button type="button" class="icon-btn" data-act="close-modal" aria-label="Close">✕</button></div>' +
      '<div class="wnow"><span class="wbig">' + wxIcon(c.c, c.day) + '</span><div><b class="wt">' + Math.round(c.t) + '°C</b><p>' + esc(wxText(c.c)) + ' · feels ' + Math.round(c.feel) + '°</p><p class="tiny muted">💧 Humidity ' + c.hum + '%' + (t.uv != null ? ' · ☀️ UV ' + Math.round(t.uv) : '') + (t.rise ? ' · 🌅 ' + t.rise + ' · 🌇 ' + t.set : '') + '</p></div></div>' +
      '<p class="lbl">Next 24 hours</p><div class="whours">' + hrs + '</div><p class="lbl">Next 14 days</p><div class="wdays">' + days + '</div>' +
      '<p class="tiny muted">Updated ' + hm(WX.at) + ' · refreshes every 15 min · Open-Meteo forecast.' + (WX.auto ? '' : ' Showing Penang: allow location to see your own area.') + '</p>' +
      '<div class="row end"><button class="btn ghost" data-act="wxloc">📍 ' + (WX.auto ? 'Update my location' : 'Use my location') + '</button></div></div>');
  }
  function askNewPin(force) {
    if (!force && !(S.data && S.data.me && S.data.me.mustChange)) return;
    if (S.pinAsked && !force) return; S.pinAsked = !force;
    modal('<h3>🔑 Choose your ' + (force ? 'new ' : 'own ') + 'PIN</h3>' + (force ? '' : '<p class="muted">You signed in with a temporary PIN. Pick your own now (4–6 digits).</p>') + '<label>New PIN<input id="np1" type="password" inputmode="numeric" maxlength="6"></label><label>Type it again<input id="np2" type="password" inputmode="numeric" maxlength="6"></label><div class="row end">' + (force ? '<button class="btn ghost" data-act="close-modal">Cancel</button>' : '') + '<button class="btn primary" id="npok">Save PIN</button></div>', function (sh) {
      sh.querySelector('#npok').onclick = function () {
        var p1 = sh.querySelector('#np1').value, p2 = sh.querySelector('#np2').value;
        if (!/^\d{4,6}$/.test(p1)) return toast('PIN must be 4–6 digits.', 'bad'); if (p1 !== p2) return toast('The two PINs are different.', 'bad');
        api('changepin', {pin: p1}).then(function () { closeModal(); if (S.data) S.data.me.mustChange = false; toast('PIN saved 🔑', 'good'); }, function (e) { toast(errText(e), 'bad'); });
      };
    });
  }
  /* Guided tour: highlights each part with a short note. Skip any time. */
  var TOUR = [
    ['#/', '.seg', '📅 Views', 'Month, Agenda (one week, Monday to Sunday), Team day (who is free) and List. They stay at the top while you scroll.'],
    ['#/', '.chips', '👥 Whose calendar', 'Everyone, only Me, or Me + someone (e.g. your partner). 📌 keeps a Me + chip, × closes it.'],
    ['#/', '.grid, .ag', '👆 Days', 'Tap a day to choose it (scroll inside to see all). Tap it again to open that day. Swipe sideways to change month.'],
    ['#/', '.fab', '➕ Add', 'Add an appointment. Type the title: the app picks the type and colour. You can repeat it weekly / monthly / yearly. Or hold 🎤, speak, let go: it’s saved for you.'],
    ['#/', '.team-bar', '📣 Team events', 'Black with the REDEFINE logo. Answer Going / Can’t go here; everyone gets a reminder 1 hour before.'],
    ['#/', '.legend', '🎨 Colours', 'Green sales, yellow client & admin, orange recruit, blue meeting, red personal. Holidays and birthdays are marked too.'],
    ['#/', '.tabs a[href="#/todo"]', '✅ To-do', 'Your to-do list in 4 boxes: urgent & important first.'],
    ['#/', '.tabs a[href="#/stats"]', '📈 Activity', 'Your numbers, your goals (what you need each week), the monthly report and the team board.'],
    ['#/', '.tabs a[href="#/me"]', '👤 Me', 'Your photo, short name, birthday, important people, notifications, partner calendar and this tour.']
  ];
  function tour(i) {
    i = i || 0; var root = document.getElementById('tour');
    if (!root) { root = document.createElement('div'); root.id = 'tour'; document.body.appendChild(root); }
    if (i >= TOUR.length) { root.remove(); toast('That’s it! Tap 📖 in Me any time to see it again.', 'good'); return; }
    var st = TOUR[i];
    if (location.hash !== st[0] && !(st[0] === '#/' && (location.hash === '' || location.hash === '#/'))) location.hash = st[0];
    setTimeout(function () {
      var el = null; st[1].split(', ').some(function (sel) { el = document.querySelector(sel); return el; });
      if (!el) return tour(i + 1);
      el.scrollIntoView({block: 'center'});
      setTimeout(function () {
        var r = el.getBoundingClientRect(), below = r.top < window.innerHeight / 2;
        root.innerHTML = '<div class="tour-hole" style="left:' + (r.left - 6) + 'px;top:' + (r.top - 6) + 'px;width:' + (r.width + 12) + 'px;height:' + (r.height + 12) + 'px"></div>' +
          '<div class="tour-tip" style="' + (below ? 'top:' + Math.min(window.innerHeight - 220, r.bottom + 14) : 'bottom:' + Math.min(window.innerHeight - 220, window.innerHeight - r.top + 14)) + 'px"><small>' + (i + 1) + ' / ' + TOUR.length + '</small><b>' + st[2] + '</b><p>' + st[3] + '</p><div class="row between"><button class="link" data-tour="skip">Skip tour</button><div>' + (i ? '<button class="btn ghost tiny" data-tour="back">Back</button> ' : '') + '<button class="btn primary tiny" data-tour="next">' + (i === TOUR.length - 1 ? 'Finish' : 'Next') + '</button></div></div></div>';
        root.onclick = function (ev) { var b = ev.target.closest('[data-tour]'); if (!b) return; var w = b.dataset.tour; if (w === 'skip') return root.remove(); tour(w === 'back' ? i - 1 : i + 1); };
      }, 250);
    }, 250);
  }
  /* ================= Calendar subscription (Apple / Google Calendar widget) ================= */
  function feedUrl(tok) { return CFG.api + (CFG.api.indexOf('?') >= 0 ? '&' : '?') + 'feed=' + tok; }
  function subCard() {
    var tok = S.feedTok, h = '<div class="card sub"><h4>📅 Calendar subscription</h4><p class="tiny muted">See your appointments in Apple Calendar or Google Calendar (and their Home Screen widgets). Keep adding and changing them here; the other calendar copies them when it refreshes.</p>';
    if (!tok) return h + '<button class="btn primary" data-act="feedget">' + (tok === '' ? 'Turn on' : 'Show my calendar link') + '</button></div>';
    var url = feedUrl(tok), web = url.replace(/^https?:/, 'webcal:');
    return h + '<p class="warn-t tiny">🔒 This link shows ALL your appointments, private ones too. Don’t share it.</p>' +
      '<div class="row wrap"><a class="btn primary" href="' + esc(web) + '">🍎 Add to iPhone / iPad / Mac Calendar</a><button class="btn" data-act="feedcopy">📋 Copy link (Google Calendar)</button></div>' +
      '<input class="feed-in" readonly value="' + esc(url) + '" onclick="this.select()">' +
      '<details class="howto"><summary>How to set it up</summary>' +
      '<p><b>iPhone / iPad:</b> tap <b>🍎 Add to … Calendar</b> → <b>Subscribe</b> → Add. (Or Settings → Calendar → Accounts → Add Account → Other → Add Subscribed Calendar → paste the link.) To refresh more often: Settings → Calendar → Accounts → Fetch New Data.</p>' +
      '<p><b>Android / Google Calendar:</b> on a computer open calendar.google.com → <b>Other calendars +</b> → <b>From URL</b> → paste the link → Add calendar. Then in the Google Calendar app → Settings → tap the new calendar → turn on <b>Sync</b>. Google refreshes on its own schedule, usually every few hours, sometimes up to a day.</p>' +
      '<p><b>TimeTree:</b> as far as we know TimeTree can’t subscribe to a calendar link, so use Apple or Google Calendar for the widget.</p>' +
      '<p><b>Widget + app icon:</b> long-press your Home Screen → <b>+</b> (iPhone) or <b>Widgets</b> (Android) → choose the Calendar / Google Calendar widget. Then add this app to your Home Screen (Safari: Share → Add to Home Screen; Chrome: ⋮ → Add to Home screen) and drag its icon next to the widget. A website can’t place icons or widgets for you.</p>' +
      '<p><b>Changes:</b> make them here. Changing an appointment inside Apple / Google Calendar does not change this app. Each appointment’s notes has an <b>Open in our Calendar</b> link back to it (you may be asked to sign in; it may open in the browser instead of the app).</p></details>' +
      '<div class="row"><button class="link" data-act="feedreset">🔄 New link (old one stops working)</button><button class="link danger" data-act="feedoff">Turn off</button></div></div>';
  }

  /* ================= Music (off by default) and celebration animations — per device ================= */
  function soundCard() {
    var on = LS.get('music', false), vol = LS.get('musicVol', 0.4), fx = LS.get('fx', true), t = activeTheme();
    return '<div class="card"><h4>🎵 Music & animations <small class="muted">(this device)</small></h4>' +
      '<label class="switch"><input type="checkbox" data-act="music"' + (on ? ' checked' : '') + '> Background music (light & cheerful 轻快)' + (t && t.music ? ' (now: ' + esc(t.musicName || 'celebration song') + ')' : '') + '</label>' +
      '<label>Volume<input type="range" min="0" max="1" step="0.05" value="' + vol + '" data-act="musicvol"></label>' +
      '<label class="switch"><input type="checkbox" data-act="fx"' + (fx ? ' checked' : '') + '> Celebration animations</label></div>';
  }
  var MUS = {on: false, ctx: null, master: null, timers: [], audio: null, src: ''};
  function musicVol() { return Math.max(0, Math.min(1, +LS.get('musicVol', 0.4))); }
  function musicStart() {
    if (MUS.on || !LS.get('music', false) || document.hidden) return;
    MUS.on = true;
    var t = activeTheme();
    if (t && t.music) { MUS.src = t.music; mediaUrl(t.music).then(function (u) { if (!MUS.on || MUS.src !== t.music || !u) return u ? 0 : genStart(); MUS.audio = new Audio(u); MUS.audio.loop = true; MUS.audio.volume = musicVol(); MUS.audio.play().catch(function () { MUS.on = false; }); }); return; }
    MUS.src = 'gen'; genStart();
  }
  function musicStop() {
    MUS.on = false; MUS.src = '';
    MUS.timers.forEach(clearTimeout); MUS.timers = [];
    if (MUS.audio) { MUS.audio.pause(); MUS.audio = null; }
    if (MUS.ctx) { var c = MUS.ctx; try { MUS.master.gain.setTargetAtTime(0, c.currentTime, 0.3); } catch (e) {} setTimeout(function () { c.close().catch(function () {}); }, 1500); MUS.ctx = null; }
  }
  /* Generated light, cheerful music (轻快): 112 BPM, C – G – Am – F, bouncy bass, offbeat chord stabs, soft drums
     and a plucked melody that changes every 8 bars. Made on the device; nothing is downloaded. */
  function genStart() {
    var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    var c = new AC(), master = c.createGain(), comp = c.createDynamicsCompressor(), dl = c.createDelay(), fb = c.createGain(), wet = c.createGain(), mel = c.createGain();
    master.gain.value = 0; master.gain.setTargetAtTime(musicVol(), c.currentTime, 0.8);
    dl.delayTime.value = 60 / 112 * 0.75; fb.gain.value = 0.25; wet.gain.value = 0.22;
    mel.connect(master); mel.connect(dl); dl.connect(fb); fb.connect(dl); dl.connect(wet); wet.connect(master);
    master.connect(comp); comp.connect(c.destination);
    MUS.ctx = c; MUS.master = master;
    var STEP = 60 / 112 / 4, CH = [[60, 64, 67], [55, 59, 62], [57, 60, 64], [53, 57, 60]], SCALE = [0, 2, 4, 7, 9, 12, 14, 16];
    var hz = function (n) { return 440 * Math.pow(2, (n - 69) / 12); };
    var noise = c.createBuffer(1, c.sampleRate * 0.3, c.sampleRate), nd = noise.getChannelData(0); for (var i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    var osc = function (n, at, len, peak, type, dest, attack) {
      var o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = hz(n);
      g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(peak, at + (attack || 0.006)); g.gain.exponentialRampToValueAtTime(0.0001, at + len);
      o.connect(g); g.connect(dest || master); o.start(at); o.stop(at + len + 0.05);
    };
    var hit = function (at, len, peak, type, freq) {
      var s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = noise; f.type = type; f.frequency.value = freq;
      g.gain.setValueAtTime(peak, at); g.gain.exponentialRampToValueAtTime(0.0001, at + len); s.connect(f); f.connect(g); g.connect(master); s.start(at); s.stop(at + len + 0.02);
    };
    var kick = function (at) { var o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(120, at); o.frequency.exponentialRampToValueAtTime(45, at + 0.15); g.gain.setValueAtTime(0.35, at); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.22); o.connect(g); g.connect(master); o.start(at); o.stop(at + 0.25); };
    var RHY = [[1,0,1,0, 0,0,1,0, 1,0,0,1, 0,0,1,0], [1,0,0,1, 0,0,1,0, 0,0,1,0, 1,0,0,0], [1,0,1,1, 0,0,1,0, 1,0,1,0, 0,0,0,0], [0,0,1,0, 1,0,1,0, 0,1,0,1, 0,0,1,0]];
    var melody = [];
    var newMelody = function () {   // 8 bars: A A' B A'' built from two short rhythms and a stepwise walk on the pentatonic scale
      var ra = RHY[Math.floor(Math.random() * 4)], rb = RHY[Math.floor(Math.random() * 4)], pos = 2 + Math.floor(Math.random() * 3), bars = [];
      var bar = function (rh, ch) { return rh.map(function (on, s) { if (!on) return null; pos = Math.max(0, Math.min(SCALE.length - 1, pos + [-1, -1, 0, 1, 1, 2, -2][Math.floor(Math.random() * 7)])); var n = 72 + SCALE[pos]; if (s % 8 === 0) { var best = ch.map(function (x) { return x + 12; }).concat(ch.map(function (x) { return x + 24; })).sort(function (x, y) { return Math.abs(x - n) - Math.abs(y - n); })[0]; n = best; } return n; }); };
      for (var b = 0; b < 8; b++) bars.push(bar(b === 4 || b === 5 ? rb : ra, CH[b % 4]));
      melody = bars;
    };
    newMelody();
    var step = 0, next = c.currentTime + 0.1;
    var tick = function () {
      if (!MUS.on || MUS.ctx !== c) return;
      while (next < c.currentTime + 0.25) {
        var s = step % 16, barN = Math.floor(step / 16) % 8, ch = CH[barN % 4], at = next;
        if (step % 128 === 0 && step) newMelody();
        if (s === 0 || s === 8) kick(at);
        if (s === 4 || s === 12) hit(at, 0.12, 0.09, 'bandpass', 1800);
        if (s % 2 === 0) hit(at, 0.04, s % 4 === 2 ? 0.05 : 0.025, 'highpass', 8000);
        if (s === 0 || s === 6 || s === 8 || s === 14) osc((s === 6 || s === 14 ? ch[2] : ch[0]) - 24, at, 0.28, 0.22, 'triangle');
        if (s === 2 || s === 6 || s === 10 || s === 14) ch.forEach(function (n) { osc(n, at, 0.16, 0.035, 'triangle'); });
        var m = melody[barN][s]; if (m) { osc(m, at, 0.32, 0.09, 'triangle', mel); osc(m + 12, at, 0.18, 0.02, 'sine', mel); }
        step++; next += STEP;
      }
      MUS.timers[0] = setTimeout(tick, 60);
    };
    tick();
  }
  // browsers only allow sound after a tap: start on the first tap when music is switched on
  document.addEventListener('pointerdown', function (ev) { if (ev.target.closest && ev.target.closest('.fab.mic, .mic-hold')) return; if (LS.get('music', false) && !MUS.on && !HOLD) musicStart(); }, {passive: true});
  document.addEventListener('visibilitychange', function () { if (document.hidden) musicStop(); });

  /* files (posters, music) are fetched once and kept on the device */
  var mediaMem = {};
  function mediaUrl(id) {
    if (!id) return Promise.resolve('');
    if (mediaMem[id]) return Promise.resolve(mediaMem[id]);
    var key = location.origin + '/__media/' + id, cacheP = window.caches ? caches.open('rcal-media').catch(function () { return null; }) : Promise.resolve(null);
    return cacheP.then(function (cache) {
      return (cache ? cache.match(key) : Promise.resolve(null)).then(function (hit) {
        if (hit) return hit.blob();
        return api('file', {id: id}).then(function (j) {
          var bin = atob(j.file.data), arr = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
          var blob = new Blob([arr], {type: j.file.mime});
          if (cache) cache.put(key, new Response(blob)).catch(function () {});
          return blob;
        });
      });
    }).then(function (blob) { return (mediaMem[id] = URL.createObjectURL(blob)); }, function () { return ''; });
  }

  /* ================= Celebration themes ================= */
  var OCC = {cny: ['🧧', 'Chinese New Year'], raya: ['🌙', 'Hari Raya'], deepavali: ['🪔', 'Deepavali'], christmas: ['🎄', 'Christmas'], newyear: ['🎆', 'New Year'], thaipusam: ['🙏', 'Thaipusam'], wesak: ['🪷', 'Wesak Day'], qingming: ['🕯️', '清明节 Qingming'], valentine: ['💝', 'Valentine’s Day'], womens: ['🌷', '三八妇女节 Women’s Day'], mothers: ['💐', 'Mother’s Day'], fathers: ['👔', 'Father’s Day'], merdeka: ['🇲🇾', 'Merdeka'], malaysiaday: ['🇲🇾', 'Malaysia Day'], birthday: ['🎂', 'Team birthdays (every birthday)'], school: ['🏫', 'School holiday'], holiday: ['🎉', 'Public holiday'], other: ['🎉', 'Other celebration']};
  var ANIM = [['snow', '❄️ Snow'], ['balloons', '🎈 Balloons'], ['lion', '🦁 Lion dance + firecrackers'], ['fireworks', '🎆 Fireworks'], ['hearts', '💕 Hearts'], ['petals', '🌸 Flowers'], ['lanterns', '🏮 Lanterns / lamps'], ['confetti', '🎊 Confetti'], ['stars', '✨ Sparkles'], ['motifs', '🖼️ Poster pictures'], ['', 'No animation']];
  function activeTheme() {
    if (S.previewTheme) return S.previewTheme;
    var th = (S.data && S.data.themes) || []; if (!th.length) return null;
    var t = dayKey(Date.now()), md = t.slice(5), bd = members().filter(function (m) { return m.active !== false && m.bday === md; });
    var b = th.filter(function (x) { return x.occasion === 'birthday' && x.on; })[0];
    if (bd.length && b) return Object.assign({}, b, {who: bd});
    return th.filter(function (x) { return x.occasion !== 'birthday' && x.on && x.from <= t && t <= x.to; })[0] || null;
  }
  function rgb(h) { h = String(h || '#000000').replace('#', ''); return [0, 2, 4].map(function (i) { return parseInt(h.substr(i, 2), 16) || 0; }); }
  function hexOf(c) { return '#' + c.map(function (v) { return ('0' + Math.max(0, Math.min(255, Math.round(v))).toString(16)).slice(-2); }).join(''); }
  function lum(h) { return rgb(h).map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }).reduce(function (s, v, i) { return s + v * [0.2126, 0.7152, 0.0722][i]; }, 0); }
  function contrast(a, b) { var x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
  function mix(a, b, w) { var x = rgb(a), y = rgb(b); return hexOf(x.map(function (v, i) { return v * (1 - w) + y[i] * w; })); }
  function readable(text, bg) { if (contrast(text, bg) >= 4.5) return text; return contrast('#111827', bg) >= contrast('#FFFFFF', bg) ? '#111827' : '#FFFFFF'; }
  /* Coloured words (Agenda times, people's names) on the page background: lighten or darken the colour until it reads
     clearly on the CURRENT background (light mode, dark mode or a celebration theme). */
  function pageBg() { var v = ''; try { v = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(); } catch (x) {} return /^#[0-9a-f]{6}$/i.test(v) ? v : (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? '#0F1320' : '#F4F5F9'); }
  function inkOn(c) { c = /^#[0-9a-f]{6}$/i.test(String(c)) ? c : '#14213D'; var bg = pageBg(), to = lum(bg) < 0.4 ? '#FFFFFF' : '#000000', n = 0; while (contrast(c, bg) < 4 && n++ < 12) c = mix(c, to, 0.15); return c; }
  try { window.matchMedia && matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () { render(); }); } catch (x) {}   // phone switched light/dark: recolour the words
  function darkEnough(c) { var n = 0; while (contrast('#FFFFFF', c) < 3.2 && n++ < 12) c = mix(c, '#000000', 0.12); return c; }
  var themeKey = '', THEME_VARS = ['--bg', '--card', '--text', '--muted', '--line', '--soft', '--coral', '--navy', '--poster'];
  function celebrate() {
    var t = activeTheme(), fxOn = LS.get('fx', true) && !(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
    var key = t ? t.id + '|' + t.updated + '|' + (t.preview ? 'p' : '') + '|' + fxOn : 'none|' + fxOn;
    if (key === themeKey) return; var hadMusic = MUS.on, wasSrc = MUS.src; themeKey = key;
    var root = document.documentElement;
    THEME_VARS.forEach(function (v) { root.style.removeProperty(v); }); root.removeAttribute('data-celebrate'); fxStop();
    if (t) {
      var c = t.colors || {}, bg = c.bg || '#FFFFFF', card = c.surface || '#FFFFFF', text = readable(readable(c.text || '#111827', bg), card), prim = darkEnough(c.primary || '#E5484D');
      root.style.setProperty('--bg', bg); root.style.setProperty('--card', card); root.style.setProperty('--text', text);
      root.style.setProperty('--muted', readable(mix(text, card, 0.35), card)); root.style.setProperty('--line', mix(card, text, 0.14)); root.style.setProperty('--soft', mix(card, text, 0.07));
      root.style.setProperty('--coral', prim); root.style.setProperty('--navy', darkEnough(mix(prim, '#000000', 0.15)));
      root.setAttribute('data-celebrate', t.occasion || 'other');
      if (t.poster) mediaUrl(t.poster).then(function (u) { if (u && themeKey === key) root.style.setProperty('--poster', 'url("' + u + '")'); });
      if (fxOn && t.anim) fxStart(t.anim, t.motifs || [], c);
    }
    if (hadMusic && wasSrc !== ((t && t.music) || 'gen')) { musicStop(); musicStart(); }
  }
  function celebrateBar() {
    var t = activeTheme(); if (!t) return '';
    var o = OCC[t.occasion] || OCC.other, txt = t.who ? '🎂 Happy birthday, ' + t.who.map(shortName).join(' & ') + '!' : o[0] + ' ' + esc(t.title || o[1]);
    return '<button class="celebrate-bar" data-act="poster">' + txt + (t.preview ? ' <small>(preview)</small>' : '') + '</button>';
  }

  /* ---------- animations: a light layer on top, sparse, paused when the app is hidden ---------- */
  var FX = {cv: null, raf: 0, parts: [], kind: '', motifs: [], colors: {}, last: 0, t0: 0};
  var FX_SET = {snow: ['❄️'], balloons: ['🎈', '🎈', '🎉', '🎁'], hearts: ['💕', '💖', '❤️'], petals: ['🌸', '🌼', '🌺'], lanterns: ['🏮', '🪔', '✨'], stars: ['✨', '⭐'], lion: ['🧨', '🧧', '🏮']};
  function fxStart(kind, motifs, colors) {
    FX.kind = kind; FX.motifs = motifs || []; FX.colors = colors || {}; FX.parts = []; FX.t0 = Date.now();
    var cv = FX.cv || document.createElement('canvas'); cv.id = 'fx'; FX.cv = cv; if (!cv.parentNode) document.body.appendChild(cv);
    fxSize(); if (!FX.raf) FX.raf = requestAnimationFrame(fxLoop);
  }
  function fxStop() { if (FX.raf) cancelAnimationFrame(FX.raf); FX.raf = 0; FX.kind = ''; if (FX.cv && FX.cv.parentNode) FX.cv.parentNode.removeChild(FX.cv); }
  function fxSize() { if (!FX.cv) return; var r = Math.min(2, window.devicePixelRatio || 1); FX.cv.width = innerWidth * r; FX.cv.height = innerHeight * r; FX.cv.style.width = innerWidth + 'px'; FX.cv.style.height = innerHeight + 'px'; FX.r = r; }
  window.addEventListener('resize', fxSize);
  function fxEmoji() { var set = FX_SET[FX.kind] || []; if (FX.motifs.length && (FX.kind === 'motifs' || Math.random() < 0.3 || !set.length)) return FX.motifs[Math.floor(Math.random() * FX.motifs.length)]; return set[Math.floor(Math.random() * set.length)] || '✨'; }
  function fxSpawn(W, H) {
    var k = FX.kind, up = k === 'balloons' || k === 'hearts' || k === 'lanterns';
    if (k === 'fireworks') { var col = [FX.colors.primary, FX.colors.accent, '#FFD54A', '#FF5C8A', '#5CC8FF'].filter(Boolean), cx = W * (0.15 + Math.random() * 0.7), cy = H * (0.12 + Math.random() * 0.35), c0 = col[Math.floor(Math.random() * col.length)];
      for (var i = 0; i < 26; i++) { var an = i / 26 * Math.PI * 2, sp = 1.2 + Math.random() * 1.6; FX.parts.push({dot: 1, x: cx, y: cy, vx: Math.cos(an) * sp, vy: Math.sin(an) * sp, g: 0.025, life: 70 + Math.random() * 30, age: 0, c: c0, s: 2.4}); } return; }
    if (k === 'confetti') { var cc = [FX.colors.primary, FX.colors.accent, '#FFD54A', '#4ADE80', '#60A5FA'].filter(Boolean); FX.parts.push({rect: 1, x: Math.random() * W, y: -10, vx: (Math.random() - 0.5) * 0.6, vy: 0.8 + Math.random() * 0.9, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.15, c: cc[Math.floor(Math.random() * cc.length)], life: 1e9, age: 0}); return; }
    if (k === 'stars') { FX.parts.push({e: fxEmoji(), x: Math.random() * W, y: Math.random() * H * 0.85, vx: 0, vy: 0, life: 90, age: 0, s: 14 + Math.random() * 10, tw: 1}); return; }
    if (k === 'lion' && Math.random() < 0.5 && !FX.parts.some(function (p) { return p.lion; })) { FX.parts.push({e: '🦁', lion: 1, x: -60, y: H - 150, vx: 1.1, vy: 0, life: 1e9, age: 0, s: 46}); return; }
    if (k === 'lion' && Math.random() < 0.3) { var bx = W * Math.random(), by = H * (0.2 + Math.random() * 0.4); for (var j = 0; j < 14; j++) { var a2 = Math.random() * Math.PI * 2, s2 = 0.6 + Math.random() * 1.6; FX.parts.push({dot: 1, x: bx, y: by, vx: Math.cos(a2) * s2, vy: Math.sin(a2) * s2, g: 0.03, life: 45, age: 0, c: Math.random() < 0.5 ? '#E5484D' : '#F2C200', s: 2}); } return; }
    FX.parts.push({e: fxEmoji(), x: Math.random() * W, y: up ? H + 30 : -30, vx: 0, vy: up ? -(0.45 + Math.random() * 0.5) : 0.4 + Math.random() * 0.6, sway: Math.random() * 6, life: 1e9, age: 0, s: 16 + Math.random() * 12});
  }
  function fxLoop(ts) {
    FX.raf = requestAnimationFrame(fxLoop);
    if (document.hidden || !FX.cv || ts - FX.last < 33) return; FX.last = ts;
    var cx = FX.cv.getContext('2d'), r = FX.r || 1, W = innerWidth, H = innerHeight, max = W < 600 ? 12 : 22;
    var bursts = FX.kind === 'fireworks', live = FX.parts.filter(function (p) { return !p.dot; }).length;
    if (bursts ? Math.random() < 0.025 : (live < max && Math.random() < 0.08)) fxSpawn(W, H);
    if (FX.kind === 'lion' && Math.random() < 0.02) fxSpawn(W, H);
    cx.setTransform(r, 0, 0, r, 0, 0); cx.clearRect(0, 0, W, H); cx.textAlign = 'center'; cx.textBaseline = 'middle';
    FX.parts = FX.parts.filter(function (p) {
      p.age++; p.x += p.vx + (p.sway ? Math.sin((p.age + p.sway * 20) / 40) * 0.4 : 0); p.y += p.vy; if (p.g) p.vy += p.g;
      if (p.age > p.life || p.y > H + 40 || p.y < -60 || p.x > W + 80) return false;
      var fade = p.dot ? 1 - p.age / p.life : p.tw ? Math.sin(p.age / p.life * Math.PI) : 1;
      cx.globalAlpha = 0.85 * Math.max(0, fade);
      if (p.dot) { cx.fillStyle = p.c; cx.beginPath(); cx.arc(p.x, p.y, p.s, 0, 6.3); cx.fill(); }
      else if (p.rect) { p.rot += p.vr; cx.save(); cx.translate(p.x, p.y); cx.rotate(p.rot); cx.fillStyle = p.c; cx.fillRect(-4, -2.5, 8, 5); cx.restore(); }
      else { cx.font = p.s + 'px serif'; cx.fillText(p.e, p.x, p.lion ? p.y + Math.sin(p.age / 6) * 6 : p.y); }
      return true;
    });
    cx.globalAlpha = 1;
  }

  /* ---------- owner: manage themes ---------- */
  function loadThemes() { if (S.themeBusy) return; S.themeBusy = 1; api('themes').then(function (j) { S.themeBusy = 0; S.themeList = j; render(); }, function (e) { S.themeBusy = 0; S.themeList = {themes: [], themesOn: false, err: errText(e)}; render(); }); }
  function themesScreen() {
    var head = topbar('Celebration themes', {back: '#/me'}) + '<main>';
    if (!me().owner) return head + '<p class="empty">Only the owner can manage celebration themes.</p></main>' + tabs('me');
    var L = S.themeList; if (!L) { loadThemes(); return head + '<p class="empty">Loading…</p></main>' + tabs('me'); }
    var today = dayKey(Date.now());
    return head + '<div class="card"><div class="row between"><div><h4>' + (L.themesOn ? '🎉 Themes are ON' : '⏸️ Themes are OFF') + '</h4><p class="tiny muted">' + (L.themesOn ? 'Everyone’s app changes on the dates below.' : 'Everyone sees the normal look. Switch on to use the themes below.') + '</p></div><button class="btn ' + (L.themesOn ? '' : 'primary') + '" data-act="themes-on" data-v="' + (L.themesOn ? '0' : '1') + '">' + (L.themesOn ? 'Switch off' : 'Switch on') + '</button></div></div>' +
      '<button class="btn primary big" data-act="theme-new">＋ New theme from a poster</button>' +
      (L.themes.length ? L.themes.slice().sort(function (x, y) { return String(x.from).localeCompare(String(y.from)); }).map(function (t) {
        var o = OCC[t.occasion] || OCC.other, c = t.colors || {}, now = t.occasion !== 'birthday' && t.from <= today && today <= t.to;
        return '<div class="card theme-row"><div class="swatch">' + ['bg', 'surface', 'primary', 'accent', 'text'].map(function (k) { return '<i style="background:' + esc(c[k] || '#fff') + '"></i>'; }).join('') + '</div><div class="grow"><b>' + o[0] + ' ' + esc(t.title) + '</b>' + (now ? ' <span class="pill on">now</span>' : '') + (t.on ? '' : ' <span class="pill">off</span>') +
          '<p class="tiny muted">' + (t.occasion === 'birthday' ? 'On every team member’s birthday' : esc(dayLabel(t.from)) + ' – ' + esc(dayLabel(t.to))) + ' · ' + (t.anim ? (ANIM.filter(function (x) { return x[0] === t.anim; })[0] || ['', ''])[1] : 'no animation') + (t.poster ? ' · 🖼️ poster' : '') + (t.music ? ' · 🎵 ' + esc(t.musicName || 'music') : '') + '</p>' +
          '<div class="row"><button class="btn tiny" data-act="theme-edit" data-id="' + t.id + '">Edit</button><button class="btn tiny ghost" data-act="theme-preview" data-id="' + t.id + '">👀 Preview</button><button class="link danger" data-act="theme-del" data-id="' + t.id + '">Delete</button></div></div></div>';
      }).join('') : '<p class="empty">No themes yet. Start with a poster: the AI picks the colours, pictures and animation.</p>') +
      '<p class="tiny muted center">Posters are shown faintly behind the calendar; words stay on solid cards so they can be read. Music plays only on phones where the person switched music on (Me → Music).</p></main>' + tabs('me');
  }
  function suggestDates(occ) {
    var today = dayKey(Date.now()), y = +today.slice(0, 4);
    var fixed = {christmas: ['12-18', '12-26'], newyear: ['12-30', '01-01'], valentine: ['02-12', '02-14'], womens: ['03-07', '03-08'], merdeka: ['08-28', '08-31'], malaysiaday: ['09-14', '09-16']};
    if (fixed[occ]) { for (var yy = y; yy <= y + 1; yy++) { var f0 = yy + '-' + fixed[occ][0], t0 = (occ === 'newyear' ? yy + 1 : yy) + '-' + fixed[occ][1]; if (t0 >= today) return [f0, t0]; } }
    var RX = {cny: [/^Chinese New Year$/, -3, 14], raya: [/^Hari Raya Aidilfitri/, -2, 7], deepavali: [/^Deepavali/, -2, 1], thaipusam: [/^Thaipusam$/, -1, 0], wesak: [/^Wesak/, -1, 0], qingming: [/Qingming/, -2, 0], mothers: [/Mother/, -2, 0], fathers: [/Father/, -2, 0]}[occ];
    if (!RX) return ['', ''];
    var k = Object.keys(C.HOLIDAYS).sort().filter(function (d2) { return d2 >= addDays(today, -RX[2]) && C.HOLIDAYS[d2].some(function (h) { return RX[0].test(h[0]); }); })[0];
    return k ? [addDays(k, RX[1]), addDays(k, RX[2])] : ['', ''];
  }
  function imgToJpeg(file, max, q) {
    return new Promise(function (ok, bad) {
      var url = URL.createObjectURL(file), im = new Image();
      im.onload = function () { var s = Math.min(1, max / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = Math.round(im.width * s); c.height = Math.round(im.height * s); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(url); var qq = q, d2 = c.toDataURL('image/jpeg', qq).split(',')[1]; while (d2.length > 850000 && qq > 0.4) { qq -= 0.1; d2 = c.toDataURL('image/jpeg', qq).split(',')[1]; } ok(d2); };
      im.onerror = function () { URL.revokeObjectURL(url); bad(); }; im.src = url;
    });
  }
  function fileB64(file) { return new Promise(function (ok, bad) { var r = new FileReader(); r.onload = function () { ok(String(r.result).split(',')[1]); }; r.onerror = bad; r.readAsDataURL(file); }); }
  function themeEditor(t) {
    t = t || {occasion: 'christmas', title: '', colors: {bg: '#FFF7F5', surface: '#FFFFFF', primary: '#B91C1C', accent: '#15803D', text: '#1F2937'}, anim: 'snow', motifs: [], on: true};
    var sd = t.from ? [t.from, t.to] : suggestDates(t.occasion), TF = S.tf = {poster: '', music: '', musicMime: '', musicName: '', removeMusic: false};
    var c = t.colors || {}, colorIn = function (k, l) { return '<label class="ci">' + l + '<input type="color" name="c_' + k + '" value="' + esc(c[k] || '#ffffff') + '"></label>'; };
    modal('<form id="themeform"><div class="row between"><h3>' + (t.id ? 'Edit theme' : 'New theme') + '</h3><button type="button" class="icon-btn" data-act="close-modal" aria-label="Close">✕</button></div>' +
      '<label>1. Poster (from your designer / WhatsApp)<input type="file" name="poster" accept="image/*"></label><div class="poster-prev" id="pprev">' + (t.poster ? '<p class="tiny muted">Current poster kept unless you choose a new one.</p>' : '') + '</div>' +
      '<button type="button" class="btn" id="aibtn" disabled>✨ Read the poster with AI</button><p class="tiny muted" id="ainote"></p>' +
      '<div class="two"><label>Occasion<select name="occasion">' + Object.keys(OCC).map(function (k) { return '<option value="' + k + '"' + (t.occasion === k ? ' selected' : '') + '>' + OCC[k][0] + ' ' + OCC[k][1] + '</option>'; }).join('') + '</select></label><label>Name<input name="title" maxlength="60" value="' + esc(t.title || '') + '" placeholder="e.g. Christmas 2026"></label></div>' +
      '<div class="two dates"><label>From<input type="date" name="from" value="' + esc(sd[0] || '') + '"></label><label>To<input type="date" name="to" value="' + esc(sd[1] || '') + '"></label></div>' +
      '<p class="tiny muted">Colours (the app keeps words readable even if a colour is too light or dark)</p><div class="colors">' + colorIn('bg', 'Background') + colorIn('surface', 'Cards') + colorIn('primary', 'Header & buttons') + colorIn('accent', 'Highlights') + colorIn('text', 'Words') + '</div>' +
      '<div class="two"><label>Animation<select name="anim">' + ANIM.map(function (x) { return '<option value="' + x[0] + '"' + ((t.anim || '') === x[0] ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select></label><label>Poster pictures (emoji)<input name="motifs" maxlength="40" value="' + esc((t.motifs || []).join(' ')) + '" placeholder="🎅 🦌 ⛄"></label></div>' +
      '<label>Background music (optional, MP3 / M4A up to 5 MB)<input type="file" name="music" accept="audio/mpeg,audio/mp4,audio/x-m4a,audio/aac,.mp3,.m4a"></label>' + (t.music ? '<label class="switch"><input type="checkbox" name="rmmusic"> Remove “' + esc(t.musicName || 'music') + '”</label>' : '') +
      '<label class="switch"><input type="checkbox" name="on"' + (t.on !== false ? ' checked' : '') + '> Use this theme</label>' +
      '<div class="row end"><button type="button" class="btn ghost" id="tprev">👀 Preview</button><button class="btn primary">Save</button></div></form>', function (sh) {
      var f = sh.querySelector('#themeform'), ai = sh.querySelector('#aibtn');
      var paintDates = function () { sh.querySelector('.dates').hidden = f.occasion.value === 'birthday'; };
      paintDates();
      f.occasion.onchange = function () { paintDates(); var s2 = suggestDates(f.occasion.value); if (s2[0]) { f.from.value = s2[0]; f.to.value = s2[1]; } };
      f.poster.onchange = function () {
        var file = f.poster.files[0]; if (!file) return;
        imgToJpeg(file, 1080, 0.78).then(function (b) { TF.poster = b; sh.querySelector('#pprev').innerHTML = '<img src="data:image/jpeg;base64,' + b + '" alt="Poster">'; ai.disabled = false; }, function () { toast('That picture could not be opened.', 'bad'); });
      };
      ai.onclick = function () {
        ai.disabled = true; ai.textContent = '✨ Reading the poster… (10–30 s)';
        api('themeai', {poster: TF.poster}).then(function (j) {
          var x = j.theme; f.occasion.value = x.occasion; paintDates(); var s3 = suggestDates(x.occasion); if (s3[0] && !f.from.value) { f.from.value = s3[0]; f.to.value = s3[1]; }
          if (x.title) f.title.value = x.title; ['bg', 'surface', 'primary', 'accent', 'text'].forEach(function (k) { if (x.colors[k]) f['c_' + k].value = x.colors[k].toLowerCase(); });
          f.anim.value = x.anim; f.motifs.value = (x.motifs || []).join(' '); sh.querySelector('#ainote').textContent = x.notes ? '🤖 ' + x.notes : 'Done. Check the colours, then Preview.';
          ai.textContent = '✨ Read again'; ai.disabled = false;
        }, function (e) { ai.textContent = '✨ Read the poster with AI'; ai.disabled = false; toast(errText(e), 'bad'); });
      };
      f.music.onchange = function () {
        var file = f.music.files[0]; if (!file) return;
        var mime = file.type || (/\.m4a$/i.test(file.name) ? 'audio/x-m4a' : /\.mp3$/i.test(file.name) ? 'audio/mpeg' : '');
        if (!/^audio\/(mpeg|mp4|x-m4a|aac)$/.test(mime)) { f.music.value = ''; return toast('Use an MP3 or M4A file.', 'bad'); }
        if (file.size > 5 * 1024 * 1024) { f.music.value = ''; return toast('Music must be 5 MB or smaller.', 'bad'); }
        fileB64(file).then(function (b) { TF.music = b; TF.musicMime = mime; TF.musicName = file.name.slice(0, 60); });
      };
      var collect = function () {
        return {id: t.id, occasion: f.occasion.value, title: f.title.value.trim() || OCC[f.occasion.value][1], from: f.from.value, to: f.to.value, anim: f.anim.value, motifs: f.motifs.value.trim().split(/\s+/).filter(Boolean),
          colors: {bg: f.c_bg.value, surface: f.c_surface.value, primary: f.c_primary.value, accent: f.c_accent.value, text: f.c_text.value}, on: f.on.checked};
      };
      sh.querySelector('#tprev').onclick = function () {
        var x = collect(); S.previewTheme = Object.assign({}, x, {id: 'preview', updated: String(Date.now()), preview: true, poster: '', music: ''});
        if (TF.poster) { mediaMem.preview = 'data:image/jpeg;base64,' + TF.poster; S.previewTheme.poster = 'preview'; } else if (t.poster) S.previewTheme.poster = t.poster;
        celebrate(); toast('Preview on this device only. Close the form to keep looking; Save to apply for everyone.', 'good');
      };
      f.onsubmit = function (ev) {
        ev.preventDefault(); var x = collect();
        if (x.occasion !== 'birthday' && !(x.from && x.to && x.from <= x.to)) return toast('Pick the From and To dates.', 'bad');
        var body = {theme: x}; if (TF.poster) body.poster = TF.poster; if (TF.music) { body.music = TF.music; body.musicMime = TF.musicMime; body.musicName = TF.musicName; } if (f.rmmusic && f.rmmusic.checked) body.removeMusic = true;
        var btn = f.querySelector('button.primary'); btn.disabled = true; btn.textContent = TF.music ? 'Saving… (music takes a while)' : 'Saving…';
        api('theme', body).then(function () { closeModal(); S.previewTheme = null; S.themeList = null; toast('🎉 Theme saved', 'good'); quietSync(true); render(); }, function (e) { btn.disabled = false; btn.textContent = 'Save'; toast(errText(e), 'bad'); });
      };
    });
  }

  /* ================= Voice booking: hold 🎤 and speak, let go to save (like a WhatsApp voice note) =================
     Nothing to wait for: the recording goes to a queue on the phone and is saved into the calendar in the background
     (kept and retried if the internet drops). The agent checks the entry later (🎤 to check). */
  var HOLD = null, VQ = LS.get('voiceQ', []), vqBusy = false;
  function holdUI(h) {
    var el = document.getElementById('recbar'); if (!el) { el = document.createElement('div'); el.id = 'recbar'; document.body.appendChild(el); }
    if (!h) { el.className = ''; document.querySelectorAll('.fab.mic, .mic-hold').forEach(function (b) { b.classList.remove('rec'); }); return; }
    var sec = h.tStart ? Math.floor((Date.now() - h.tStart) / 1000) : 0;
    el.className = 'on' + (h.slide ? ' cancel' : '');
    el.innerHTML = h.slide ? '🗑️ Let go to cancel' : '<i class="recdot"></i><b>0:' + ('0' + Math.min(59, sec)).slice(-2) + '</b><span>' + (h.rec ? '‹ slide left to cancel' : 'Getting the microphone…') + '</span>';
    if (h.btn) h.btn.classList.add('rec');
  }
  /* iPhone home-screen apps ask "Allow microphone?" every time the microphone is switched on again. So it stays on between
     recordings (nothing is recorded unless the 🎤 is held) and is switched off when the app goes to the background
     or after 5 minutes without a recording. Result: at most one question each time the app is opened. */
  var MIC = {stream: null, timer: 0};
  function micLive() { return MIC.stream && MIC.stream.getAudioTracks().some(function (t) { return t.readyState === 'live' && !t.muted && t.enabled; }) ? MIC.stream : null; }
  function getMic() { var s = micLive(); if (s) return Promise.resolve(s); return navigator.mediaDevices.getUserMedia({audio: true}).then(function (st) { MIC.stream = st; return st; }); }
  /* the phone names its recording format in different ways ("audio/mp4;codecs=…", "video/mp4", sometimes nothing): send one the server knows */
  function voiceMime(m) { m = String(m || '').toLowerCase(); return /webm/.test(m) ? 'audio/webm' : /mp4|m4a|aac/.test(m) ? 'audio/mp4' : /ogg/.test(m) ? 'audio/ogg' : /mpeg|mp3/.test(m) ? 'audio/mpeg' : /wav/.test(m) ? 'audio/wav' : /iPhone|iPad|iPod/.test(navigator.userAgent) ? 'audio/mp4' : 'audio/webm'; }
  function micRelease() { clearTimeout(MIC.timer); if (MIC.stream) MIC.stream.getTracks().forEach(function (t) { t.stop(); }); MIC.stream = null; }
  function micIdle() { clearTimeout(MIC.timer); MIC.timer = setTimeout(function () { if (!HOLD) micRelease(); }, 5 * 60e3); }
  document.addEventListener('visibilitychange', function () { if (document.hidden && !HOLD) micRelease(); });
  window.addEventListener('pagehide', micRelease);
  function micDown(ev) {
    var btn = ev.target.closest && ev.target.closest('.fab.mic, .mic-hold'); if (!btn || HOLD) return;
    ev.preventDefault();
    try { btn.setPointerCapture(ev.pointerId); } catch (x) {}
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) return toast('Voice recording isn’t supported here. Update your phone or use Chrome / Safari.', 'bad');
    var h = HOLD = {x0: ev.clientX, t0: Date.now(), btn: btn, up: false, cancel: false, slide: false, music: MUS.on};
    if (MUS.on) musicStop();   // background music off while recording, back on after
    holdUI(h);
    clearTimeout(MIC.timer);
    getMic().then(function (stream) {
      if (h.up) {   // let go before the microphone was ready (e.g. the first-time "allow microphone" question)
        micIdle();
        if (Date.now() - h.t0 > 1500) toast('🎤 Microphone ready. Now hold 🎤, speak, then let go.', 'good');
        return;
      }
      var mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].filter(function (m) { return MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m); })[0] || '';
      var rec = new MediaRecorder(stream, mime ? {mimeType: mime, audioBitsPerSecond: 32000} : undefined), chunks = [];
      h.rec = rec; h.tStart = Date.now();
      rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onstop = function () {
        micIdle(); clearInterval(h.tm);   // the microphone stays ready for the next recording
        if (h.cancel) return toast('Cancelled', '');
        if (Date.now() - h.tStart < 900) return toast('Hold the 🎤 button while you speak, then let go.', 'bad');
        var blob = new Blob(chunks, {type: voiceMime(rec.mimeType || mime)});
        /* a microphone kept ready can go dead (a call, Siri, another app took it): the recording comes out empty.
           Say so at once and switch the microphone off, so the next hold starts a fresh one. */
        if (h.err || blob.size < 400) { micRelease(); return toast('🎤 Nothing was recorded, so the microphone was restarted. Hold 🎤 and say it again.', 'bad'); }
        if (blob.size > 2200000) return toast('🎤 That recording is too big to send. Keep it shorter and try again.', 'bad');
        queueVoice(blob, btn.classList.contains('mic-hold') ? {kind: btn.dataset.kind === 'note' ? 'note' : '', q: btn.dataset.q || ''} : null);
      };
      rec.onerror = function () { h.err = true; };
      rec.start(500);
      try { navigator.vibrate && navigator.vibrate(15); } catch (x) {}
      h.tm = setInterval(function () { if (HOLD !== h) return; holdUI(h); if (Date.now() - h.tStart >= 60e3) micUp(); }, 250);
      holdUI(h);
    }, function () { if (HOLD === h) HOLD = null; holdUI(null); toast('Microphone not allowed. Allow the microphone for this app in your phone settings to use voice.', 'bad'); });
  }
  function micMove(ev) { if (!HOLD) return; var s = ev.clientX - HOLD.x0 < -70; if (s !== HOLD.slide) { HOLD.slide = s; holdUI(HOLD); } }
  function micUp(ev, cancel) {
    var h = HOLD; if (!h) return; HOLD = null; h.up = true; h.cancel = !!cancel || h.slide; holdUI(null);
    if (h.music) setTimeout(function () { if (!HOLD) musicStart(); }, 800);
    if (S.renderLater) { S.renderLater = false; setTimeout(render, 0); }
    if (h.rec && h.rec.state !== 'inactive') h.rec.stop();
    else if (!h.rec && Date.now() - h.t0 < 600) toast('Hold the 🎤 button while you speak, then let go.', '');
  }
  document.addEventListener('pointerdown', micDown);
  document.addEventListener('pointermove', micMove);
  document.addEventListener('pointerup', function (ev) { micUp(ev); });
  document.addEventListener('pointercancel', function (ev) { micUp(ev, true); });
  document.addEventListener('contextmenu', function (ev) { if (ev.target.closest && ev.target.closest('.fab.mic, .mic-hold')) ev.preventDefault(); });
  /* a turning ring on the 🎤 that is still saving (the app stays fully usable; you can even record again) */
  function markMicBusy() {
    var cal = VQ.some(function (x) { return !x.to; });
    document.querySelectorAll('.fab.mic').forEach(function (b) { b.classList.toggle('busy', cal); });
    document.querySelectorAll('.mic-hold').forEach(function (b) {
      var note = b.dataset.kind === 'note', q = b.dataset.q || '';
      b.classList.toggle('busy', VQ.some(function (x) { return x.to && (note ? x.to.kind === 'note' : x.to.kind !== 'note' && String(x.to.q || '1') === (q || '1')); }));
    });
  }
  function saveVQ() { markMicBusy(); try { localStorage.setItem('rcal.voiceQ', JSON.stringify(VQ)); } catch (x) { /* too big for this phone's storage: it still goes out from memory */ } }
  function queueVoice(blob, to) {
    fileB64(blob).then(function (b64) {
      VQ.push({id: 'v' + Date.now(), audio: b64, mime: blob.type || 'audio/webm', tries: 0, next: 0, to: to || null, at: Date.now()}); VQ = VQ.slice(-5); saveVQ();
      render();   // the "🎤 …" placeholder shows at once where the item will appear
      runVoiceQ();
    });
  }
  var VOICE_DROP = {bad_audio: 1, nothing_heard: 1, not_an_appointment: 1, ai_unreadable: 1, daily_limit: 1, no_api_key: 1, bad_api_key: 1, no_credit: 1, signed_out: 1, removed: 1};
  function runVoiceQ() {
    if (vqBusy || !VQ.length || !S.token || !navigator.onLine) return;
    var it = VQ[0]; if (it.next > Date.now()) return;
    vqBusy = true;
    (it.to ? api('voicetodo', {audio: it.audio, mime: it.mime, kind: it.to.kind, q: it.to.q}) : api('voice', {audio: it.audio, mime: it.mime, save: true, ask: true})).then(function (j) {
      vqBusy = false; VQ = VQ.filter(function (x) { return x.id !== it.id; }); saveVQ();
      if (it.to) {
        var tdo = j.todo || {}; if (tdo.id && S.data) { S.data.todos = (S.data.todos || []).filter(function (x) { return x.id !== tdo.id; }).concat([tdo]); }
        render(); toast((it.to.kind === 'note' ? '📝 Note saved: ' : '✅ To-do added: ') + String(tdo.text || '').slice(0, 60), 'good'); quietSync(true); return runVoiceQ();
      }
      var got = (j.events && j.events.length ? j.events : j.event ? [j.event] : []).filter(function (x) { return x && x.id; });
      if (j.asks && j.asks.length) {   // the AI was not sure about some: ask the agent before saving those
        addAsks(j.asks);
        if (got.length && S.data) { var gi = got.map(function (x) { return x.id; }); S.data.events = (S.data.events || []).filter(function (x) { return gi.indexOf(x.id) < 0; }).concat(got); }
        if (got.length) toast('✅ Added ' + got.length + ' · 🤔 ' + j.asks.length + ' need' + (j.asks.length > 1 ? '' : 's') + ' a quick answer', 'good');
        render(); openAsk(); quietSync(true); return runVoiceQ();
      }
      if (got.length && S.data) { var ids = got.map(function (x) { return x.id; }); S.data.events = (S.data.events || []).filter(function (x) { return ids.indexOf(x.id) < 0; }).concat(got); render(); }
      if (got.length > 1) { toast('✅ Added ' + got.length + ' appointments: ' + got.map(function (x) { return x.title + ' · ' + (x.allDay ? dayLabel(String(x.start).slice(0, 10)) : dayLabel(dayKey(Date.parse(x.start))) + ' ' + hm(Date.parse(x.start))); }).join(' | ') + (got.some(function (x) { return /Not said/.test(x.notes || ''); }) ? ' · please check' : ''), 'good'); quietSync(true); return runVoiceQ(); }
      var e = j.event || {}, v = j.voice || {}, when = e.allDay ? dayLabel(String(e.start).slice(0, 10)) + ' (all day)' : dayLabel(dayKey(Date.parse(e.start))) + ' ' + hm(Date.parse(e.start));
      toast('✅ Added: ' + (e.title || 'appointment') + ' · ' + when + (v.missing && v.missing.length ? ' · please check' : ''), 'good');
      quietSync(true); runVoiceQ();
    }, function (err) {
      vqBusy = false; var code = err && (err.code || err.message);
      if (code === 'bad_audio') micRelease();
      if (VOICE_DROP[code] || ++it.tries >= 6) { VQ = VQ.filter(function (x) { return x.id !== it.id; }); saveVQ(); render(); toast('🎤 Not added: ' + errText(err), 'bad'); return runVoiceQ(); }
      it.next = Date.now() + Math.min(300e3, 15e3 * Math.pow(2, it.tries - 1)); saveVQ();   // network or busy: try again shortly
    });
  }
  window.addEventListener('online', runVoiceQ);
  /* ---------- Ask back: the AI was not sure about a voice appointment, so it asks one short question first ---------- */
  function vAsks() { var a = LS.get('vAsk', []); return Array.isArray(a) ? a : []; }
  function addAsks(list) { LS.set('vAsk', vAsks().concat(list.map(function (x) { return Object.assign({id: 'q' + Math.random().toString(36).slice(2), at: Date.now()}, x); }))); }
  function dropAsk(id) { LS.set('vAsk', vAsks().filter(function (x) { return x.id !== id; })); }
  function askSummary(d) {
    var who = (d.with || []).map(function (id) { return shortName(mem(id)); }).join(', ');
    var rows = [['📝', d.title || '–'], ['🗓️', d.date ? dayLabel(d.date, true) : '❓ date not clear'], ['⏰', d.start ? hm(Date.parse(d.date + 'T' + d.start + ':00+08:00')) + (d.end ? ' – ' + hm(Date.parse(d.date + 'T' + d.end + ':00+08:00')) : '') : d.allDay ? 'All day' : '❓ time not clear']];
    if (d.place) rows.push(['📍', d.place]); if (who) rows.push(['👥', who]);
    return '<div class="ask-sum">' + rows.map(function (x) { return '<div><span>' + x[0] + '</span>' + esc(x[1]) + '</div>'; }).join('') + '</div>';
  }
  var askBusy = false;
  function openAsk() {
    var it = vAsks()[0]; if (!it || document.getElementById('modal-root').className) return;
    modal('<div class="ask-card"><div class="row between"><h3>🤔 Quick check</h3><span class="tiny muted">' + (vAsks().length > 1 ? '1 of ' + vAsks().length : '') + '</span></div>' +
      '<p class="tiny muted">From your voice note: “' + esc(String(it.heard || '').slice(0, 160)) + '”</p>' +
      '<p class="lbl">I understood</p>' + askSummary(it.draft || {}) +
      '<p class="ask-q">' + esc(it.question) + '</p>' +
      (it.options && it.options.length ? '<div class="ask-opts">' + it.options.map(function (o) { return '<button class="btn" data-ao="' + esc(o) + '">' + esc(o) + '</button>'; }).join('') + '</div>' : '') +
      '<form class="ask-type"><input name="a" maxlength="300" autocomplete="off" placeholder="Or type your answer (or tap 🎤 on your keyboard)"><button class="btn primary">Send</button></form>' +
      '<div class="ask-busy" hidden><span class="mini-spin"></span> Setting it up…</div>' +
      '<div class="row between ask-foot"><button class="link" data-ax="keep">Save as it is</button><button class="link danger" data-ax="drop">Don’t add</button></div></div>', function (sh) {
      var send = function (answer) {
        if (askBusy || !answer) return; askBusy = true; sh.querySelector('.ask-busy').hidden = false;
        Array.prototype.forEach.call(sh.querySelectorAll('button,input'), function (b) { b.disabled = true; });
        api('voiceanswer', {heard: it.heard, draft: it.draft, question: it.question, answer: answer, round: it.round || 1}).then(function (j) {
          askBusy = false; closeModal(); afterAsk(it, j);
        }, function (e) {
          askBusy = false; closeModal();
          toast(e && e.code === 'network' ? '📴 No signal. Your question is kept: answer it when you are back online.' : 'Not added: ' + errText(e), 'bad');
          if (!(e && e.code === 'network')) dropAsk(it.id);
          render();
        });
      };
      Array.prototype.forEach.call(sh.querySelectorAll('[data-ao]'), function (b) { b.onclick = function () { send(b.dataset.ao); }; });
      sh.querySelector('.ask-type').onsubmit = function (ev) { ev.preventDefault(); send(sh.querySelector('[name=a]').value.trim()); };
      sh.querySelector('[data-ax=keep]').onclick = function () {
        if (askBusy) return; askBusy = true;
        api('voiceanswer', {heard: it.heard, draft: it.draft, keep: true}).then(function (j) { askBusy = false; closeModal(); afterAsk(it, j); }, function (e) { askBusy = false; toast(errText(e), 'bad'); });
      };
      sh.querySelector('[data-ax=drop]').onclick = function () { dropAsk(it.id); closeModal(); toast('Not added.'); render(); setTimeout(openAsk, 300); };
    });
  }
  function afterAsk(it, j) {
    if (j.ask) {   // still not clear: one more question
      LS.set('vAsk', vAsks().map(function (x) { return x.id === it.id ? Object.assign({}, x, j.ask) : x; }));
      return setTimeout(openAsk, 200);
    }
    dropAsk(it.id);
    var e = j.event; if (e && e.id && S.data) { S.data.events = (S.data.events || []).filter(function (x) { return x.id !== e.id; }).concat([e]); }
    if (e) toast('✅ Added: ' + e.title + ' · ' + (e.allDay ? dayLabel(String(e.start).slice(0, 10)) : dayLabel(dayKey(Date.parse(e.start))) + ' ' + hm(Date.parse(e.start))), 'good');
    render(); quietSync(true); setTimeout(openAsk, 400);
  }
  /* entries made by voice that the agent has not checked yet */
  function voicePending(fn) { return VQ.filter(fn); }
  function pendRow(it) { return it.next > Date.now() ? '🎤 Waiting for signal, will save by itself…' : '🎤 Writing down what you said…'; }
  function voiceToCheck() { var my = me().id; return rawEvents().filter(function (e) { return e.ownerId === my && e.source === 'voice'; }).sort(function (x, y) { return sMs(x) - sMs(y); }); }
  function voiceCheckScreen() {
    var list = voiceToCheck();
    return topbar('🎤 Voice entries to check', {back: '#/'}) + '<main><p class="tiny muted">Saved from your voice notes. Check each one when you have time: tap ✓ Correct, or ✏️ Edit to fix it.</p>' +
      (list.length ? list.map(function (e) {
        var said = (String(e.notes || '').match(/🎤 You said: “([^”]*)”/) || [])[1] || '', miss = /Not said: ([^.]*)/.exec(e.notes || '');
        return '<div class="card vchk"><a href="#/e/' + e.id + '"><b>' + esc(evTitle(e)) + '</b><br><span class="muted">' + esc(dayLabel(dayKey(sMs(e)), true)) + ' · ' + esc(evTime(e)) + (e.place ? ' · 📍 ' + esc(e.place) : '') + '</span></a>' +
          (said ? '<p class="tiny">🎤 “' + esc(said) + '”</p>' : '') + (miss ? '<p class="tiny warn-t">⚠️ Not said: ' + esc(miss[1]) + '</p>' : '') +
          '<div class="row"><button class="btn primary tiny" data-act="vcheck" data-id="' + e.id + '">✓ Correct</button><button class="btn tiny" data-act="edit" data-id="' + e.id + '">✏️ Edit</button><button class="link danger" data-act="vdel" data-id="' + e.id + '">Delete</button></div></div>';
      }).join('') : '<p class="empty">All checked 👍</p>') + '</main>' + tabs('cal');
  }

  /* ---------- Search (like the iPhone Calendar): type, results come as you type. Tap one to open it. ---------- */
  var SR = {q: LS.get('searchQ', ''), res: null, busy: false, seq: 0, off: false};
  function searchScreen() {
    return topbar('🔍 Search', {back: '#/'}) + '<main class="search"><div class="sbox"><input id="sq" type="search" enterkeyhint="search" autocomplete="off" maxlength="60" placeholder="Name, client, place, e.g. Ali, Gurney, medical" value="' + esc(SR.q) + '"><button class="link" data-act="sclear" aria-label="Clear">✕</button></div>' +
      '<div id="sres">' + searchResults() + '</div></main>' + tabs('cal');
  }
  function searchLocal(text) {   // instant: what is already on the phone
    var words = text.toLowerCase().split(/\s+/).filter(Boolean), seen = {};
    return events().filter(function (e) {
      if (e.busy || e.bday) return false;
      var o = mem(e.ownerId), hay = [e.title, e.place, e.notes].join(' ').toLowerCase(), b = e.base || e.id;
      if (!C.searchHit(words, hay, (String(o.name || '') + ' ' + shortName(o)).toLowerCase()) || seen[b]) return false; seen[b] = 1; return true;
    });
  }
  function searchResults() {
    var q = SR.q.trim();
    if (q.length < 2) return '<p class="empty small">Type at least 2 letters. Searches titles, places, notes and people, on any date.</p>';
    var list = SR.res && SR.res.q === q ? SR.res.list : searchLocal(q), now = Date.now();
    var up = list.filter(function (e) { return eMs(e) > now; }).sort(function (a, b) { return sMs(a) - sMs(b); }), past = list.filter(function (e) { return eMs(e) <= now; }).sort(function (a, b) { return sMs(b) - sMs(a); });
    var hl = function (html) { q.split(/\s+/).filter(function (w) { return w.length > 1; }).forEach(function (w) { html = html.replace(new RegExp('(' + esc(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')(?![^<]*>)', 'gi'), '<mark>$1</mark>'); }); return html; };
    var part = function (title, arr) { return arr.length ? '<h4 class="sub">' + title + ' · ' + arr.length + '</h4>' + arr.map(function (e) { return hl(evRow(e, true)); }).join('') : ''; };
    var wait = SR.busy ? '<p class="tiny muted"><span class="mini-spin"></span> Searching all dates…</p>' : SR.off ? '<p class="tiny muted">📴 No signal: showing only what is on this phone.</p>' : '';
    if (!up.length && !past.length) return wait + (SR.busy ? '' : '<p class="empty">Nothing found for “' + esc(q) + '”.</p>');
    return wait + part('Upcoming', up) + part('Past', past) + (SR.res && SR.res.more ? '<p class="tiny muted">Showing the first 80. Type more words to narrow it down.</p>' : '');
  }
  var srT = 0;
  function searchRun() {
    var q = SR.q.trim(), box = document.getElementById('sres'); LS.set('searchQ', SR.q);
    clearTimeout(srT); SR.busy = q.length >= 2; SR.off = false; if (box) box.innerHTML = searchResults();
    if (q.length < 2) return;
    var my = ++SR.seq;
    srT = setTimeout(function () {
      api('search', {text: q}).then(function (j) {
        if (my !== SR.seq) return; SR.busy = false; SR.res = {q: q, list: j.results || [], more: !!j.more};
        var b2 = document.getElementById('sres'); if (b2) b2.innerHTML = searchResults();
      }, function () { if (my !== SR.seq) return; SR.busy = false; SR.off = true; var b2 = document.getElementById('sres'); if (b2) b2.innerHTML = searchResults(); });
    }, 300);
  }
  function searchMount() {
    var i = document.getElementById('sq'); if (!i || i.dataset.on) return; i.dataset.on = '1';
    i.addEventListener('input', function () { SR.q = i.value; searchRun(); });
    i.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') i.blur(); });
    if (!SR.q) i.focus(); else if (!SR.res || SR.res.q !== SR.q.trim()) searchRun();
  }
  function signOutLocal(reason) {
    if (!reason) {   // the agent pressed Sign out: also forget the REDEFINE login on this phone
      var rt = rlStored();
      if (rt) { rlPost('/api/logout', {token: rt}).catch(function () {}); try { localStorage.removeItem('rl.token'); localStorage.removeItem('rl.agent'); } catch (e) {} }
    }
    S.token = ''; S.data = null; LS.del('token'); LS.del('cache'); LS.del('pushToken'); LS.del('outbox'); LS.del('vAsk');
    if (reason) toast(errText({code: reason}), 'bad');
    render();
  }

  /* ---------- layout ---------- */
  function logoSvg(s) { return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="14" fill="#14213D"/><rect x="12" y="16" width="40" height="36" rx="6" fill="#fff"/><rect x="12" y="16" width="40" height="10" rx="5" fill="#E8505B"/><rect x="12" y="22" width="40" height="4" fill="#E8505B"/><circle cx="23" cy="36" r="4" fill="#2E86DE"/><circle cx="32" cy="36" r="4" fill="#10AC84"/><circle cx="41" cy="36" r="4" fill="#F39C12"/><circle cx="23" cy="45" r="4" fill="#8E44AD"/><circle cx="32" cy="45" r="4" fill="#E8505B"/></svg>'; }
  var TAB_ICON = {
    cal: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/><path d="M7.5 13h2M11 13h2M14.5 13h2M7.5 16.5h2M11 16.5h2"/>',
    feed: '<path d="M6 10a6 6 0 0 1 12 0c0 4.5 2 6 2 6H4s2-1.5 2-6"/><path d="M10 19.5a2 2 0 0 0 4 0"/>',
    todo: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8.5 12.2l2.4 2.4 4.6-5"/>',
    stats: '<path d="M4 20h16"/><path d="M7 16v-4M12 16V7M17 16v-6"/>',
    me: '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c.8-3.6 3.8-5.6 7.5-5.6s6.7 2 7.5 5.6"/>'
  };
  function tabs(active) {
    var u = unreadAll(), c = toConfirm().length + myInvites().length;
    var t = [['cal', '#/', 'Calendar', c], ['feed', '#/feed', 'Comments', u], ['todo', '#/todo', 'To-do', todoDue()], ['stats', '#/stats', 'Activity', 0], ['me', '#/me', 'Me', 0]];
    return '<nav class="tabs">' + t.map(function (x) { return '<a href="' + x[1] + '" class="' + (active === x[0] ? 'on' : '') + '"><span class="ti"><svg viewBox="0 0 24 24" aria-hidden="true">' + TAB_ICON[x[0]] + '</svg>' + (x[3] ? '<i class="badge">' + (x[3] > 99 ? '99+' : x[3]) + '</i>' : '') + '</span>' + x[2] + '</a>'; }).join('') + '</nav>';
  }
  function barHtml() {
    var n = outbox().length; if (S.online && !n) return '';
    var wait = n ? ' ' + n + ' change' + (n > 1 ? 's' : '') + ' waiting to send.' : '';
    if (S.waking) return '<div class="offline calm">' + (S.online ? 'Sending changes…' : 'Connecting…') + wait + '</div>';
    return '<div class="offline">' + (!S.online ? 'No signal. Showing the last saved copy.' : 'Sending changes…') + wait + (S.netWhy ? '<br><span class="tiny">' + esc(S.netWhy) + '</span>' : '') + ' <button class="offline-retry" data-act="netretry">↻ Try now</button></div>';
  }
  function fixBar() {   // keep the bar true without redrawing the screen (safe while someone is typing)
    var h = barHtml(); Array.prototype.forEach.call(document.querySelectorAll('.netbar'), function (el) { if (el.rcalBar !== h) { el.rcalBar = h; el.innerHTML = h; } });
  }
  function topbar(title, opts) {
    opts = opts || {};
    return '<header class="top">' + (opts.back ? '<a class="back" href="' + opts.back + '" aria-label="Back">‹</a>' : '<span class="brand"><img class="brand-logo" src="icons/team-mark.png" alt="REDEFINE"></span>') +
      '<h2>' + title + '</h2>' + (opts.right || '') + '</header>' +
      (CFG.sample ? '<div class="sample">' + esc(CFG.sample) + '</div>' : '') +
      '<div class="netbar">' + barHtml() + '</div>';
  }

  /* ---------- calendar ---------- */
  function groupIds(g) { return String(g || '').split('.').filter(function (id) { return members().some(function (m) { return m.id === id && m.active !== false; }); }); }
  function groupLabel(ids) { var n = ids.map(function (id) { return shortName(mem(id)); }); return 'Me + ' + (n.length > 2 ? n.slice(0, 2).join(', ') + ' +' + (n.length - 2) : n.join(', ')); }
  function chipOrder() { var o = S.data && S.data.me && S.data.me.chipOrder; return typeof o === 'string' && o ? o.split(',') : LS.get('chipOrder', []); }
  function setChipOrder(list) { LS.set('chipOrder', list); if (S.data && S.data.me) S.data.me.chipOrder = list.join(','); api('profile', {chipOrder: list.join(',')}).catch(function () {}); }
  function orderedPeople() {
    var o = chipOrder(), list = members().filter(function (m) { return m.active !== false && m.id !== me().id; });
    return list.sort(function (x, y) { var a = o.indexOf(x.id), b = o.indexOf(y.id); return (a < 0 ? 1e4 : a) - (b < 0 ? 1e4 : b); });
  }
  function filterChips() {
    var p = me().partner, merged = S.filter.indexOf('me+') === 0 ? S.filter.slice(3) : '';
    // merged chips: partner (always), kept ones (📌, remove with ×), and the one just picked (📌 keep or × close)
    var kept = keptMerges().filter(function (g) { return g !== p && groupIds(g).length; });
    // chip icons are faces (photo, or initials in the person's colour until they upload one)
    var face = function (m) { return avatar(m, 'chip'); }, faces = function (ids) { return '<span class="cpair">' + face(me()) + ids.slice(0, 2).map(function (id) { return face(mem(id)); }).join('') + '</span>'; };
    var extra = []; if (p && mem(p).active !== false) extra.push(['me+' + p, '💑 Me + ' + shortName(mem(p)), faces([p])]);
    kept.forEach(function (g) { var ids = groupIds(g); extra.push(['me+' + ids.join('.'), groupLabel(ids), faces(ids), 'kept', g]); });
    if (merged && merged !== p && kept.indexOf(merged) < 0 && groupIds(merged).length) extra.push([S.filter, groupLabel(groupIds(merged)), faces(groupIds(merged)), 'temp', merged]);
    extra.push(['pick', 'Me + …', '<span class="cpair">' + face(me()) + '<span class="av av-chip cplus">+</span></span>']);
    var chips = [['all', 'Everyone', '<span class="av av-chip cteam"><img src="icons/team-mark.png" alt=""></span>'], ['me', 'Me', face(me())]].concat(extra, orderedPeople().map(function (m) { return [m.id, shortName(m), face(m), 'person']; }));
    return '<div class="chips">' + chips.map(function (c) {
      var tools = c[3] === 'temp' ? '<span class="ctool" data-act="merge-keep" data-id="' + c[4] + '" title="Keep this chip">📌</span><span class="ctool" data-act="merge-x" data-id="' + c[4] + '" title="Close">×</span>'
        : c[3] === 'kept' ? '<span class="ctool" data-act="merge-x" data-id="' + c[4] + '" title="Remove">×</span>' : '';
      return '<button class="chip' + (S.filter === c[0] ? ' on' : '') + (tools ? ' has-tools' : '') + '" data-act="filter" data-id="' + c[0] + '"' + (c[3] === 'person' ? ' data-person="' + c[0] + '"' : '') + '>' + c[2] + esc(c[1]) + tools + '</button>';
    }).join('') + '</div>';
  }
  function pickMerge() {
    var list = orderedPeople(), cur = S.filter.indexOf('me+') === 0 ? S.filter.slice(3).split('.') : [];
    modal('<div class="row between"><h3>Show my calendar with…</h3><button type="button" class="icon-btn" data-act="close-modal" aria-label="Close">✕</button></div><p class="tiny muted">Tick one or more people: your events and theirs show together. Their private events still show as Busy unless you are linked partners (Me → Partner calendar).</p><div class="withpick" id="mpick">' +
      list.map(function (m) { return '<button type="button" class="wp' + (cur.indexOf(m.id) >= 0 ? ' on' : '') + '" data-id="' + m.id + '">' + avatar(m, 'xs') + esc(m.name) + '</button>'; }).join('') + '</div><div class="row end sheet-btns"><button class="btn primary big" data-act="merge-go">Show together</button></div>',
      function (sh) { sh.querySelectorAll('#mpick .wp').forEach(function (b) { b.onclick = function () { b.classList.toggle('on'); }; }); });
  }
  /* important people: yearly all-day birthdays / anniversaries in my own calendar */
  function peopleCard() {
    var mine = rawEvents().filter(function (e) { return e.ownerId === me().id && e.rep === 'y' && /^(🎂|💍)/.test(e.title || ''); }).sort(function (x, y) { return String(x.start).slice(5).localeCompare(String(y.start).slice(5)); });
    return '<div class="card"><h4>🎂 Important people</h4><p class="tiny muted">Birthdays and anniversaries of family or clients. They repeat every year and remind you that morning.</p>' +
      (mine.length ? mine.map(function (e) { return '<div class="td"><span class="tt">' + esc(e.title) + '<small>' + esc(dayLabel(String(e.start).slice(0, 10)).replace(/^.*?, /, '')) + (e.vis === 'private' ? ' · 🔒' : '') + '</small></span><button class="link danger" data-act="person-del" data-id="' + e.id + '">✕</button></div>'; }).join('') : '') +
      '<form id="personadd" class="person-add"><input name="n" maxlength="60" placeholder="Name, e.g. Mum / Mr Lim" required><div class="two"><label>What<select name="k"><option value="b">🎂 Birthday</option><option value="a">💍 Anniversary</option></select></label><label>Date<input name="d" type="date" required></label></div><div class="two"><label>Who<select name="w"><option value="personal">Family / friend</option><option value="crm">Client</option></select></label><label>Who can see<select name="v"><option value="private">🔒 Only me</option><option value="team">👥 Team</option></select></label></div><button class="btn primary">+ Add</button></form></div>';
  }
  function partnerCard() {
    var m = me(), asks = (m.partnerAsks || []).filter(function (id) { return mem(id).active !== false; }), body;
    if (m.partner) body = '<p>💑 Linked with ' + avatar(mem(m.partner), 'sm') + ' <b>' + esc(mem(m.partner).name) + '</b>. You see each other\'s private events; the team still sees Busy.</p><div class="row"><button class="btn ghost" data-act="filter" data-id="me+' + m.partner + '" onclick="location.hash=\'#/\'">View Me + ' + esc(shortName(mem(m.partner))) + '</button><button class="btn danger ghost" data-act="partner" data-do="unlink">Unlink</button></div>';
    else {
      body = asks.map(function (id) { return '<div class="ask">' + avatar(mem(id), 'sm') + ' <b>' + esc(mem(id).name) + '</b> wants to link calendars with you.<div class="row"><button class="btn primary" data-act="partner" data-do="accept" data-id="' + id + '">Accept</button><button class="btn ghost" data-act="partner" data-do="decline" data-id="' + id + '">Decline</button></div></div>'; }).join('');
      if (m.partnerReq) body += '<p class="muted">Waiting for <b>' + esc(mem(m.partnerReq).name) + '</b> to accept.</p><button class="btn ghost" data-act="partner" data-do="cancel">Cancel request</button>';
      else body += '<p class="tiny muted">For husband & wife (or partners) who keep one calendar: once both agree, you see each other\'s private events and get a "Me + partner" view.</p><div class="row"><select id="ptn"><option value="">Choose your partner…</option>' + members().filter(function (x) { return x.id !== m.id && x.active !== false && !x.partner; }).map(function (x) { return '<option value="' + x.id + '">' + esc(x.name) + '</option>'; }).join('') + '</select><button class="btn primary" data-act="partner" data-do="request">Send request</button></div>';
    }
    return '<div class="card"><h4>Partner calendar</h4>' + body + '</div>';
  }
  /* Agenda: one week (Mon–Sun) as a compact list, one row per day (big date + weekday, then coloured time + title) */
  var WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  function hmLong(ms) { var p = P(ms); return ((p.h % 12) || 12) + ':' + pad(p.mi) + (p.h < 12 ? ' AM' : ' PM'); }
  /* Agenda = one week, Monday at the top, Sunday at the bottom; swipe or ‹ › moves a week */
  function mondayOf(k) { return addDays(k, -((P(keyMs(k)).w + 6) % 7)); }
  function agWeek() { return S.agWeek || (S.agWeek = mondayOf(S.sel || dayKey(Date.now()))); }
  function weekLabel(mon) { var a = P(keyMs(mon)), b = P(keyMs(addDays(mon, 6))), s = function (m) { return MONTH[m].slice(0, 3); }; return a.d + (a.m !== b.m ? ' ' + s(a.m) + (a.y !== b.y ? ' ' + a.y : '') : '') + ' – ' + b.d + ' ' + s(b.m) + ' ' + b.y; }
  function agendaView() {
    var mon = agWeek(), today = dayKey(Date.now()), list = filtered(), my = me().id, html = '<div class="ag">';
    for (var i = 0; i < 7; i++) {
      var k = addDays(mon, i), p = P(keyMs(k)), n = p.d, evs = onDay(list, k).sort(function (x, y) { return (y.allDay ? 1 : 0) - (x.allDay ? 1 : 0) || sMs(x) - sMs(y); });
      html += '<div class="ag-day' + (k === today ? ' today' : '') + (p.w === 0 ? ' sun' : '') + '" id="ag-' + k + '"><button class="ag-date" data-act="ag-new" data-k="' + k + '" aria-label="Add on ' + k + '"><b>' + n + '</b><small>' + WEEKDAY[p.w] + (n === 1 || i === 0 ? ' · ' + MONTH[p.m].slice(0, 3) : '') + '</small>' + (lunarLabel(k) ? '<em class="lun">' + lunarLabel(k) + '</em>' : '') + wxDay(k, true) + '</button><div class="ag-evs">' + holHtml(k, 'ag-hol') +
        evs.map(function (e) {
          var o = mem(e.ownerId), startsToday = dayKey(sMs(e)) === k;
          var t = e.allDay || !startsToday ? 'All-day' : hmLong(sMs(e));
          return '<a data-s="' + (e.allDay || !startsToday ? 0 : sMs(e)) + '" class="ag-ev' + (faded(e, my) ? ' pend' : '') + (e.out === 'cancel' ? ' x' : '') + (e.all ? ' team' : '') + (e.busy ? ' busy' : '') + '" href="#/e/' + e.id + '"><span class="ag-t" style="color:' + inkOn(evColor(e)) + '">' + t + '</span><span class="ag-ti">' + (S.filter === 'all' || S.filter.indexOf('me+') === 0 ? '<b class="ag-sn" style="color:' + esc(inkOn(o.color || '#14213D')) + '">' + esc(shortName(o)) + '</b>' + avatar(o, 'xxs') : '') + (e.all ? '<img class="tlogo" src="icons/team-mark.png" alt="">' : '') + esc(e.busy ? 'Busy · ' + shortName(o) : e.title) + '</span></a>';
        }).join('') + (k === today ? nowLineHtml() : '') + '</div></div>';
    }
    return html + '</div>';
  }
  /* the red line at the current time, among today's events (moves every 30 seconds) */
  function nowLineHtml() { return '<div class="nowline" aria-label="Now"><i></i><span>' + hmLong(Date.now()) + '</span><b></b></div>'; }
  function placeNowLine() {
    document.querySelectorAll('.page:not(.side) .ag-day.today .ag-evs, #ptrack > .page:first-child .ag-day.today .ag-evs').forEach(function (box) {
      var line = box.querySelector('.nowline'); if (!line) return;
      var now = Date.now(), after = null;
      Array.prototype.some.call(box.querySelectorAll('.ag-ev'), function (a) { if (+a.dataset.s > now) { after = a; return true; } return false; });
      line.querySelector('span').textContent = hmLong(now);
      if (after) { if (line.nextElementSibling !== after) box.insertBefore(line, after); } else if (box.lastElementChild !== line) box.appendChild(line);
    });
  }
  function scrollToNow() {
    var line = document.querySelector('#ptrack > .page:not(.side) .ag-day.today .nowline') || document.querySelector('.ag-day.today'); if (!line) return;
    var h = document.querySelector('.calhead'), top = line.getBoundingClientRect().top - $scroll.getBoundingClientRect().top + $scroll.scrollTop;
    var room = $scroll.clientHeight - (h ? h.offsetHeight : 0);
    $scroll.scrollTop = Math.max(0, top - (h ? h.offsetHeight : 0) - room * 0.3);
    if (!line.classList.contains('pulse')) line.classList.add('pulse');
  }
  function calBody() {
    return S.view === 'day' ? (isLeader() ? '<a class="btn primary big bt-link" href="#/besttime">🔎 Best date for a team activity</a>' : '') + teamDay() : S.view === 'agenda' ? agendaView() : monthGrid() + '<p class="tiny muted hint">Tap a day to choose it (scroll inside to see all). Tap it again to open that day’s events.</p>';
  }
  /* Move the calendar one page: month (Month view), week (Agenda) or day (Team day). Returns true if new data must be fetched. */
  function stepState(step) {
    if (S.view === 'day') { S.dayView = addDays(S.dayView, step); S.sel = S.dayView; var q = P(keyMs(S.dayView)); if (q.m !== S.cursor.m || q.y !== S.cursor.y) { S.cursor = {y: q.y, m: q.m}; return true; } return false; }
    if (S.view === 'agenda') {
      S.agWeek = addDays(agWeek(), 7 * step); var today = dayKey(Date.now()), inWk = today >= S.agWeek && today <= addDays(S.agWeek, 6);
      S.sel = inWk ? today : S.agWeek; var w = P(keyMs(addDays(S.agWeek, 3)));
      if (w.m !== S.cursor.m || w.y !== S.cursor.y) { S.cursor = {y: w.y, m: w.m}; return true; } return false;
    }
    var c = S.cursor, m = c.m + step; S.cursor = {y: c.y + Math.floor(m / 12), m: (m + 12) % 12}; S.sel = dayKey(Date.UTC(S.cursor.y, S.cursor.m, 1) - H8 + 3600e3); return true;
  }
  /* the page next to this one, drawn without changing anything */
  function neighbourHtml(step) {
    var keep = {cursor: S.cursor, sel: S.sel, agWeek: S.agWeek, dayView: S.dayView};
    try { stepState(step); return calBody(); } catch (e) { return ''; } finally { S.cursor = keep.cursor; S.sel = keep.sel; S.agWeek = keep.agWeek; S.dayView = keep.dayView; }
  }
  function commitStep(step) { var need = stepState(step); PG.drag = false; render(); $scroll.scrollTop = Math.min($scroll.scrollTop, PG.top0 || 0); if (need) quietSync(); }
  /* ---------- sliding pages (follows the finger like a phone calendar) ---------- */
  var PG = {drag: false};
  function pgAdd(track, step) {
    if (track.querySelector('.page[data-s="' + step + '"]')) return;
    var d = document.createElement('div'); d.className = 'page side'; d.dataset.s = step; d.style.left = (step * 100) + '%'; d.innerHTML = neighbourHtml(step); track.appendChild(d);
  }
  function pgSet(x, anim) { var t = PG.track; if (!t) return; t.style.transition = anim ? 'transform .34s cubic-bezier(.32,.72,0,1)' : 'none'; t.style.transform = x ? 'translate3d(' + x + 'px,0,0)' : ''; }
  function slideTo(step) {   // used by ‹ › and by a finished swipe
    var t = document.getElementById('ptrack');
    if (!t || !window.matchMedia || matchMedia('(prefers-reduced-motion: reduce)').matches) return commitStep(step);
    PG.track = t; PG.drag = true; PG.top0 = $scroll.scrollTop; pgAdd(t, step);
    var w = t.parentNode.offsetWidth, done = false, fin = function () { if (done) return; done = true; commitStep(step); };
    requestAnimationFrame(function () { pgSet(-step * w, true); });
    t.addEventListener('transitionend', fin, {once: true}); setTimeout(fin, 480);
  }
  function scrollToToday() {
    var r = document.getElementById('ag-' + dayKey(Date.now())), h = document.querySelector('.calhead');
    if (r) $scroll.scrollTop = r.getBoundingClientRect().top - $scroll.getBoundingClientRect().top + $scroll.scrollTop - (h ? h.offsetHeight : 0) - 4;
  }
  function viewSwitch() {
    return '<div class="seg">' + [['month', 'Month'], ['agenda', 'Agenda'], ['day', 'Team day']].map(function (v) { return '<button class="' + (S.view === v[0] ? 'on' : '') + '" data-act="view" data-v="' + v[0] + '">' + v[1] + '</button>'; }).join('') + '</div>';
  }
  function keptMerges() { var m = S.data && S.data.me && S.data.me.merges; if (typeof m === 'string' && (m || LS.get('mergesSynced', false))) return m ? m.split(',') : []; return LS.get('merges', []); }
  function setKept(list) { list = list.slice(-6); LS.set('merges', list); LS.set('mergesSynced', true); if (S.data && S.data.me) S.data.me.merges = list.join(','); api('profile', {merges: list.join(',')}).catch(function () {}); }
  /* whose calendar is showing (beside the month title): team logo, my face, both faces, or that person's face */
  function whoseFaces() {
    var f = S.filter || 'all', face = function (m) { return avatar(m, 'nav'); }, who, html;
    if (f === 'all') { who = 'Everyone'; html = '<span class="av av-nav cteam"><img src="icons/team-mark.png" alt=""></span>'; }
    else if (f === 'me') { who = 'Me'; html = face(me()); }
    else if (f.indexOf('me+') === 0) { var gi = groupIds(f.slice(3)); who = groupLabel(gi); html = '<span class="cpair">' + face(me()) + gi.slice(0, 2).map(function (id) { return face(mem(id)); }).join('') + '</span>'; }
    else { who = shortName(mem(f)); html = face(mem(f)); }
    return '<span class="whose" title="Showing: ' + esc(who) + '" aria-label="Showing ' + esc(who) + '’s calendar">' + html + '</span>';
  }
  function calendarScreen() {
    var c = S.cursor, today = dayKey(Date.now()), confirm = toConfirm();
    var head = S.view === 'day'
      ? '<div class="monthnav"><button class="nav" data-act="day" data-d="-1" aria-label="Previous day">‹</button><b>' + esc(dayLabel(S.dayView)) + '</b><button class="nav" data-act="day" data-d="1" aria-label="Next day">›</button><button class="btn tiny ghost" data-act="today">Today</button></div>'
      : S.view === 'agenda'
      ? '<div class="monthnav"><button class="nav" data-act="week" data-d="-1" aria-label="Previous week">‹</button><b class="mtitle">' + whoseFaces() + '<span>' + esc(weekLabel(agWeek())) + '</span></b><button class="nav" data-act="week" data-d="1" aria-label="Next week">›</button><button class="btn tiny ghost" data-act="today">Today</button></div>'
      : '<div class="monthnav"><button class="nav" data-act="month" data-d="-1" aria-label="Previous month">‹</button><b class="mtitle">' + whoseFaces() + '<span>' + MONTH[c.m] + ' ' + c.y + '</span></b><button class="nav" data-act="month" data-d="1" aria-label="Next month">›</button><button class="btn tiny ghost" data-act="today">Today</button></div>';
    var body = S.view === 'list' ? calBody() : '<div class="pager"><div class="ptrack" id="ptrack"><div class="page">' + calBody() + '</div></div></div>';
    var nowP = P(Date.now()), yLeft = Math.round((Date.UTC(nowP.y, 11, 31) - Date.UTC(nowP.y, nowP.m, nowP.d)) / DAY), mLeft = new Date(Date.UTC(nowP.y, nowP.m + 1, 0)).getUTCDate() - nowP.d;
    var countdown = '<div class="countdown"><span>⏳ <b>' + yLeft + '</b> days left in ' + nowP.y + ' · <b>' + mLeft + '</b> days left in ' + MONTH[nowP.m] + '</span>' + wxChip() + '</div>';
    return '<div class="calhead">' + topbar('REDEFINE Calendar', {right: '<a class="icon-btn srch-btn" href="#/search" aria-label="Search"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M15.5 15.5l5 5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></a><a class="icon-btn" href="#/import" aria-label="Import calendar">⤓</a>'}) +
      '<div class="calhead-in">' + viewSwitch() + (S.view === 'day' ? '' : filterChips() + kindRow()) + head + countdown + '</div></div>' +
      '<main class="cal" id="calmain">' + celebrateBar() + morningBar() + (!me().photoV ? '<a class="confirm-bar photo-bar" href="#/me">📷 Add your photo so the team knows it’s you <span>›</span></a>' : '') +
      (upcomingTeam().length ? '<a class="confirm-bar team-bar" href="#/teamevents"><img class="tlogo" src="icons/team-mark.png" alt=""> Upcoming team events <b>(' + upcomingTeam().length + ')</b>' + (teamToAnswer() ? ' · <b class="ans">' + teamToAnswer() + ' to answer</b>' : '') + ' <span>›</span></a>' : '') +
      (vAsks().length ? '<button class="confirm-bar ask-bar" data-act="open-ask">🤔 <b>' + vAsks().length + '</b> voice appointment' + (vAsks().length > 1 ? 's need' : ' needs') + ' a quick answer <span>›</span></button>' : '') +
      (myInvites().length ? '<a class="confirm-bar invite" href="#/invites">📩 <b>' + myInvites().length + '</b> invitation' + (myInvites().length > 1 ? 's' : '') + ' waiting for your answer <span>›</span></a>' : '') +
      (voiceToCheck().length ? '<a class="confirm-bar voicebar" href="#/voicecheck">🎤 <b>' + voiceToCheck().length + '</b> voice entr' + (voiceToCheck().length > 1 ? 'ies' : 'y') + ' to check <span>›</span></a>' : '') +
      (voicePending(function (x) { return !x.to; }).length ? '<div class="confirm-bar voicebar pend"><span class="mini-spin"></span> 🎤 Adding your voice note' + (voicePending(function (x) { return !x.to; }).length > 1 ? 's' : '') + ' to the calendar…</div>' : '') +
      (confirm.length ? '<a class="confirm-bar" href="#/confirm">✅ <b>' + confirm.length + '</b> activit' + (confirm.length > 1 ? 'ies' : 'y') + ' to confirm so your numbers count <span>›</span></a>' : '') +
      body + (S.view !== 'day' ? legend() : '') + '</main><button class="fab mic" aria-label="Hold to record an appointment">🎤</button><button class="fab" data-act="new" aria-label="Add event">+</button>' + tabs('cal');
  }
  /* CNY day (first day of the lunar year) and the length of the 12th lunar month before it (2025-2029 have no 年三十) */
  var CNY = {2026: ['2026-02-17', 29], 2027: ['2027-02-06', 29], 2028: ['2028-01-26', 29], 2029: ['2029-02-13', 29], 2030: ['2030-02-03', 30]};
  var LUNAR1 = ['初一', '初二', '初三', '初四', '初五', '初六', '初七', '初八', '初九', '初十', '十一', '十二', '十三', '十四', '十五 元宵'];
  function lunarLabel(k) {
    var c = CNY[+k.slice(0, 4)]; if (!c) return '';
    var diff = Math.round((keyMs(k) - keyMs(c[0])) / DAY);
    if (diff >= 0 && diff < 15) return LUNAR1[diff];
    if (diff === -1) return '除夕';
    if (diff === -2) return c[1] === 30 ? '年廿九' : '年廿八';
    if (diff === -3 && c[1] === 30) return '年廿八';
    return '';
  }
  function holHtml(k, cls) {
    var hs = C.holidaysOn(k), sc = C.schoolHoliday(k);
    return hs.map(function (h) { return '<span class="' + cls + (h.kind === 'ph' ? ' ph' : '') + '">' + h.icon + ' ' + esc(h.name) + '</span>'; }).join('') + (sc && cls !== 'hol' ? '<span class="' + cls + ' sch">🏫 School holiday</span>' : '');
  }
  function monthGrid() {
    var c = S.cursor, first = Date.UTC(c.y, c.m, 1), dow = (new Date(first).getUTCDay() + 6) % 7, start = dayKey(first - H8 - dow * DAY + 3600e3), today = dayKey(Date.now());
    var list = filtered(), html = '<div class="grid z' + zoomLv() + '"><div class="gh">' + ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(function (d) { return '<span>' + d + '</span>'; }).join('') + '</div>';
    for (var w = 0; w < 6; w++) {
      var rowStart = addDays(start, w * 7); if (w >= 4 && P(keyMs(rowStart)).m !== c.m) break;
      html += '<div class="gw">';
      for (var d = 0; d < 7; d++) {
        var k = addDays(start, w * 7 + d), p = P(keyMs(k)), evs = onDay(list, k).sort(function (x, y) { return (y.all ? 1 : 0) - (x.all ? 1 : 0); });   // team events always visible first
        var lun = lunarLabel(k), showOwner = S.filter === 'all' || S.filter.indexOf('me+') === 0, hs = C.holidaysOn(k), isPh = hs.some(function (h) { return h.kind === 'ph'; });
        html += '<div role="button" tabindex="0" class="gd' + (C.schoolHoliday(k) ? ' school' : '') + (p.m !== c.m ? ' dim' : '') + (k === today ? ' today' : '') + (k === S.sel ? ' sel' : '') + (evs.length > 3 ? ' many' : '') + '" data-act="sel" data-k="' + k + '"><span class="dn' + (isPh ? ' ph' : '') + '">' + p.d + (lun ? '<em class="lun">' + lun + '</em>' : '') + '</span>' + wxDay(k) + (hs.length ? '<span class="hol' + (isPh ? ' ph' : '') + '">' + hs[0].icon + ' ' + esc(hs[0].name) + '</span>' : '') + '<div class="gd-evs">' +
          evs.map(function (e) { var o = mem(e.ownerId); return '<span class="bar' + (e.busy ? ' busy' : '') + (faded(e, me().id) ? ' pend' : '') + (e.out === 'cancel' ? ' x' : '') + (e.all ? ' team' : '') + '" style="' + evStyle(e) + '">' + (showOwner ? avatar(o, 'xxs') : '') + (e.all ? '<img class="tlogo" src="icons/team-mark.png" alt="">' : '') + (e.allDay ? '' : '<i class="bt">' + hm(sMs(e)) + '</i>') + esc(e.busy ? 'Busy' : e.title) + '</span>'; }).join('') +
          '</div>' + (evs.length > 3 ? '<span class="more">+' + (evs.length - 3) + '</span>' : '') + '</div>';
      }
      html += '</div>';
    }
    return html + '</div>';
  }
  function evRow(e, showDay) {
    var o = mem(e.ownerId), cls = 'ev' + (e.busy ? ' busy' : '') + (e.out === 'cancel' ? ' x' : '') + (faded(e, me().id) ? ' pend' : '');
    var tag = e.busy ? '<span class="pill grey">🔒 Private</span>' : (pendingFor(e, me().id) ? '<span class="pill warn">📩 Invited: tap to answer</span>' : '') + (e.vis === 'private' ? '<span class="pill grey">🔒 Only me</span>' : '') + (e.all ? '<span class="pill navy">👥 ✅' + attendOf(e).yes.length + ' ❌' + attendOf(e).no.length + ' ⏳' + attendOf(e).none.length + '</span>' + (!myAnswer(e) && eMs(e) > Date.now() ? '<span class="pill warn">Going?</span>' : '') : '') + (e.out === 'closed' ? '<span class="pill gold">💰 Closed' + (e.noc > 1 ? ' ×' + e.noc : '') + '</span>' : e.out === 'done' ? '<span class="pill green">✓ Done</span>' : e.out === 'cancel' ? '<span class="pill grey">Didn\'t happen</span>' : needsConfirm(e) ? '<span class="pill warn">Confirm?</span>' : '');
    var w = (e.with || []).length ? '<span class="with">' + (e.with || []).slice(0, 4).map(function (id) { return avatar(mem(id), 'xs'); }).join('') + ((e.with || []).length > 4 ? '<small>+' + ((e.with || []).length - 4) + '</small>' : '') + '</span>' : '';
    if (e.all) cls += ' team';
    return '<a class="' + cls + '" href="#/e/' + e.id + '" style="' + evStyle(e) + '"><span class="et">' + (showDay ? esc(dayLabel(dayKey(sMs(e)))) + '<br>' : '') + esc(evTime(e)) + '</span>' +
      '<span class="eb"><b>' + (e.all ? '<img class="tlogo" src="icons/team-mark.png" alt="">' + esc(e.title) : esc(evTitle(e))) + '</b><small>' + avatar(o, 'xs') + ' ' + esc(o.name) + (e.place && !e.busy ? ' · ' + esc(e.place) : '') + '</small>' + tag + '</span>' + w + '</a>';
  }
  function openDay(k) {
    var evs = onDay(filtered(), k), lun = lunarLabel(k);
    modal('<div class="row between"><h3>' + esc(dayLabel(k, true)) + (lun ? ' · <span class="lun-t">' + lun + '</span>' : '') + '</h3><button type="button" class="icon-btn" data-act="close-modal" aria-label="Close">✕</button></div>' +
      '<div class="day-hols">' + holHtml(k, 'ag-hol') + '</div>' + (evs.length ? evs.map(function (e) { return evRow(e); }).join('') : '<p class="empty">Nothing yet.</p>') +
      '<button class="btn primary big" data-act="ag-new" data-k="' + k + '">+ Add event on this day</button>');
  }
  function dayAgenda(k) {
    var evs = onDay(filtered(), k);
    return '<section class="agenda"><h3>' + esc(dayLabel(k, true)) + '</h3>' + (evs.length ? evs.map(function (e) { return evRow(e); }).join('') : '<p class="empty">Nothing yet. Tap + to add.</p>') + '</section>';
  }
  function listView() {
    var t = dayKey(Date.now()), list = filtered(), html = '';
    for (var i = 0; i < 21; i++) {
      var k = addDays(t, i), evs = onDay(list, k); if (!evs.length) continue;
      html += '<section class="agenda"><h3>' + esc(dayLabel(k, true)) + '</h3>' + evs.map(function (e) { return evRow(e); }).join('') + '</section>';
    }
    return html || '<p class="empty">Nothing in the next 3 weeks.</p>';
  }
  function rsvpMark(e, id) { var at = attendOf(e); return at.yes.indexOf(id) >= 0 ? '✅' : at.no.indexOf(id) >= 0 ? '❌' : '⏳'; }
  /* Team day: one row per person, 7am–11pm. This is the "when is he free?" answer. */
  function teamDay() {
    var k = S.dayView, a = keyMs(k), H0 = 7, H1 = 23, span = (H1 - H0) * 3600e3, now = Date.now(), my = me().id;
    var list = onDay(events(), k), ms = members().filter(function (m) { return m.active !== false; });
    ms.sort(function (x, y) { return (x.id === my ? -1 : y.id === my ? 1 : 0) || x.name.localeCompare(y.name); });
    var isToday = k === dayKey(now), freeNow = [], busyNow = [];
    var rows = ms.map(function (m) {
      var mine = list.filter(function (e) { return involves(e, m.id) && e.out !== 'cancel'; });
      if (isToday) (mine.some(function (e) { return !e.allDay && sMs(e) <= now && eMs(e) > now; }) ? busyNow : freeNow).push(m);
      var allDay = mine.filter(function (e) { return e.allDay; });
      var blocks = mine.filter(function (e) { return !e.allDay; }).map(function (e) {
        var s = Math.max(sMs(e), a + H0 * 3600e3), en = Math.min(eMs(e), a + H1 * 3600e3); if (en <= s) return '';
        var l = (s - a - H0 * 3600e3) / span * 100, w = Math.max(1.6, (en - s) / span * 100), o = mem(e.ownerId);
        return '<a class="blk' + (e.busy ? ' busy' : '') + (faded(e, m.id) ? ' pend' : '') + (e.all ? ' team' : '') + '" href="#/e/' + e.id + '" style="left:' + l + '%;width:' + w + '%;' + evStyle(e) + '" title="' + esc(evTime(e) + ' ' + evTitle(e)) + '">' + (invited(e, m.id) ? (ansOf(e)[m.id] === 'yes' ? '✅' : '⏳') : '') + (e.all ? rsvpMark(e, m.id) + '<img class="tlogo" src="icons/team-mark.png" alt="">' : '') + esc(e.busy ? 'Busy' : (e.all ? '' : T(e.type).emoji + ' ') + e.title) + '</a>';
      }).join('');
      var strips = allDay.slice(0, 2).map(function (e, i) {
        var o = mem(e.ownerId);
        return '<a class="adstrip' + (e.busy ? ' busy' : '') + (e.all ? ' team' : '') + (faded(e, m.id) ? ' pend' : '') + '" href="#/e/' + e.id + '" style="top:' + (2 + i * 15) + 'px;' + evStyle(e) + '">' + (invited(e, m.id) ? (ansOf(e)[m.id] === 'yes' ? '✅' : '⏳') : '') + (e.all ? rsvpMark(e, m.id) + '<img class="tlogo" src="icons/team-mark.png" alt="">' : '') + esc(e.busy ? 'Busy (all day)' : 'All day · ' + e.title) + '</a>';
      }).join('') + (allDay.length > 2 ? '<span class="admore">+' + (allDay.length - 2) + '</span>' : '');
      var ad = Math.min(2, allDay.length);
      return '<div class="tr' + (ad ? ' ad' + ad : '') + '"><div class="tn">' + avatar(m, 'xs') + '<span>' + esc(m.id === my ? 'Me' : shortName(m)) + '</span></div><div class="tl">' + strips + blocks + '</div></div>';
    }).join('');
    var hours = ''; for (var h = H0; h < H1; h += 2) hours += '<span style="left:' + ((h - H0) / (H1 - H0) * 100) + '%">' + ((h % 12) || 12) + (h < 12 ? 'a' : 'p') + '</span>';
    var nowLine = isToday && now > a + H0 * 3600e3 && now < a + H1 * 3600e3 ? '<i class="now" style="left:calc(var(--nw) + (100% - var(--nw)) * ' + ((now - a - H0 * 3600e3) / span).toFixed(4) + ')"></i>' : '';
    return '<div class="day-hols">' + holHtml(k, 'ag-hol') + '</div>' + (isToday ? '<p class="freenow"><b>Free now:</b> ' + (freeNow.length ? freeNow.map(function (m) { return esc(m.id === my ? 'Me' : shortName(m)); }).join(', ') : 'nobody') + ' <span class="muted">· busy: ' + busyNow.length + '</span></p>' : '') +
      '<div class="team"><div class="tr th"><div class="tn"></div><div class="tl hours">' + hours + '</div></div><div class="rows">' + rows + nowLine + '</div></div>' +
      '<p class="tiny muted">Grey = private (busy, no details). Tap a block to see it. Blank = free.</p>';
  }

  /* ---------- event detail ---------- */
  function birthdayScreen(id) {
    var mid = id.split('-')[1], m = mem(mid), parts = id.split('-'), when = parts[2] + '-' + m.bday;
    return topbar('Birthday', {back: '#/'}) + '<main><div class="card bday-card">' + avatar(m, 'xl') + '<h2>🎂 ' + esc(shortName(m)) + '’s birthday</h2><p>' + esc(dayLabel(when, true)) + '</p><p class="muted">Send your wishes! 🎉</p></div></main>' + tabs('cal');
  }
  function eventScreen(id) {
    if (/^bd-/.test(id)) return birthdayScreen(id);
    if (/^td-/.test(id)) {   // a to-do on the calendar: open it in To-do
      var tdx = todos().filter(function (x) { return x.id === id.slice(3); })[0];
      try { history.replaceState(null, '', '#/todo'); } catch (z) {}
      if (tdx) setTimeout(function () { todoSheet(tdx); }, 30);
      return todoScreen();
    }
    var e = events().filter(function (x) { return x.id === id; })[0];
    if (e && e.base) e = Object.assign({}, e, {id: e.base});   // a repeat: everything below acts on the real event
    if (!e) return topbar('Event', {back: '#/'}) + '<main><p class="empty">This event is not in the dates loaded, or it was deleted.</p></main>' + tabs('cal');
    var o = mem(e.ownerId), mine = e.ownerId === me().id, repNote = e.rep ? '<p class="tiny muted">🔁 Repeats ' + ({w: 'every week', m: 'every month', y: 'every year'})[e.rep] + (e.repEnd ? ' until ' + esc(dayLabel(e.repEnd)) : '') + '. Editing changes every repeat.' + (e.occ ? ' Done / Closed can only be marked on the first one.' : '') + '</p>' : '';
    if (e.busy) return topbar('Busy', {back: '#/'}) + '<main><div class="card evhead" style="' + evStyle(e) + '"><h2>🔒 Busy</h2><p>' + esc(dayLabel(dayKey(sMs(e)), true)) + '<br>' + esc(evTime(e)) + '</p><p>' + avatar(o, 'sm') + ' ' + esc(o.name) + '</p><p class="muted">This is private. Only ' + esc(shortName(o)) + ' can see the details.</p></div></main>' + tabs('cal');
    var thread = (S.data.msgs || []).filter(function (m) { return m.to === 'ev:' + e.id; });
    var cheers = thread.filter(function (m) { return m.kind === 'cheer'; }), comments = thread.filter(function (m) { return m.kind !== 'cheer' && m.kind !== 'rsvp'; });
    var iCheered = cheers.some(function (m) { return m.from === me().id; });
    var out = '';
    var jfLine = e.type === 'joinfield' ? '<p class="jf-who">🤝 Join field · ' + (e.jfKind === 'followup' ? '🔁 Follow-up' : '📊 Presentation') + '<br>Agent: <b>' + esc(shortName(mem(C.creditId(e)))) + '</b> (the numbers and closed cases count for them) · Leader' + ([e.ownerId].concat(e.with || []).filter(function (id) { return id !== C.creditId(e); }).length > 1 ? 's' : '') + ': ' + esc([e.ownerId].concat(e.with || []).filter(function (id) { return id !== C.creditId(e); }).map(function (id) { return shortName(mem(id)); }).join(', ') || '–') + '</p>' : '';
    if ((mine || C.creditId(e) === me().id) && !e.occ && isWork(e) && sMs(e) <= Date.now()) {
      out = '<div class="card"><h4>What happened?</h4>' + (e.type === 'joinfield' && C.creditId(e) !== me().id ? '<p class="tiny muted">This counts for ' + esc(shortName(mem(C.creditId(e)))) + ', not for you.</p>' : '') + '<div class="outs">' +
        '<button class="out' + (e.out === 'done' ? ' on' : '') + '" data-act="out" data-id="' + e.id + '" data-v="done">✓ Done</button>' +
        (C.PROSPECT[e.type] ? '<button class="out gold' + (e.out === 'closed' ? ' on' : '') + '" data-act="out" data-id="' + e.id + '" data-v="closed">💰 Closed</button>' : '') +
        '<button class="out grey' + (e.out === 'cancel' ? ' on' : '') + '" data-act="out" data-id="' + e.id + '" data-v="cancel">✕ Didn\'t happen</button></div>' +
        (e.type === 'present' && e.out !== 'done' && e.out !== 'closed' ? '<button class="btn postpone-btn" data-act="postpone" data-id="' + e.id + '">📅 Postpone to a new date</button>' : '') +
        (e.out === 'closed' ? caseList(e) + '<p class="muted">NOC: <b>' + (e.noc || 1) + ' case' + ((e.noc || 1) > 1 ? 's' : '') + '</b> · Total ANP: <b>' + (e.anp ? rm(e.anp) : 'not entered') + '</b> <button class="link" data-act="out" data-id="' + e.id + '" data-v="closed">edit</button></p>' : (C.PROSPECT[e.type] ? '<p class="tiny muted">Not sure yet? Tap ✓ Done now. If the client signs later, come back and tap 💰 Closed.</p>' : '')) +
        (e.type === 'approach' && (e.out === 'done') ? '<p class="muted">New friends approached: <b>' + (e.count || 1) + '</b> <button class="link" data-act="out" data-id="' + e.id + '" data-v="done">edit</button></p>' : '') +
        (e.out ? '<button class="link" data-act="out" data-id="' + e.id + '" data-v="">Undo</button>' : '') + '</div>' +
        (e.out === 'done' && C.salesKind(e) === 'present' && C.creditId(e) === me().id ? wowCard() : '');
    } else if (!mine && e.out) {
      out = (e.out === 'closed' ? caseList(e) : '') + '<p class="result">' + (e.out === 'closed' ? '💰 Closed ' + (e.noc || 1) + ' case' + ((e.noc || 1) > 1 ? 's' : '') + (e.anp ? ' · ANP ' + rm(e.anp) : '') : e.out === 'done' ? '✓ Done' : 'Didn\'t happen') + '</p>';
    }
    return topbar(esc(T(e.type).label), {back: '#/', right: mine ? '<button class="edit-top" data-act="edit" data-id="' + esc(id) + '">✏️ Edit</button>' : ''}) +
      '<main><div class="card evhead' + (e.all ? ' team' : '') + '" style="' + evStyle(e) + '"><h2>' + (e.all ? '<img class="tlogo" src="icons/team-mark.png" alt="">' + esc(e.title) : esc(T(e.type).emoji + ' ' + e.title)) + '</h2>' +
      '<p>' + esc(dayLabel(dayKey(sMs(e)), true)) + (e.allDay && e.end !== e.start ? ' → ' + esc(dayLabel(String(e.end).slice(0, 10), true)) : '') + '<br>' + esc(evTime(e)) + '</p>' +
      (e.place ? '<p>📍 ' + esc(e.place) + '</p>' : '') +
      '<p>' + avatar(o, 'sm') + ' ' + esc(o.name) + ((e.with || []).length ? ' <span class="muted">with</span> ' + e.with.map(function (id) { return avatar(mem(id), 'sm') + ' ' + esc(shortName(mem(id))); }).join(' ') : '') + '</p>' + jfLine +
      (e.notes ? '<p class="notes">' + esc(e.notes) + '</p>' : '') +
      (mine && e.source === 'voice' ? '<div class="card vnote">🎤 Added from your voice note. Is it right?<div class="row"><button class="btn primary tiny" data-act="vcheck" data-id="' + e.id + '">✓ Correct</button><button class="btn tiny" data-act="edit" data-id="' + e.id + '">✏️ Edit</button></div></div>' : '') + repNote + '<p class="muted tiny">' + (e.all ? '👥 Whole-team event: on everyone\'s calendar.' : e.vis === 'private' ? '🔒 Only ' + (mine ? 'you' : shortName(o)) + (e.with.length ? ' and the people tagged' : '') + ' can see this. Others see "Busy".' + (isWork(e) ? ' It still counts in the activity numbers.' : '') : '👥 The whole team can see this.') + (e.type === 'approach' ? ' · ' + (e.count || 1) + ' new friend(s)' : '') + '</p></div>' +
      '<div class="row dup-row"><button class="btn ghost" data-act="dup" data-id="' + esc(id) + '">📄 Duplicate</button><span class="tiny muted">Same details, then just change the date or time</span></div>' +
      out + (e.all ? attendCard(e) : (e.with || []).length ? inviteCard(e) : '') + custRow(e) +
      '<div class="cheers"><button class="cheer' + (iCheered ? ' on' : '') + '" data-act="cheer" data-id="' + e.id + '">👏 ' + (cheers.length || 'Cheer') + '</button><span class="muted tiny">' + esc(cheers.map(function (m) { return shortName(mem(m.from)); }).join(', ')) + '</span>' +
      '</div>' +
      '<section class="comments"><h4>Comments</h4><div data-live="comments">' + commentList(comments) + '</div>' +
      '<form class="composer" data-act="comment" data-id="' + e.id + '"><input name="t" maxlength="1000" placeholder="Write a comment…" autocomplete="off"><button class="btn primary">Send</button></form>' +
      '<p class="tiny muted">🔔 ' + esc(whoHears(e, comments)) + '</p></section></main>' + tabs('cal');
  }
  /* invitation: the invited person accepts / rejects; everyone on the event sees who answered */
  /* "See you …" reminder for an event with other people (invited or whole team), to paste in WhatsApp.
     Names = everyone on it except me and those who said they can't go. */
  /* Reminder for the CUSTOMER of an appointment, to paste in WhatsApp. Written for the customer: it never shows the event
     title or notes (those are the agent's own words, e.g. "Closing Amir education fund"), only when and where, in English
     and Chinese, signed with the agent's name. The agent picks the customer's chat in WhatsApp. */
  var CUST_TYPES = {approach: 1, open: 1, present: 1, followup: 1, close: 1, joinfield: 1, service: 1, crm: 1, recruit: 1};
  var ZH_DOW = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  function zhTime(ms) { var p = P(ms), h = p.h % 12 || 12; return (p.h < 12 ? '上午' : p.h < 18 ? '下午' : '晚上') + h + (p.mi ? ':' + pad(p.mi) : '点'); }
  function titleCase(s) { return String(s || '').toLowerCase().replace(/(^|\s)(\S)/g, function (x, a, b) { return a + b.toUpperCase(); }); }
  function custText(e) {
    var s = sMs(e), k = dayKey(s), p = P(keyMs(k)), days = Math.round((keyMs(k) - keyMs(dayKey(Date.now()))) / DAY);
    var en = (days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : WEEKDAY[p.w]) + ', ' + DOW[p.w] + ' ' + p.d + ' ' + MONTH[p.m].slice(0, 3) + (e.allDay ? '' : ' · ' + hm(s));
    var zh = (days === 0 ? '今天' : days === 1 ? '明天' : '') + '（' + (p.m + 1) + '月' + p.d + '日 ' + ZH_DOW[p.w] + '）' + (e.allDay ? '' : zhTime(s));
    var who = titleCase(me().name).split(' ').slice(0, 3).join(' ');
    return 'Hi 👋 Just a friendly reminder of our appointment:\n📅 ' + en + (e.place ? '\n📍 ' + e.place : '') + '\nSee you! 😊\n\n温馨提醒：我们' + zh + '见面' + (e.place ? '，地点：' + e.place : '') + '。到时见！\n\n— ' + who;
  }
  function custRow(e) {
    var t = e.type || e.t;
    if (!CUST_TYPES[t] || e.all || e.busy || e.out === 'cancel' || eMs(e) <= Date.now() || (e.ownerId !== me().id && C.creditId(e) !== me().id)) return '';
    return '<div class="card seeyou cust"><p class="wa-lbl">📲 Remind the customer</p><p class="tiny muted">Only the day, time and place go in it, in English and 中文. Your event title and notes stay private. Pick the customer’s chat in WhatsApp.</p><div class="row wa-row"><button class="btn wa primary" data-act="cr-send" data-id="' + e.id + '">🟢 Send</button><button class="btn wa" data-act="cr-copy" data-id="' + e.id + '">📋 Copy</button></div></div>';
  }
  function seeYouText(e) {
    var my = me().id, a = ansOf(e), s = sMs(e), k = dayKey(s), p = P(keyMs(k)), today = dayKey(Date.now());
    var days = Math.round((keyMs(k) - keyMs(today)) / DAY), dl = DOW[p.w] + ', ' + p.d + ' ' + MONTH[p.m].slice(0, 3);
    var when = days === 0 ? 'today' : days === 1 ? 'tomorrow (' + dl + ')' : days > 1 && days < 7 ? 'this ' + WEEKDAY[p.w] + ' (' + p.d + ' ' + MONTH[p.m].slice(0, 3) + ')' : 'on ' + dl;
    var names = e.all ? [] : [e.ownerId].concat(e.with || []).filter(function (id, i, arr) { return id !== my && arr.indexOf(id) === i && a[id] !== 'no' && mem(id).active !== false; }).map(function (id) { return shortName(mem(id)); });
    var hi = e.all ? 'Hi team' : names.length ? 'Hi ' + (names.length > 1 ? names.slice(0, -1).join(', ') + ' & ' + names[names.length - 1] : names[0]) : 'Hi';
    return hi + ' 👋\nSee you ' + when + (e.allDay ? '' : ' at ' + hm(s)) + ' for *' + e.title + '*' + (e.place ? '\n📍 ' + e.place : '');
  }
  function seeYouRow(e) {
    if (eMs(e) <= Date.now() || e.out === 'cancel' || e.busy) return '';
    return '<div class="seeyou"><p class="wa-lbl">👋 Reminder</p><p class="tiny muted">“' + esc(seeYouText(e).split('\n')[1].replace(/\*/g, '')) + '”</p><div class="row wa-row"><button class="btn wa primary" data-act="sy-send" data-id="' + e.id + '">🟢 Send</button><button class="btn wa" data-act="sy-copy" data-id="' + e.id + '">📋 Copy</button></div></div>';
  }
  function inviteCard(e) {
    var a = ansOf(e), my = me().id, mineInv = invited(e, my), open = eMs(e) > Date.now() && e.out !== 'cancel';
    var who = function (id) { var s = a[id] === 'yes' ? '✅' : a[id] === 'no' ? '❌' : '⏳'; return '<span class="who">' + s + ' ' + avatar(mem(id), 'xs') + esc(id === my ? 'Me' : shortName(mem(id))) + '</span>'; };
    var head = '';
    if (mineInv && open) head = a[my] === 'yes' ? '<p class="ok-t">✅ You accepted.</p><button class="link" data-act="invite" data-id="' + e.id + '" data-v="no">Can\'t make it after all? Reject</button>'
      : a[my] === 'no' ? '<p class="muted">❌ You rejected this. It is hidden from your calendar.</p><button class="link" data-act="invite" data-id="' + e.id + '" data-v="yes">Accept after all</button>'
      : inviteHero(e) + freeCheckHtml(e) + '<div class="outs"><button class="out" data-act="invite" data-id="' + e.id + '" data-v="yes">✅ Accept</button><button class="out grey" data-act="invite" data-id="' + e.id + '" data-v="no">❌ Reject</button></div>';
    return '<div class="card attend' + (mineInv && open && !a[my] ? ' invcard' : '') + '"><h4>Invited</h4>' + head + '<div class="alist">' + (e.with || []).map(who).join('') + '</div>' + (a[my] !== 'no' ? seeYouRow(e) : '') + '<p class="tiny muted">✅ accepted · ⏳ not answered yet · ❌ rejected. Everyone still on the event can comment and gets comment pop-ups.</p></div>';
  }
  function upcomingTeam() { var now = Date.now(); return events().filter(function (e) { return e.all && eMs(e) > now && e.out !== 'cancel'; }).sort(function (x, y) { return sMs(x) - sMs(y); }); }
  function teamToAnswer() { var my = me().id; return upcomingTeam().filter(function (e) { return e.ownerId !== my && !ansOf(e)[my]; }).length; }
  /* ---------- Best time for a team activity (leaders): who is free, from everyone's calendars + their usual weekly pattern ---------- */
  var BT_DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  function bestTimeScreen() {
    var head = topbar('Best time for the team', {back: '#/teamevents'}) + '<main class="besttime">';
    if (!isLeader()) return head + '<p class="empty">For leaders.</p></main>' + tabs('cal');
    var t0 = dayKey(Date.now()), o = S.btOpt || (S.btOpt = {dur: 120, when: 'evening', from: t0, to: addDays(t0, 27), who: 'all', ids: []});
    o.ids = (o.ids || []).filter(function (id) { return mem(id).active !== false && members().some(function (m) { return m.id === id; }); });
    var pick = o.who === 'pick', key = o.dur + '|' + o.when + '|' + o.from + '|' + o.to + '|' + (pick ? o.ids.slice().sort().join('.') : 'all');
    var people = members().filter(function (m) { return m.active !== false; }).sort(function (x, y) { return (x.id === me().id ? -1 : y.id === me().id ? 1 : 0) || String(x.name).localeCompare(String(y.name)); });
    var whoHtml = '<p class="tiny muted">Who</p><div class="seg small"><button class="' + (!pick ? 'on' : '') + '" data-act="btwhoall">👥 Everyone</button><button class="' + (pick ? 'on' : '') + '" data-act="btwhopick">✅ Choose people</button></div>' +
      (pick ? '<div class="bt-people">' + people.map(function (m) { var on = o.ids.indexOf(m.id) >= 0; return '<button class="bt-person' + (on ? ' on' : '') + '" data-act="btwho" data-id="' + m.id + '">' + avatar(m, 'xs') + ' ' + esc(m.id === me().id ? 'Me' : shortName(m)) + (on ? ' ✓' : '') + '</button>'; }).join('') + '</div>' +
        '<p class="tiny muted">' + (o.ids.length ? o.ids.length + ' chosen. ' : 'Tap the people to include. ') + '<button class="link" data-act="btwhonone">Clear</button></p>' : '');
    var seg = function (name, list) { return '<div class="seg small">' + list.map(function (x) { return '<button class="' + (String(o[name]) === String(x[0]) ? 'on' : '') + '" data-act="btopt" data-k="' + name + '" data-v="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>'; };
    var html = head + '<div class="card">' + whoHtml + '<p class="tiny muted">How long</p>' + seg('dur', [[60, '1 h'], [90, '1.5 h'], [120, '2 h'], [180, '3 h']]) +
      '<p class="tiny muted">When</p>' + seg('when', [['evening', 'Weekday nights'], ['weekend', 'Weekends'], ['day', 'Daytime'], ['any', 'Any time']]) +
      '<p class="tiny muted">Dates</p><div class="two"><label>From<input type="date" data-act="btdate" data-k="from" min="' + t0 + '" value="' + o.from + '"></label><label>To<input type="date" data-act="btdate" data-k="to" min="' + o.from + '" value="' + o.to + '"></label></div>' +
      '<div class="row wrap quick">' + [[13, '2 weeks'], [27, '4 weeks'], [55, '8 weeks']].map(function (q) { return '<button class="btn tiny ghost" data-act="btquick" data-n="' + q[0] + '">Next ' + q[1] + '</button>'; }).join('') + '</div></div>';
    var r = S.bt && S.bt.key === key && Date.now() - S.bt.at < 120e3 ? S.bt.v : null;
    if (pick && !o.ids.length) return html + '<p class="empty">Choose at least one person above.</p></main>' + tabs('cal');
    if (!r) {
      if (!S.btBusy) { S.btBusy = 1; api('besttime', {dur: o.dur, when: o.when, from: o.from, to: o.to, ids: pick ? o.ids : undefined}).then(function (j) { S.btBusy = 0; S.bt = {key: key, at: Date.now(), v: j}; render(); }, function (e) { S.btBusy = 0; toast(errText(e), 'bad'); }); }
      return html + '<p class="empty">Checking everyone’s calendar…</p></main>' + tabs('cal');
    }
    if (!r.of) return html + '<p class="empty">Not enough calendar data yet: people need at least 5 appointments in the last 8 weeks to be counted.</p></main>' + tabs('cal');
    if (r.picked) {   // when ALL the chosen people are free (worked out from everyone's calendar, automatically)
      var cm = r.common || [], dh = function (m) { return m >= 60 ? (m / 60) + ' h' : m + ' min'; };
      html += '<h4 class="sub">🤝 Common free time · all ' + r.of + ' free</h4><div class="card common">' + (cm.length ? cm.slice(0, 15).map(function (w, i) {
        var st = Date.parse(w.start), en = Date.parse(w.end);
        return '<button class="cm-row' + (i === 0 ? ' first' : '') + '" data-act="btset" data-s="' + w.start + '" data-e="' + new Date(st + r.dur * 60e3).toISOString() + '">' +
          '<span class="d">' + (i === 0 ? '⭐ ' : '') + esc(dayLabel(w.day)) + (w.hol.length ? '<small class="hol-t">' + esc(w.hol[0]) + '</small>' : '') + '</span>' +
          '<span class="t">' + hm(st) + ' – ' + hm(en) + '<small>' + dh(w.mins) + ' free together' + (w.usual.length ? ' · 🕑 usually busy: ' + esc(w.usual.join(', ')) : '') + '</small></span><b>✅ ' + r.of + '/' + r.of + '</b></button>';
      }).join('') + '<p class="tiny muted">Every time on these dates when all ' + r.of + ' have nothing booked (at least ' + dh(r.dur) + '). Tap one to set it and invite them.</p>'
        : '<p class="empty small">No time when all ' + r.of + ' are free together. See the closest options below, or try other dates or a shorter time.</p>') + '</div>';
    }
    var ranks = r.byDay.slice().sort(function (x, y) { return y.expected - x.expected || y.free - x.free; }).slice(0, 3).map(function (x) { return x.day; });
    html += '<h4 class="sub">Every day: ' + esc(dayLabel(r.from)) + ' – ' + esc(dayLabel(r.to)) + '</h4><div class="card days">' + (r.byDay.length ? r.byDay.map(function (x) {
      var pc = Math.round(x.free / r.of * 100), top = ranks.indexOf(x.day) >= 0, st = Date.parse(x.start);
      return '<button class="bday-row' + (top ? ' top3' : '') + '" data-act="btset" data-s="' + x.start + '" data-e="' + x.end + '"><span class="d">' + (top ? '⭐ ' : '') + esc(dayLabel(x.day)) + (x.hol.length ? '<small class="hol-t">' + esc(x.hol[0]) + '</small>' : '') + '</span><span class="t">' + hm(st) + '</span>' +
        '<span class="bar"><i style="width:' + pc + '%;background:' + (pc >= 80 ? '#22A049' : pc >= 60 ? '#F2C200' : '#E5484D') + '"></i></span><b>' + x.free + '/' + r.of + '</b></button>';
    }).join('') : '<p class="empty small">No time fits on these dates. Try another time of day.</p>') + '<p class="tiny muted">Best time of each day and how many are free. ⭐ = top 3 dates. Tap a day to set the team activity.</p></div>';
    html += '<h4 class="sub">Best times in detail</h4>' + (r.slots.length ? r.slots.map(function (x, i) {
      var st = Date.parse(x.start), pc = Math.round(x.free / r.of * 100);
      return '<div class="card bt' + (i === 0 ? ' best' : '') + '"><div class="row between"><div><b>' + (i === 0 ? '⭐ ' : '') + esc(dayLabel(x.day, true)) + '</b><br><span class="bt-time">' + hm(st) + ' – ' + hm(Date.parse(x.end)) + '</span>' + (x.hol.length ? '<br><small class="hol-t">' + esc(x.hol.join(' · ')) + '</small>' : '') + '</div>' +
        '<div class="bt-count"><b>' + x.free + '</b>/' + r.of + '<small>free</small></div></div>' +
        '<div class="gbar"><i style="width:' + pc + '%"></i></div>' +
        '<p class="tiny">' + (x.busy.length ? '📅 Booked: ' + esc(x.busy.join(', ')) : '✅ Nobody has anything booked') + (x.usual.length ? '<br>🕑 Usually busy then: ' + esc(x.usual.join(', ')) : '') + '</p>' +
        '<button class="btn primary" data-act="btset" data-s="' + x.start + '" data-e="' + x.end + '">' + (r.picked ? '📅 Set it here and invite them' : '📣 Set team activity here') + '</button></div>';
    }).join('') : '<p class="empty">No free slot found. Try another time of day or a longer look-ahead.</p>');
    html += '<h4 class="sub">Usual free time (last 8 weeks)</h4><div class="card"><table class="heat"><thead><tr><th></th>' + r.blocks.map(function (b) { return '<th>' + esc(b.replace(' ', '<br>')).replace('&lt;br&gt;', '<br>') + '</th>'; }).join('') + '</tr></thead><tbody>' +
      r.heat.map(function (row) { return '<tr><th>' + BT_DAY[row.wd] + '</th>' + row.cells.map(function (v) { return '<td style="background:rgba(34,160,73,' + (v == null ? 0 : (v / 100 * 0.85).toFixed(2)) + ');color:' + (v >= 60 ? '#fff' : 'inherit') + '">' + (v == null ? '' : v + '%') + '</td>'; }).join('') + '</tr>'; }).join('') +
      '</tbody></table><p class="tiny muted">Greener = more people are usually free then.</p></div>' +
      '<p class="tiny muted">Counts ' + r.of + (r.picked ? ' chosen' : '') + ' people, using their appointments in the coming weeks (private ones count as busy, details stay hidden) and their usual weekly pattern. ' + (r.notCounted.length ? 'Not counted because they hardly use the calendar yet: ' + esc(r.notCounted.join(', ')) + '.' : '') + '</p></main>';
    return html + tabs('cal');
  }
  function teamEventsScreen() {
    var list = upcomingTeam(), my = me().id;
    return topbar('Team events', {back: '#/'}) + '<main>' + (isLeader() ? '<a class="btn primary big" href="#/besttime">🔎 Find the time most people are free</a>' : '') + '<p class="tiny muted">Every upcoming whole-team event, next 3 months. Tap Going or Can\'t go any time; tap your answer again to clear it.</p>' + (list.length ? list.map(function (e) {
      var at = attendOf(e), mine = myAnswer(e), own = e.ownerId === my;
      return '<div class="card tev"><a class="tev-head" href="#/e/' + e.id + '"><img class="tlogo" src="icons/team-mark.png" alt=""><b>' + esc(e.title) + '</b><small>' + esc(dayLabel(dayKey(sMs(e)), true)) + ' · ' + esc(evTime(e)) + (e.place ? ' · 📍 ' + esc(e.place) : '') + '</small><small>by ' + esc(shortName(mem(e.ownerId))) + ' · ✅ ' + at.yes.length + ' going · ❌ ' + at.no.length + ' can\'t · ⏳ ' + at.none.length + ' no reply</small></a>' +
        '<div class="outs"><button class="out' + (mine === 'yes' ? ' on' : '') + '" data-act="rsvp" data-id="' + e.id + '" data-v="' + (mine === 'yes' ? '' : 'yes') + '">✅ Going</button><button class="out grey' + (mine === 'no' ? ' on' : '') + '" data-act="rsvp" data-id="' + e.id + '" data-v="' + (mine === 'no' ? '' : 'no') + '">❌ Can\'t go</button></div>' +
        (!mine && !own ? '<p class="tiny warn-t">You haven\'t answered yet.</p>' : own && !mine ? '<p class="tiny muted">You created this one.</p>' : '') + '<p>' + '<div class="row wrap wa-row"><button class="btn wa primary" data-act="wa-send" data-id="' + e.id + '">🟢 Send to WhatsApp</button><button class="btn wa" data-act="wa-team" data-id="' + e.id + '">📋 Copy</button></div>' + '</p></div>';
    }).join('') : '<p class="empty">No upcoming team events.</p>') + '</main>' + tabs('cal');
  }
  /* ---------- To-do: Urgent & important / Urgent, not important / Important, not urgent / Not urgent, not important ---------- */
  var QUAD = [['1', '🔴', 'Urgent & important', 'Do it now'], ['2', '🟠', 'Urgent, not important', 'Quick / delegate'], ['3', '🔵', 'Important, not urgent', 'Plan a time'], ['4', '⚪', 'Not urgent, not important', 'Later or drop']];
  function todos() { return (S.data && S.data.todos) || []; }
  function todoDue() { var t = dayKey(Date.now()); return todos().filter(function (x) { return !isNote(x) && !tdDone(x) && (x.daily ? repDue(x, t) : x.due && x.due <= t); }).length; }
  function repDue(x, t) { var c = Date.parse(x.created); return C.repLast(x.daily, t) >= (c ? dayKey(c) : ''); }   // a weekly / monthly one starts counting from its first day after it was made
  var WD = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  function ordn(n) { return n + (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'); }
  function repText(r) { r = C.repNorm(r); return r === '1' ? 'Daily' : r.charAt(0) === 'w' ? 'Every ' + WD[+r.slice(1)] : r ? 'Monthly · ' + (r === 'm31' ? 'last day' : ordn(+r.slice(1))) : ''; }
  function repWord(r) { r = C.repNorm(r); return r === '1' ? 'today' : r.charAt(0) === 'w' ? 'this week' : 'this month'; }
  function isNote(x) { return x.kind === 'note'; }
  function tdDone(x) { return x.daily ? C.repDone(x, dayKey(Date.now())) : !!x.done; }   // a repeat is done until it comes back
  function tdWhen(x, t) { return x.daily ? '🔁 ' + repText(x.daily) + (x.at ? ' ' + x.at : '') : x.due ? (x.due === t ? 'Today' : dayLabel(x.due)) + (x.at ? ' ' + x.at : '') + (x.noCal ? ' · list only' : '') : ''; }
  function todoScreen() {
    var tab = S.todoTab === 'notes' ? 'notes' : 'todo', t = dayKey(Date.now()), all = todos();
    var html = topbar('To-do') + '<main class="todo"><div class="seg"><button class="' + (tab === 'todo' ? 'on' : '') + '" data-act="todotab" data-v="todo">✅ To-do</button><button class="' + (tab === 'notes' ? 'on' : '') + '" data-act="todotab" data-v="notes">📝 Notes</button></div>';
    if (tab === 'notes') {
      var notes = all.filter(isNote).sort(function (x, y) { return String(y.updated || y.created).localeCompare(String(x.updated || x.created)); });
      return html + '<div class="note-add"><button class="btn primary" data-act="note-new">＋ New note</button><button class="btn mic-hold" data-act="noop" data-kind="note" aria-label="Hold to record a note">🎤 Hold to talk</button></div>' +
        '<p class="tiny muted">Hold 🎤 and speak, then let go: what you say is written down and saved as a note. Tap a note to edit it. Notes are private.</p>' +
        voicePending(function (v) { return v.to && v.to.kind === 'note'; }).map(function (v) { return '<div class="card note pend"><span class="mini-spin"></span> ' + pendRow(v) + '</div>'; }).join('') +
        (notes.length ? notes.map(function (x) {
          var when = Date.parse(x.updated || x.created);
          return '<button class="card note" data-act="note-edit" data-id="' + x.id + '"><span class="nt">' + (x.src === 'voice' ? '🎤 ' : '') + esc(String(x.text).slice(0, 400)) + (String(x.text).length > 400 ? '…' : '') + '</span><small>' + (when ? esc(dayLabel(dayKey(when))) + ' ' + hm(when) : '') + '</small></button>';
        }).join('') : '<p class="empty">No notes yet.</p>') + '</main>' + tabs('todo');
    }
    var weekAgo = Date.now() - 7 * DAY, todo = all.filter(function (x) { return !isNote(x); });
    var older = todo.filter(function (x) { return !x.daily && x.done && Date.parse(x.done) < weekAgo; }).length;
    var list = todo.filter(function (x) { return x.daily || !x.done || S.showDone || Date.parse(x.done) >= weekAgo; });
    html += '<p class="tiny muted">Tap a box to add a to-do there, or hold its 🎤 and speak (say the day and time, e.g. “tomorrow 3pm call Ali”). To-dos with a date show on your calendar; with a time you also get a pop-up. Tick when done, then ✕ to delete. 🔁 Repeats (daily, weekly or monthly) come back by themselves.</p><div class="quads">' + QUAD.map(function (q) {
      var items = list.filter(function (x) { return x.q === q[0]; }).sort(function (x, y) { return (tdDone(x) ? 1 : 0) - (tdDone(y) ? 1 : 0) || (y.daily ? 1 : 0) - (x.daily ? 1 : 0) || String(x.due || '9').localeCompare(String(y.due || '9')) || String(x.created).localeCompare(String(y.created)); });
      return '<section class="quad q' + q[0] + '" data-act="todo-new" data-q="' + q[0] + '"><div class="qhead"><h4>' + q[1] + ' ' + q[2] + '<small>' + q[3] + '</small></h4><button class="mic-hold qmic" data-act="noop" data-kind="todo" data-q="' + q[0] + '" aria-label="Hold to record a to-do in ' + q[2] + '">🎤</button></div>' +
        items.map(function (x) {
          var dn = tdDone(x), late = !dn && !x.daily && x.due && x.due < t, wn = tdWhen(x, t);
          return '<div class="td' + (dn ? ' done' : '') + (x.daily ? ' daily' : '') + '"><button class="tick-btn" data-act="todotick" data-id="' + x.id + '" aria-label="Done">' + (dn ? '✅' : '⬜') + '</button><button class="tt" data-act="todo-edit" data-id="' + x.id + '">' + (x.src === 'voice' ? '🎤 ' : '') + esc(x.text) + (x.notes ? ' <i class="hasnote">📝</i>' : '') + (wn ? '<small class="' + (late ? 'late' : '') + '">' + esc(wn) + '</small>' : '') + '</button>' +
            (dn ? '<button class="td-x" data-act="todo-x" data-id="' + x.id + '" aria-label="Delete">✕</button>' : '') + '</div>';
        }).join('') + voicePending(function (v) { return v.to && v.to.kind !== 'note' && String(v.to.q || '1') === q[0]; }).map(function (v) { return '<div class="td pend"><span class="mini-spin"></span><span class="tt">' + pendRow(v) + '</span></div>'; }).join('') + '<div class="qadd">＋ Tap to add</div></section>';
    }).join('') + '</div>' + (older || S.showDone ? '<p class="center"><button class="link" data-act="todoshowdone">' + (S.showDone ? 'Hide older finished ones' : 'Show older finished ones (' + older + ')') + '</button></p>' : '') + '</main>';
    return html + tabs('todo');
  }
  function todoSheet(x, q) {
    var isNew = !x, today = dayKey(Date.now()); x = x || {q: q || '1', text: '', notes: '', due: '', at: '', daily: ''};
    // When: no date / a date (time optional) / every day. A new to-do starts with the agent's last choice.
    var mode = isNew ? LS.get('todoWhen', 'date') : x.daily ? 'repeat' : x.due ? 'date' : 'none'; if (mode === 'daily') mode = 'repeat';
    var rep = C.repNorm(x.daily) || (isNew ? LS.get('todoRep', '1') : '1'), now0 = P(Date.now()), rk = rep.charAt(0) === 'w' ? 'w' : rep.charAt(0) === 'm' ? 'm' : 'd';
    var rw = rk === 'w' ? +rep.slice(1) : (new Date(Date.now() + H8).getUTCDay() + 6) % 7 + 1, rm = rk === 'm' ? +rep.slice(1) : Math.min(now0.d, 31);
    if (isNew && mode === 'date') x.due = today;
    var timeOn = !!x.at, onCal = isNew ? LS.get('todoOnCal', true) !== false : !x.noCal;
    modal('<form id="todoform" data-id="' + esc(x.id || '') + '"><div class="row between"><h3>' + (isNew ? 'New to-do' : 'Edit to-do') + '</h3><button type="button" class="icon-btn" data-act="close-modal" aria-label="Close">✕</button></div>' +
      '<label>What to do<input name="t" maxlength="300" autocomplete="off" value="' + esc(x.text) + '"></label>' +
      '<label>Details (optional)<textarea name="n" rows="3" maxlength="2000" placeholder="Anything to remember">' + esc(x.notes || '') + '</textarea></label>' +
      '<p class="lbl">Box</p><div class="qpick4">' + QUAD.map(function (o) { return '<label class="qopt q' + o[0] + '"><input type="radio" name="q" value="' + o[0] + '"' + (String(x.q) === o[0] ? ' checked' : '') + '><span>' + o[1] + ' ' + o[2] + '</span></label>'; }).join('') + '</div>' +
      '<p class="lbl">When</p><input type="hidden" name="mode" value="' + mode + '"><div class="seg when-seg">' +
        [['none', '🚫 No date'], ['date', '📅 Date'], ['repeat', '🔁 Repeat']].map(function (o) { return '<button type="button" data-when="' + o[0] + '" class="' + (mode === o[0] ? 'on' : '') + '">' + o[1] + '</button>'; }).join('') + '</div>' +
      '<p class="tiny muted when-help"></p>' +
      '<div class="when-box">' +
        '<div class="rep-box"><input type="hidden" name="rk" value="' + rk + '"><div class="seg rep-seg">' + [['d', 'Every day'], ['w', 'Every week'], ['m', 'Every month']].map(function (o) { return '<button type="button" data-rk="' + o[0] + '">' + o[1] + '</button>'; }).join('') + '</div>' +
          '<input type="hidden" name="rw" value="' + rw + '"><div class="rep-days">' + WD.slice(1).map(function (w, i) { return '<button type="button" data-rw="' + (i + 1) + '">' + w + '</button>'; }).join('') + '</div>' +
          '<label class="rep-mday">Day of the month<select name="rm">' + Array.apply(null, Array(31)).map(function (z, i) { return '<option value="' + (i + 1) + '"' + (i + 1 === rm ? ' selected' : '') + '>' + (i === 30 ? '31st / last day of the month' : ordn(i + 1)) + '</option>'; }).join('') + '</select></label></div>' +
        '<label class="td-date">Date<input type="date" name="due" value="' + esc(x.due || today) + '"></label>' +
        '<label class="chk time-chk cal-chk"><input type="checkbox" name="oncal"' + (onCal ? ' checked' : '') + '><span>🗓️ Show on my calendar<small>Off = keep it in the to-do list only</small></span></label>' +
        '<label class="chk time-chk"><input type="checkbox" name="timeon"' + (timeOn ? ' checked' : '') + '><span>⏰ Set a time (pop-up reminder)</span></label>' +
        '<label class="td-time">Time<input type="time" name="at" value="' + esc(x.at || '') + '"></label>' +
      '</div>' +
      '<div class="row sheet-btns"><button class="btn primary big">Save</button>' + (isNew ? '' : '<button type="button" class="btn danger" data-act="todo-del" data-id="' + esc(x.id) + '">🗑️ Delete</button>') + '</div></form>',
      function (sh) {
        var f = sh.querySelector('#todoform'), HELP = {none: 'Stays in your to-do list only. No date, no reminder.', date: 'Due on that day. Choose whether it also shows on your calendar; add a time to get a pop-up.', repeat: 'Comes back by itself, ready to tick again. Add a time for a pop-up on that day.'};
        var paint = function () {
          var m = f.mode.value;
          Array.prototype.forEach.call(sh.querySelectorAll('[data-when]'), function (b) { b.classList.toggle('on', b.dataset.when === m); });
          sh.querySelector('.when-help').textContent = HELP[m];
          sh.querySelector('.when-box').style.display = m === 'none' ? 'none' : '';
          sh.querySelector('.td-date').style.display = sh.querySelector('.cal-chk').style.display = m === 'date' ? '' : 'none';
          sh.querySelector('.td-time').style.display = f.timeon.checked ? '' : 'none';
          var k = f.rk.value; sh.querySelector('.rep-box').style.display = m === 'repeat' ? '' : 'none';
          Array.prototype.forEach.call(sh.querySelectorAll('[data-rk]'), function (b) { b.classList.toggle('on', b.dataset.rk === k); });
          Array.prototype.forEach.call(sh.querySelectorAll('[data-rw]'), function (b) { b.classList.toggle('on', b.dataset.rw === f.rw.value); });
          sh.querySelector('.rep-days').style.display = k === 'w' ? '' : 'none'; sh.querySelector('.rep-mday').style.display = k === 'm' ? '' : 'none';
        };
        Array.prototype.forEach.call(sh.querySelectorAll('[data-rk]'), function (b) { b.onclick = function () { f.rk.value = b.dataset.rk; paint(); }; });
        Array.prototype.forEach.call(sh.querySelectorAll('[data-rw]'), function (b) { b.onclick = function () { f.rw.value = b.dataset.rw; paint(); }; });
        Array.prototype.forEach.call(sh.querySelectorAll('[data-when]'), function (b) { b.onclick = function () { f.mode.value = b.dataset.when; if (b.dataset.when === 'date' && !f.due.value) f.due.value = today; paint(); }; });
        f.timeon.onchange = function () { if (f.timeon.checked && !f.at.value) f.at.value = pad(Math.min(23, new Date().getHours() + 1)) + ':00'; paint(); };
        paint();
        if (isNew) setTimeout(function () { var i = sh.querySelector('[name=t]'); if (i) i.focus(); }, 60);
      });
  }
  function noteSheet(x) {
    var isNew = !x; x = x || {text: ''};
    modal('<form id="noteform" data-id="' + esc(x.id || '') + '"><div class="row between"><h3>' + (isNew ? 'New note' : 'Edit note') + '</h3><button type="button" class="icon-btn" data-act="close-modal" aria-label="Close">✕</button></div>' +
      '<textarea name="t" rows="10" maxlength="5000" placeholder="Write your note…">' + esc(x.text) + '</textarea>' +
      '<div class="row sheet-btns"><button class="btn primary big">Save</button>' + (isNew ? '' : '<button type="button" class="btn danger" data-act="todo-del" data-id="' + esc(x.id) + '">🗑️ Delete</button>') + '</div></form>',
      function (sh) { if (isNew) setTimeout(function () { var i = sh.querySelector('[name=t]'); if (i) i.focus(); }, 60); });
  }
  function invitesScreen() {
    var list = myInvites();
    return topbar('Invitations', {back: '#/'}) + '<main>' + (list.length ? list.map(function (e) {
      var o = mem(e.ownerId);
      return '<div class="card cf invcard" style="' + evStyle(e) + '"><a href="#/e/' + e.id + '">' + inviteHero(e) + '</a>' + freeCheckHtml(e) + '<div class="outs"><button class="out" data-act="invite" data-id="' + e.id + '" data-v="yes">✅ Accept</button><button class="out grey" data-act="invite" data-id="' + e.id + '" data-v="no">❌ Reject</button></div></div>';
    }).join('') : '<p class="empty">No invitations waiting. 👍</p>') + '</main>' + tabs('cal');
  }
  /* whole-team event: Going / Can't go / No reply, with names */
  function attendOf(e) { var a = ansOf(e), o = {yes: [], no: [], none: []}; members().forEach(function (m) { if (m.active === false) return; o[a[m.id] === 'yes' ? 'yes' : a[m.id] === 'no' ? 'no' : 'none'].push(m.id); }); return o; }
  function myAnswer(e) { var at = attendOf(e), my = me().id; return at.yes.indexOf(my) >= 0 ? 'yes' : at.no.indexOf(my) >= 0 ? 'no' : ''; }
  /* WhatsApp message with the event details and who is going (short names, no client details) */
  /* ---------- WhatsApp messages: one tidy style (bold heading, dividers, one item per line, names in rows) ---------- */
  var WA_LINE = '━━━━━━━━━━━━━━━';
  function waName(m) { return String((m && m.name) || shortName(m)).replace(/\s+/g, ' ').trim(); }   // full name, as the person signed in
  function waNames(ids) {   // one full name per line, A to Z, numbered
    return ids.map(function (id) { return waName(mem(id)); }).sort(function (x, y) { return x.localeCompare(y); }).map(function (n, i) { return (i + 1) + '. ' + n; });
  }
  function waDate(k) {   // Fri, 8 Jan 2027 (year only when it is not this year)
    var p = P(keyMs(k)), y = P(Date.now()).y;
    return DOW[p.w] + ', ' + p.d + ' ' + MON[p.m] + (p.y !== y ? ' ' + p.y : '');
  }
  function waMoney(v) { return 'RM' + money(Math.round(+v * 100) / 100); }
  function teamShareText(e) {
    var at = attendOf(e), link = (CFG.appUrl || (location.origin + location.pathname)) + '#/e/' + e.id;
    var L = ['📣 *REDEFINE TEAM EVENT*', WA_LINE, '🎯 *' + e.title + '*', '',
      '🗓️ *Date:* ' + waDate(dayKey(sMs(e))), '⏰ *Time:* ' + evTime(e)];
    if (e.place) L.push('📍 *Venue:* ' + e.place);
    if (e.notes) L.push('', '📝 ' + String(e.notes).trim().replace(/\n{2,}/g, '\n'));
    L.push(WA_LINE, '👥 *ATTENDANCE*  ✅ ' + at.yes.length + '  ·  ❌ ' + at.no.length + '  ·  ⏳ ' + at.none.length);
    var group = function (icon, title, ids) { if (!ids.length) return; L.push('', icon + ' *' + title + ' (' + ids.length + ')*'); waNames(ids).forEach(function (r) { L.push(r); }); };
    group('✅', 'Going', at.yes); group('❌', 'Can\'t go', at.no); group('⏳', 'Waiting for reply', at.none);
    L.push(WA_LINE, '🙏 Please reply *Going* or *Can\'t go* here:', '👉 ' + link);
    return L.join('\n');
  }
  /* Open WhatsApp with the message typed in; the person picks the group and taps send (WhatsApp does not let apps post by themselves). */
  function waSend(text) { var u = 'https://wa.me/?text=' + encodeURIComponent(text); var w = window.open(u, '_blank'); if (!w) location.href = u; }
  function askWhatsApp(e) {
    modal('<h3>📣 Tell the team on WhatsApp?</h3><p class="muted">Send the event to your team group so everyone sees it and answers Going / Can’t go.</p><pre class="closelist">' + esc(teamShareText(e)) + '</pre>' +
      '<div class="row end wrap"><button class="btn ghost" data-act="close-modal">Not now</button><button class="btn" data-act="wa-team" data-id="' + e.id + '">📋 Copy</button><button class="btn wa primary" data-act="wa-send" data-id="' + e.id + '">🟢 Send to WhatsApp</button></div>');
  }
  /* Copy the message so it can be pasted straight into the WhatsApp group (works on iPhone, Android and PC). */
  function copyText(text) {
    var done = function () { toast('📋 Copied! Open the WhatsApp chat or group and paste.', 'good'); };
    var fallback = function () {
      var t = document.createElement('textarea'); t.value = text; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0'; document.body.appendChild(t);
      t.select(); t.setSelectionRange(0, text.length); var ok = false; try { ok = document.execCommand('copy'); } catch (x) {} t.remove();
      if (ok) return done();
      modal('<h3>Copy this message</h3><p class="tiny muted">Press and hold → Select all → Copy, then paste in WhatsApp.</p><textarea rows="12" style="width:100%">' + esc(text) + '</textarea><div class="row end"><button class="btn" data-act="close-modal">Done</button></div>');
    };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, fallback); else fallback();
  }
  function attendCard(e) {
    var at = attendOf(e), mine = myAnswer(e), open = eMs(e) > Date.now() && e.out !== 'cancel';
    var names = function (ids) { return ids.length ? ids.map(function (id) { return '<span class="who">' + avatar(mem(id), 'xs') + esc(id === me().id ? 'Me' : shortName(mem(id))) + '</span>'; }).join('') : '<span class="muted tiny">nobody</span>'; };
    return '<div class="card attend"><h4>Attendance</h4>' +
      (open && !mine && e.ownerId !== me().id ? '<div class="invcard">' + inviteHero(e, true) + freeCheckHtml(e) + '</div>' : '') +
      (open ? '<div class="outs"><button class="out' + (mine === 'yes' ? ' on' : '') + '" data-act="rsvp" data-id="' + e.id + '" data-v="' + (mine === 'yes' ? '' : 'yes') + '">✅ Going</button><button class="out grey' + (mine === 'no' ? ' on' : '') + '" data-act="rsvp" data-id="' + e.id + '" data-v="' + (mine === 'no' ? '' : 'no') + '">❌ Can\'t go</button></div>' + (!mine ? '<p class="tiny warn-t">You haven\'t answered yet.</p>' : '') : '') +
      '<div class="alist"><b>✅ Going (' + at.yes.length + ')</b>' + names(at.yes) + '</div>' +
      '<div class="alist"><b>❌ Can\'t go (' + at.no.length + ')</b>' + names(at.no) + '</div>' +
      '<div class="alist"><b>⏳ No reply (' + at.none.length + ')</b>' + names(at.none) + '</div>' +
      '<p class="tiny muted">🔔 Everyone gets a pop-up 1 hour before.</p>' + seeYouRow(e) + '<p class="wa-lbl">📣 Event + who is going</p><div class="row wa-row"><button class="btn wa primary" data-act="wa-send" data-id="' + e.id + '">🟢 Send to WhatsApp</button><button class="btn wa" data-act="wa-team" data-id="' + e.id + '">📋 Copy</button></div>' + '</div>';
  }
  /* tells the writer exactly who will get the pop-up */
  function whoHears(e, comments) {
    var ids = C.commentTargets(e, comments, me().id, members());
    if (e.all) return 'Everyone in REDEFINE gets a pop-up for comments here.';
    if (!ids.length) return 'Nobody else gets a pop-up yet (no one has commented).';
    return 'Only ' + ids.map(function (id) { return shortName(mem(id)); }).join(', ') + ' will get a pop-up.';
  }
  function caseList(e) {
    if (!e.cases || !e.cases.length) return '';
    return '<table class="cases"><thead><tr><th class="l">Plan</th><th>Mode</th><th>ANP</th></tr></thead><tbody>' + e.cases.map(function (c) { return '<tr><td class="l">' + esc(c.plan) + '</td><td>' + esc(c.mode) + '</td><td>' + (c.anp === '' ? '<span class="warn-t">–</span>' : rm(c.anp)) + '</td></tr>'; }).join('') + '</tbody></table>';
  }
  function commentList(list) {
    return list.length ? list.map(function (m) { var w = mem(m.from); return '<div class="cmt' + (m.from === me().id ? ' mine' : '') + '" data-mid="' + m.id + '">' + avatar(w, 'sm') + '<div><b>' + esc(w.name) + '</b> <small class="muted">' + ago(m.created) + '</small><p>' + esc(m.text) + '</p></div></div>'; }).join('') : '<p class="empty small">No comments yet.</p>';
  }

  /* ---------- editor ---------- */
  function editor(e, pre) {
    var isNew = !e, now = Date.now(), k = S.sel || dayKey(now);
    if (isNew) {
      pre = pre || {};
      if (/^\d{4}-\d{2}-\d{2}$/.test(pre.date || '')) k = pre.date;
      var startH = k === dayKey(now) ? Math.min(21, P(now).h + 1) : 10, startM = 0;
      var tm = /^(\d{1,2}):(\d{2})$/.exec(pre.time || ''); if (tm && +tm[1] < 24 && +tm[2] < 60) { startH = +tm[1]; startM = +tm[2]; }
      var st0 = keyMs(k) + (startH * 60 + startM) * 60e3;
      e = {all: false, title: String(pre.title || '').slice(0, 120), type: '', start: new Date(st0).toISOString(), end: new Date(st0 + 3600e3).toISOString(), allDay: false, place: '', notes: String(pre.notes || '').slice(0, 1500), vis: 'team', with: [], remind: '30', count: 1};
    }
    if (isNew && pre && pre.ev) Object.assign(e, pre.ev);
    var picked = !isNew || !!(pre && pre.dup);
    var occDate = !isNew && e.rep && pre && pre.occ ? pre.occ : '';
    if (occDate) {   // show the date that was opened, not the first date of the series
      var shift = keyMs(occDate) - keyMs(dayKey(sMs(e)));
      e = Object.assign({}, e, e.allDay ? {start: addDays(String(e.start).slice(0, 10), Math.round(shift / DAY)), end: addDays(String(e.end || e.start).slice(0, 10), Math.round(shift / DAY))} : {start: new Date(sMs(e) + shift).toISOString(), end: new Date(eMs(e) + shift).toISOString()});
    }
    var html = '<form id="ed" class="editor"><div class="row between"><h3>' + (isNew ? (pre && pre.dup ? 'Duplicate event' : 'New event') : 'Edit event') + '</h3><button type="button" class="icon-btn" data-act="close-modal" aria-label="Close">✕</button></div>' +
      '<input name="title" class="title-in" maxlength="120" placeholder="What? e.g. Present Mr Lim medical card" value="' + esc(e.title) + '" required>' +
      '<p class="detect tiny muted" id="detect"></p>' +
      '<div class="types">' + C.TYPE_ORDER.map(function (t) { return '<button type="button" class="tp' + (e.type === t ? ' on' : '') + '" data-t="' + t + '">' + T(t).emoji + ' ' + esc(T(t).label.replace(/ \(.*\)/, '')) + '</button>'; }).join('') + '</div>' +
      '<div class="jf-row" hidden><div class="lbl">🤝 This join field is a</div><div class="vis jfk"><button type="button" class="jkb" data-k="present">📊 Presentation</button><button type="button" class="jkb" data-k="followup">🔁 Follow-up</button></div>' +
      '<label>Agent (whose client: O / P / F and closed cases count for them)<select name="agent">' + [me()].concat(members().filter(function (m) { return m.id !== me().id && m.active !== false; })).map(function (m) { return '<option value="' + m.id + '">' + esc(shortName(m)) + (m.id === me().id ? ' (me)' : '') + (m.role === 'leader' ? ' · leader' : '') + '</option>'; }).join('') + '</select></label>' +
      '<p class="tiny muted" id="jf-help"></p></div>' +
      '<div class="count-row" ' + (e.type === 'approach' ? '' : 'hidden') + '><label>How many new friends?<input name="count" type="number" min="1" max="999" value="' + (e.count || 1) + '"></label></div>' +
      '<label class="switch"><input type="checkbox" name="allDay"' + (e.allDay ? ' checked' : '') + '> All day</label>' +
      '<div class="two dt"><label class="big-l"><span>📅 Date</span><input class="big-in" name="date" type="date" value="' + dayKey(sMs(e)) + '" required></label>' +
      '<label class="t-only big-l"><span>🕐 Time start</span><input class="big-in" name="st" type="time" value="' + (e.allDay ? '10:00' : hm24(sMs(e))) + '"></label><label class="t-only big-l"><span>🕐 Time end</span><input class="big-in" name="et" type="time" value="' + (e.allDay ? '11:00' : hm24(eMs(e))) + '"></label>' +
      '<label class="d-only big-l"><span>📅 Until</span><input class="big-in" name="date2" type="date" value="' + (e.allDay ? String(e.end || e.start).slice(0, 10) : dayKey(sMs(e))) + '"></label></div>' +
      '<label>Where<input name="place" maxlength="120" value="' + esc(e.place) + '" placeholder="optional"></label>' +
      '<label>Notes<textarea name="notes" maxlength="1500" rows="2" placeholder="optional. Use client initials, not full details">' + esc(e.notes) + '</textarea></label>' +
      '<div class="lbl">Who can see it?</div><div class="vis"><button type="button" class="vb' + (e.vis !== 'private' ? ' on' : '') + '" data-v="team">👥 Team</button><button type="button" class="vb' + (e.vis === 'private' ? ' on' : '') + '" data-v="private">🔒 Only me</button></div>' +
      '<p class="tiny muted" id="vis-help"></p>' +
      '<label class="switch" id="all-row"><input type="checkbox" name="all"' + (e.all ? ' checked' : '') + '> 👥 Everyone\'s in it (team meeting, training, roadshow)</label><p class="tiny muted" id="all-help">Shows on every member\'s calendar. Everyone answers Going / Can\'t go, gets a pop-up for comments, and a reminder 1 hour before.</p>' +
      '<div class="lbl" id="inv-lbl">Invite (optional): they accept or reject</div><div class="withpick">' + members().filter(function (m) { return m.id !== me().id && m.active !== false; }).map(function (m) { return '<button type="button" class="wp' + ((e.with || []).indexOf(m.id) >= 0 ? ' on' : '') + '" data-id="' + m.id + '">' + avatar(m, 'xs') + esc(shortName(m)) + '</button>'; }).join('') + '</div>' +
      '<div class="two"><label>🔁 Repeat<select name="rep">' + [['', 'Does not repeat'], ['w', 'Every week'], ['m', 'Every month'], ['y', 'Every year']].map(function (r) { return '<option value="' + r[0] + '"' + ((e.rep || '') === r[0] ? ' selected' : '') + '>' + r[1] + '</option>'; }).join('') + '</select></label>' +
      '<label class="rep-only">Until (optional)<input name="repEnd" type="date" value="' + esc(e.repEnd || '') + '"></label></div>' +
      '<label>Remind me<select name="remind">' + [['', 'No reminder'], ['0', 'At start'], ['10', '10 min before'], ['30', '30 min before'], ['60', '1 hour before'], ['120', '2 hours before'], ['1440', '1 day before']].map(function (r) { return '<option value="' + r[0] + '"' + (String(e.remind) === r[0] ? ' selected' : '') + '>' + r[1] + '</option>'; }).join('') + '</select></label>' +
      '<div class="row end sticky-actions">' + (!isNew ? '<button type="button" class="btn danger ghost" data-x="del">Delete</button>' : '') + '<button class="btn primary big" type="submit">' + (isNew ? 'Add to calendar' : 'Save') + '</button></div></form>';
    modal(html, function (sh) {
      var f = sh.querySelector('#ed'), type = e.type, vis = e.vis === 'private' ? 'private' : 'team', visPicked = !isNew, withIds = (e.with || []).slice();
      var jk = e.jfKind || '', agentPicked = !!e.agentId;
      var jfDefault = function () { if (!isLeader()) return me().id; var a = withIds.filter(function (id) { return mem(id).role !== 'leader'; })[0]; return a || ''; };
      f.agent.value = e.agentId || jfDefault() || me().id;
      f.agent.onchange = function () { agentPicked = true; paint(); };
      sh.querySelectorAll('.jfk .jkb').forEach(function (b) { b.onclick = function () { jk = b.dataset.k; paint(); }; });
      function paint() {
        sh.querySelectorAll('.tp').forEach(function (b) { b.classList.toggle('on', b.dataset.t === type); });
        sh.querySelectorAll('.vb').forEach(function (b) { b.classList.toggle('on', b.dataset.v === vis); });
        sh.querySelector('.count-row').hidden = type !== 'approach';
        sh.querySelector('.jf-row').hidden = type !== 'joinfield';
        if (type === 'joinfield') {
          if (!agentPicked && jfDefault()) f.agent.value = jfDefault();
          sh.querySelectorAll('.jfk .jkb').forEach(function (b) { b.classList.toggle('on', b.dataset.k === jk); });
          var leaders = [me().id].concat(withIds).filter(function (id) { return id !== f.agent.value; });
          sh.querySelector('#jf-help').textContent = 'Agent: ' + shortName(mem(f.agent.value)) + ' · going along: ' + (leaders.map(function (id) { return shortName(mem(id)); }).join(', ') || 'tag the leader under Invite') + '. Only the agent gets the numbers.';
        }
        sh.querySelector('.rep-only').hidden = !f.rep.value;
        sh.querySelector('#all-row').hidden = sh.querySelector('#all-help').hidden = vis === 'private';
        var everyone = vis !== 'private' && f.all.checked;   // whole-team event: everybody is in it, so every name shows selected
        sh.querySelectorAll('.wp').forEach(function (b) { b.classList.toggle('on', everyone || withIds.indexOf(b.dataset.id) >= 0); b.disabled = everyone; });
        sh.querySelector('#inv-lbl').textContent = everyone ? 'Everyone is invited (all names selected)' : 'Invite (optional): they accept or reject';
        var ad = f.allDay.checked; sh.querySelectorAll('.t-only').forEach(function (x) { x.hidden = ad; }); sh.querySelectorAll('.d-only').forEach(function (x) { x.hidden = !ad; });
        sh.querySelector('#vis-help').textContent = vis === 'private' ? (type && T(type).work ? 'Team sees a grey "Busy" block. It still counts in your activity numbers (no details shown).' : 'Team sees a grey "Busy" block only.') + (me().partner ? ' Your linked partner ' + shortName(mem(me().partner)) + ' sees the details.' : '') : 'Everyone in REDEFINE can see the title, time and place.';
      }
      f.title.addEventListener('input', function () {
        var d = C.detectType(f.title.value);
        if (!picked && d) { type = d; if (!visPicked) vis = d === 'personal' ? 'private' : 'team'; }
        sh.querySelector('#detect').textContent = d && !picked ? 'Detected: ' + T(d).emoji + ' ' + T(d).label + ' (tap another type to change)' : '';
        paint();
      });
      sh.querySelectorAll('.tp').forEach(function (b) { b.onclick = function () { type = b.dataset.t; picked = true; if (!visPicked) vis = type === 'personal' ? 'private' : 'team'; sh.querySelector('#detect').textContent = ''; paint(); }; });
      sh.querySelectorAll('.vb').forEach(function (b) { b.onclick = function () { vis = b.dataset.v; visPicked = true; paint(); }; });
      sh.querySelectorAll('.wp').forEach(function (b) { b.onclick = function () { var i = withIds.indexOf(b.dataset.id); if (i >= 0) withIds.splice(i, 1); else withIds.push(b.dataset.id); b.classList.toggle('on'); paint(); }; });
      f.allDay.onchange = paint; f.all.onchange = paint; f.rep.onchange = paint;
      f.st.addEventListener('change', function () { var s = f.st.value.split(':'), en = f.et.value.split(':'); if (f.et.value <= f.st.value) f.et.value = pad(Math.min(23, +s[0] + 1)) + ':' + s[1]; });
      paint(); if (isNew) setTimeout(function () { f.title.focus(); if (f.title.value) f.title.dispatchEvent(new Event('input')); }, 50);   // a pre-filled title still picks its type
      var del = sh.querySelector('[data-x=del]');
      if (del) del.onclick = function () {
        if (occDate) return chooseBox('Delete which?', '"' + e.title + '" repeats. Delete only ' + dayLabel(occDate) + ', or every repeat?', 'Only ' + dayLabel(occDate), 'Every repeat').then(function (w) {
          if (!w) return;
          if (w === 'a') { location.hash = '#/'; return send('repone', {id: e.id, date: occDate}, 'Deleted ' + dayLabel(occDate)); }
          confirmBox('Delete every repeat?', '"' + e.title + '" and its comments will be removed for everyone. This cannot be undone.', 'Delete all', true).then(function (y) { if (y) { location.hash = '#/'; send('del', {id: e.id}, 'Deleted'); } });
        });
        confirmBox('Delete this event?', '"' + e.title + '" and its comments will be removed for everyone. This cannot be undone.', 'Delete', true).then(function (y) {
          if (!y) return editor(e);
          location.hash = '#/'; send('del', {id: e.id}, 'Deleted');
        });
      };
      f.onsubmit = function (ev) {
        ev.preventDefault();
        if (!type) { type = C.detectType(f.title.value) || ''; if (!type) { toast('Pick what kind of activity this is.', 'bad'); sh.querySelector('.types').classList.add('shake'); return; } }
        var ad = f.allDay.checked, d = f.date.value;
        if (!d) return toast('Please pick a date.', 'bad');
        if (type === 'joinfield') {
          if (!jk) { toast('Is this join field a presentation or a follow-up?', 'bad'); sh.querySelector('.jfk').classList.add('shake'); return; }
          if (f.agent.value !== me().id && withIds.indexOf(f.agent.value) < 0) withIds.push(f.agent.value);   // the agent is always on it
          if (withIds.length === 0) { toast('Tag the leader (or agent) going along under Invite.', 'bad'); return; }
        }
        var ev2 = {id: e.id, title: f.title.value, type: type, allDay: ad, place: f.place.value, notes: f.notes.value, vis: vis, all: vis !== 'private' && f.all.checked, with: withIds, remind: f.remind.value, count: f.count.value, source: e.source === 'voice' ? 'voiceok' : (e.source || 'manual'), rep: f.rep.value, repEnd: f.rep.value ? f.repEnd.value : '', jfKind: type === 'joinfield' ? jk : '', agentId: type === 'joinfield' ? f.agent.value : ''};
        if (ad) { ev2.start = d; ev2.end = f.date2.value && f.date2.value >= d ? f.date2.value : d; }
        else {
          if (!f.st.value) return toast('Please pick a start time.', 'bad');
          ev2.start = new Date(d + 'T' + f.st.value + ':00+08:00').toISOString();
          var en = f.et.value ? Date.parse(d + 'T' + f.et.value + ':00+08:00') : 0; if (!en || en <= Date.parse(ev2.start)) en = Date.parse(ev2.start) + 3600e3;
          ev2.end = new Date(en).toISOString();
        }
        function saveIt() {
          var tmpId = isNew ? 'tmp' + Date.now() : e.id;
          var view = {id: tmpId, ownerId: isNew ? me().id : e.ownerId, title: ev2.title.trim(), type: type, start: ev2.start, end: ev2.end, allDay: ad, place: ev2.place, notes: ev2.notes, vis: vis, all: !!ev2.all, with: withIds.slice(), remind: ev2.remind, count: type === 'approach' ? (+ev2.count || 1) : 0, out: isNew ? '' : e.out, anp: isNew ? 0 : e.anp, noc: isNew ? 0 : e.noc, cases: isNew ? [] : (e.cases || []), source: ev2.source, rep: ev2.rep, repEnd: ev2.repEnd, jfKind: ev2.jfKind, agentId: ev2.agentId};
          closeModal(); S.sel = dayKey(sMs(view));
          if (!isNew) location.hash = '#/e/' + e.id;
          optimistic(function (d) { if (isNew) d.events.push(view); else d.events = d.events.map(function (x) { return x.id === e.id ? Object.assign({}, x, view) : x; }); }, 'save', {event: ev2}, isNew ? 'Added 📅' : 'Saved',
            function (j) { S.data.events = S.data.events.map(function (x) { return x.id === tmpId ? j.event : x; }); if (location.hash === '#/e/' + tmpId) location.hash = '#/e/' + j.event.id; if (isNew && j.event && j.event.all) askWhatsApp(j.event); })
            .catch(function () { editor(Object.assign({}, view, {id: isNew ? undefined : e.id})); });
        }
        if (occDate && f.rep.value) {   // a repeating event opened on one date: change only that date, or every repeat?
          var raw = rawEvents().filter(function (x) { return x.id === e.id; })[0] || e;
          return chooseBox('Change which?', '"' + ev2.title + '" repeats. Change only ' + dayLabel(occDate) + ', or every repeat?', 'Only ' + dayLabel(occDate), 'Every repeat').then(function (w) {
            if (!w) return editor(raw, {occ: occDate});
            if (w === 'a') {
              var one = Object.assign({}, ev2, {id: undefined, rep: '', repEnd: ''});
              S.sel = dayKey(Date.parse(one.start) || keyMs(one.start)); location.hash = '#/';
              return send('repone', {id: e.id, date: occDate, event: one, view: {title: one.title.trim(), type: type, start: one.start, end: one.end, allDay: ad, place: one.place, notes: one.notes, vis: vis, all: !!one.all, with: withIds.slice(), remind: one.remind, count: +one.count || 0, jfKind: one.jfKind, agentId: one.agentId}}, '✅ Changed ' + dayLabel(occDate) + ' only');
            }
            // every repeat: the series moves by as many days as this date was moved, and takes the new times
            var dd = Math.round((keyMs(d) - keyMs(occDate)) / DAY), bd = addDays(dayKey(sMs(raw)), dd);
            if (ad) { var span = Math.max(0, Math.round((keyMs(ev2.end) - keyMs(ev2.start)) / DAY)); ev2.start = bd; ev2.end = addDays(bd, span); }
            else { var len = Date.parse(ev2.end) - Date.parse(ev2.start); ev2.start = new Date(bd + 'T' + f.st.value + ':00+08:00').toISOString(); ev2.end = new Date(Date.parse(ev2.start) + len).toISOString(); }
            saveIt();
          });
        }
        saveIt();
      };
    });
  }

  /* ---------- confirming what happened ---------- */
  /* Presentation postponed: same appointment (O counted once) moved to a new date/time; it waits to happen again. */
  function postponeBox(e, fromCancel) {
    var st = sMs(e), def = addDays(dayKey(Math.max(Date.now(), st)), 1);
    modal('<h3>📅 ' + (fromCancel ? 'Presentation didn’t happen?' : 'Postpone presentation') + '</h3><p class="muted">' + esc(e.title) + '<br>' + esc(dayLabel(dayKey(st), true)) + ' · ' + esc(evTime(e)) + '</p>' +
      (fromCancel ? '<p class="tiny muted">Postpone it to a new date: it stays one appointment (O), and P counts when it happens.</p>' : '') +
      '<div class="two"><label class="big-l"><span>📅 New date</span><input class="big-in" id="ppd" type="date" value="' + def + '"></label>' + (e.allDay ? '' : '<label class="big-l"><span>🕐 Time</span><input class="big-in" id="ppt" type="time" value="' + hm24(st) + '"></label>') + '</div>' +
      '<div class="row end wrap">' + (fromCancel ? '<button class="btn ghost" data-x="cancel">✕ Just mark didn’t happen</button>' : '<button class="btn ghost" data-act="close-modal">Cancel</button>') + '<button class="btn primary" data-x="ok">📅 Postpone</button></div>', function (sh) {
      var c = sh.querySelector('[data-x=cancel]'); if (c) c.onclick = function () { closeModal(); send('outcome', {id: e.id, out: 'cancel'}, 'Marked as didn’t happen'); };
      sh.querySelector('[data-x=ok]').onclick = function () {
        var dd = sh.querySelector('#ppd').value, tt = e.allDay ? '' : (sh.querySelector('#ppt').value || hm24(st));
        if (!dd) return toast('Pick the new date.', 'bad');
        closeModal(); send('postpone', {id: e.id, date: dd, time: tt}, '📅 Postponed to ' + dayLabel(dd) + (tt ? ' ' + tt : ''));
      };
    });
  }
  function setOutcome(id, v) {
    var e = events().filter(function (x) { return x.id === id; })[0]; if (!e) return;
    if (v === 'cancel' && e.type === 'present' && !e.occ && e.out !== 'cancel') return postponeBox(e, true);
    if (v === 'closed') {
      var rows = (e.cases && e.cases.length ? e.cases : [{plan: '', anp: e.anp || '', mode: ''}]).map(function (c) { return {plan: c.plan, anp: c.anp, mode: c.mode}; });
      return modal('<h3>💰 Closed! Well done</h3><p class="muted">' + esc(e.title) + '</p><div id="cases"></div><button type="button" class="btn ghost" data-x="add">+ Add another case</button>' +
        '<p class="sumline" id="casesum"></p><p class="tiny muted">One line per policy. ANP = yearly premium (e.g. RM300 monthly = RM3,600 ANP). Leave ANP blank if not sure yet; the case still counts. Plan name exactly as on the proposal.</p>' +
        '<div class="row end"><button class="btn ghost" data-x="no">Cancel</button><button class="btn primary" data-x="ok">Save</button></div>', function (sh) {
        var box = sh.querySelector('#cases');
        function draw() {
          box.innerHTML = rows.map(function (c, i) {
            return '<div class="case" data-i="' + i + '"><div class="row between"><b>Case ' + (i + 1) + '</b>' + (rows.length > 1 ? '<button type="button" class="link danger" data-del="' + i + '">Remove</button>' : '') + '</div>' +
              '<label>Plan name<input data-k="plan" maxlength="60" value="' + esc(c.plan) + '" placeholder="as on the proposal"></label>' +
              '<label>ANP (RM / year)<input data-k="anp" type="number" inputmode="decimal" step="0.01" min="0" max="5000000" value="' + esc(c.anp) + '" placeholder="e.g. 3600"></label>' +
              '<div class="lbl">Payment mode</div><div class="modes">' + ['M', 'Q', 'HY', 'Y'].map(function (m) { return '<button type="button" class="md' + (c.mode === m ? ' on' : '') + '" data-mode="' + m + '">' + m + '<small>' + C.MODES[m] + '</small></button>'; }).join('') + '</div></div>';
          }).join('');
          sum();
        }
        function sum() { var t = 0, n = 0; rows.forEach(function (c) { if (c.anp !== '' && +c.anp > 0) { t += +c.anp; n++; } }); sh.querySelector('#casesum').innerHTML = 'NOC <b>' + rows.length + '</b> · Total ANP <b>' + rm(t) + '</b>' + (n < rows.length ? ' <span class="warn-t">(' + (rows.length - n) + ' without ANP)</span>' : ''); }
        box.addEventListener('input', function (ev) { var k = ev.target.dataset.k; if (!k) return; rows[+ev.target.closest('.case').dataset.i][k] = ev.target.value; sum(); });
        box.addEventListener('click', function (ev) {
          var md = ev.target.closest('[data-mode]'), del = ev.target.closest('[data-del]');
          if (md) { rows[+md.closest('.case').dataset.i].mode = md.dataset.mode; draw(); }
          if (del) { rows.splice(+del.dataset.del, 1); draw(); }
        });
        sh.querySelector('[data-x=add]').onclick = function () { if (rows.length >= 50) return; rows.push({plan: '', anp: '', mode: rows[rows.length - 1].mode || ''}); draw(); var p = box.querySelectorAll('[data-k=plan]'); p[p.length - 1].focus(); };
        sh.querySelector('[data-x=no]').onclick = closeModal;
        draw(); setTimeout(function () { var p = box.querySelector('[data-k=plan]'); if (p && !p.value) p.focus(); }, 50);
        sh.querySelector('[data-x=ok]').onclick = function () {
          for (var i = 0; i < rows.length; i++) {
            var c = rows[i];
            if (!String(c.plan).trim()) return toast('Case ' + (i + 1) + ': ' + ERR.plan_needed, 'bad');
            if (!c.mode) return toast('Case ' + (i + 1) + ': ' + ERR.mode_needed, 'bad');
            if (c.anp !== '' && !(+c.anp >= 0 && +c.anp <= 5e6)) return toast('Case ' + (i + 1) + ': ' + ERR.bad_anp, 'bad');
            if (+c.anp > 200000 && !window.confirm('Case ' + (i + 1) + ' ANP ' + rm(+c.anp) + '? That is a big case. Save it?')) return;
          }
          closeModal(); send('outcome', {id: id, out: 'closed', cases: rows}, '💰 Closed ' + rows.length + ' case' + (rows.length > 1 ? 's' : '') + '! Team has been told 🎉');
        };
      });
    }
    if (v === 'done' && e.type === 'approach') {
      return modal('<h3>👋 Approach done</h3><label>How many new friends did you approach?<input id="cnt" type="number" min="1" max="999" value="' + (e.count || 1) + '"></label><div class="row end"><button class="btn ghost" data-x="no">Cancel</button><button class="btn primary" data-x="ok">Save</button></div>', function (sh) {
        sh.querySelector('[data-x=no]').onclick = closeModal;
        sh.querySelector('[data-x=ok]').onclick = function () { var n = Math.floor(+sh.querySelector('#cnt').value); if (!(n >= 1)) return toast('At least 1.', 'bad'); closeModal(); send('outcome', {id: id, out: 'done', count: n}, '✓ Counted'); };
      });
    }
    send('outcome', {id: id, out: v}, v === 'done' ? '✓ Counted' : v === 'cancel' ? 'Marked as didn\'t happen' : 'Undone');
    if (v === 'done' && C.salesKind(e) === 'present' && C.creditId(e) === me().id) setTimeout(function () { wowPrompt(e); }, 350);
  }
  function wowCard() { return '<div class="card wow"><h4>🎁 Wow your prospect</h4><p class="tiny muted">Presentation done! Send the follow-up PDF with <b>REDEFINE On Field</b> today, while they still remember you: record the meeting, check it, and share the PDF on WhatsApp.</p><a class="btn primary" href="' + C.ONFIELD_URL + '" target="_blank" rel="noopener">Open On Field ↗</a></div>'; }
  function wowPrompt(e) {
    modal('<h3>🎁 Wow your prospect</h3><p><b>' + esc(e.title) + '</b> is done. Send the follow-up PDF with <b>REDEFINE On Field</b> now, while the meeting is fresh.</p><p class="tiny muted">Record or type what you discussed, check it, then share the PDF on WhatsApp.</p>' +
      '<div class="row end wrap"><button class="btn ghost" data-act="close-modal">Later</button><a class="btn primary" href="' + C.ONFIELD_URL + '" target="_blank" rel="noopener" data-act="close-modal">Open On Field ↗</a></div>');
  }
  function send(op, body, ok) { return optimistic(applyFor(op, body), op, body, ok).catch(function () {}); }
  function confirmScreen() {
    var list = toConfirm();
    return topbar('Confirm activities', {back: '#/'}) + '<main><p class="muted">Your numbers only count what you confirm. Nothing is guessed. One tap each.</p>' +
      (list.length ? list.map(function (e) {
        return '<div class="card cf" style="' + evStyle(e) + '"><div><b>' + esc(T(e.type).emoji + ' ' + e.title) + '</b><small class="muted">' + esc(dayLabel(dayKey(sMs(e)))) + ' · ' + esc(evTime(e)) + '</small></div><div class="outs">' +
          '<button class="out" data-act="out" data-id="' + e.id + '" data-v="done">✓ Done</button>' + (C.PROSPECT[e.type] ? '<button class="out gold" data-act="out" data-id="' + e.id + '" data-v="closed">💰 Closed</button>' : '') +
          '<button class="out grey" data-act="out" data-id="' + e.id + '" data-v="cancel">✕ Didn\'t happen</button></div></div>';
      }).join('') : '<p class="empty">All confirmed. 💪</p>') + '</main>' + tabs('cal');
  }

  /* ---------- comments feed (replaces chat) ---------- */
  function feedScreen() {
    var list = feedItems().slice(0, 80), since = S.lastRead.feed || LS.get('since', '') || '';
    var html = topbar('Comments') + '<main class="chatlist"><p class="tiny muted">Comments and cheers meant for you: on your events, on events you commented on, and on whole-team events.</p>' +
      (list.length ? list.map(function (m) {
        var e = evById(m.to.slice(3)), w = mem(m.from);
        return '<a class="thread' + (m.created > since ? ' new' : '') + '" href="#/e/' + e.id + '">' + avatar(w, 'md') + '<span class="tb"><b>' + esc(shortName(w)) + (m.kind === 'cheer' ? ' cheered 👏' : '') + ' · ' + esc(T(e.type).emoji + ' ' + e.title) + '</b><small>' + (m.kind === 'cheer' ? esc(dayLabel(dayKey(sMs(e))) + ' · ' + evTime(e)) : esc(m.text)) + '</small></span><span class="tm">' + ago(m.created) + (m.created > since ? '<i class="dot"></i>' : '') + '</span></a>';
      }).join('') : '<p class="empty">No comments yet. Open any event to cheer 👏 or comment.</p>') + '</main>';
    markRead();
    return html + tabs('feed');
  }

  /* ---------- activity / stats ---------- */
  function periodRange(p) {
    var t = dayKey(Date.now()), w = (P(keyMs(t)).w + 6) % 7, mon = addDays(t, -w), x = P(keyMs(t));
    if (p === 'week') return {from: keyMs(mon), to: keyMs(addDays(mon, 7)), label: 'This week'};
    if (p === 'lastweek') return {from: keyMs(addDays(mon, -7)), to: keyMs(mon), label: 'Last week'};
    if (p === 'lastmonth') return {from: Date.UTC(x.y, x.m - 1, 1) - H8, to: Date.UTC(x.y, x.m, 1) - H8, label: MONTH[(x.m + 11) % 12]};
    return {from: Date.UTC(x.y, x.m, 1) - H8, to: Date.UTC(x.y, x.m + 1, 1) - H8, label: MONTH[x.m]};
  }
  function statsData(p) {
    var r = periodRange(p);
    if (S.range && Date.parse(S.range.from) <= r.from && Date.parse(S.range.to) >= r.to) return {r: r, events: events()};
    if (S.stats[p]) return {r: r, events: S.stats[p]};
    api('sync', {from: new Date(r.from).toISOString(), to: new Date(r.to).toISOString(), force: true}).then(function (j) { S.stats[p] = j.events; render(); }, function (e) { toast(errText(e), 'bad'); });
    return {r: r, events: null};
  }
  function statsScreen() {
    var p = S.statsPeriod, d = statsData(p), my = me().id, sc = statsScope(), lead = seeDetail(sc), scopes = statsScopes();
    var seg = '<div class="seg">' + [['week', 'This week'], ['lastweek', 'Last week'], ['month', 'This month'], ['lastmonth', 'Last month']].map(function (x) { return '<button class="' + (p === x[0] ? 'on' : '') + '" data-act="period" data-p="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>';
    if (!d.events) return topbar('Activity') + '<main>' + seg + '<p class="empty">Loading…</p></main>' + tabs('stats');
    var by = C.stats(d.events, d.r.from, d.r.to, Date.now()), mine = by[my] || C.addStats([]), r = C.ratios(mine);
    var funnel = [['A', 'Approach', mine.A], ['O', 'Appointment', mine.O], ['P', 'Present', mine.P], ['F', 'Follow-up', mine.F], ['C', 'Close', mine.C]], top = Math.max.apply(null, funnel.map(function (f) { return f[2]; }).concat([1]));
    var html = topbar('Activity') + '<main class="stats">' + seg + goalsCard() +
      '<div class="card"><h4>My ' + esc(/^(This|Last) /.test(d.r.label) ? d.r.label.toLowerCase() : d.r.label) + '</h4><div class="funnel">' + funnel.map(function (f) { return '<div class="fr"><span class="fl"><b>' + f[0] + '</b> ' + f[1] + '</span><span class="fb"><i style="width:' + (f[2] / top * 100) + '%"></i></span><b class="fv">' + f[2] + '</b></div>'; }).join('') + '</div>' +
      '<div class="kpis">' + kpi('O/A', pct(r.OA), 'prospecting') + kpi('P/O', pct(r.PO), 'presentation') + kpi('F/P', pct(r.FP), 'follow-up') + kpi('NOC/P', pct(r.CP), 'closing') + '</div>' + ratioNote(r) +
      '<div class="mae"><div><small>Market</small><b>' + (r.M == null ? '–' : rm(r.M)) + '</b><span>avg case size</span></div><div><small>Activity</small><b>' + mine.P + '</b><span>presentations</span></div><div><small>Efficiency</small><b>' + pct(r.E) + '</b><span>closing ratio</span></div></div>' +
      '<p class="anp">ANP <b>' + rm(mine.anp) + '</b> from ' + mine.C + ' case' + (mine.C === 1 ? '' : 's') + (mine.C > mine.anpCases ? ' <span class="warn-t">(' + (mine.C - mine.anpCases) + ' without ANP yet)</span>' : '') + '</p>' +
      '<p class="others">🤝 Join field ' + (mine.joinfield || 0) + ' · 🌱 Recruit ' + mine.recruit + ' · 👥 Meetings ' + mine.meeting + ' · 🛠️ Service ' + mine.service + ' · 🎁 CRM ' + mine.crm + ' · 📝 Paperwork ' + mine.paperwork + '</p>' +
      (mine.unconfirmed ? '<a class="confirm-bar" href="#/confirm">⚠️ ' + mine.unconfirmed + ' past activit' + (mine.unconfirmed > 1 ? 'ies are' : 'y is') + ' not confirmed, so not counted <span>›</span></a>' : '') + '</div>';
    var ms = members().filter(function (m) { return m.active !== false && inScope(m, sc); });
    var rows = ms.map(function (m) { return {m: m, s: by[m.id] || C.addStats([])}; });
    rows.sort(function (a, b) { return (b.s.anp - a.s.anp) || (b.s.P + b.s.C * 2 + b.s.O + b.s.F) - (a.s.P + a.s.C * 2 + a.s.O + a.s.F) || b.s.A - a.s.A; });
    var tot = C.addStats(rows.map(function (x) { return x.s; }));
    var tq = C.ratios(tot);
    if (psOn()) html += psCard(); else html += '<div class="card"><h4>' + esc(scopeName(sc)) + ' · ' + esc(d.r.label) + '</h4>' +
      scopeSeg(sc) +
      (myRank() ? '<p class="unitlink"><a class="link" href="#/myunit">✏️ Choose my direct agents</a></p>' : '') +
      (myRank() && sc === 'u:' + me().id && ms.length <= 1 ? '<p class="tiny muted">No direct agents ticked yet, so this shows only you. Tap <b>Choose my direct agents</b> to add them.</p>' : '') +
      '<div class="teamtot">' + kpi('Activities', actTotal(tot), 'A+O+P+F+R') + kpi('NOC', tot.C, 'cases closed') + kpi('ANP', rm(tot.anp), 'closed') + kpi('Avg case', tq.M == null ? '–' : rm(tq.M), 'ANP ÷ NOC') + '</div>' +
      '<p class="tiny muted">Confirmed activities only. ' + (lead ? (sc !== 'all' ? 'Everyone in this unit, with their ratios.' : 'You see every agent\'s ratios.') : 'Ratios of each agent stay private (their manager sees them).') + '</p><div class="tablewrap"><table class="board"><thead><tr><th>#</th><th class="l">Agent</th><th>A</th><th>O</th><th>P</th><th>F</th><th>R</th><th class="sum">Total</th><th>NOC</th><th>ANP</th>' +
      (lead ? '<th>Avg case</th><th>NOC/P</th><th>O/A</th><th>P/O</th><th>F/P</th><th>Not conf.</th><th>Last seen</th>' : '') + '</tr></thead><tbody>' +
      rows.map(function (x, i) {
        var s = x.s, q = C.ratios(s), you = x.m.id === my;
        return '<tr class="' + (you ? 'you' : '') + '"><td>' + (i + 1) + '</td><td class="l">' + avatar(x.m, 'xs') + ' ' + esc(you ? 'Me' : shortName(x.m)) + '</td><td>' + s.A + '</td><td>' + s.O + '</td><td>' + s.P + '</td><td>' + s.F + '</td><td>' + s.recruit + '</td><td class="sum">' + actTotal(s) + '</td><td>' + s.C + '</td><td class="anpc">' + (s.anp ? money(s.anp) : '–') + '</td>' +
          (lead ? '<td>' + (q.M == null ? '–' : rm(q.M)) + '</td><td>' + pct(q.CP) + '</td><td>' + pct(q.OA) + '</td><td>' + pct(q.PO) + '</td><td>' + pct(q.FP) + '</td><td class="' + (s.unconfirmed > 3 ? 'warn-t' : '') + '">' + s.unconfirmed + '</td><td class="tiny">' + (x.m.seen ? ago(x.m.seen) : 'never') + '</td>' : '') + '</tr>';
      }).join('');
    if (!psOn()) html += '<tr class="tot"><td></td><td class="l">' + totLabel(sc) + '</td><td>' + tot.A + '</td><td>' + tot.O + '</td><td>' + tot.P + '</td><td>' + tot.F + '</td><td>' + tot.recruit + '</td><td class="sum">' + actTotal(tot) + '</td><td>' + tot.C + '</td><td class="anpc">' + money(tot.anp) + '</td>' + (lead ? '<td>' + (tq.M == null ? '–' : rm(tq.M)) + '</td><td>' + pct(tq.CP) + '</td><td>' + pct(tq.OA) + '</td><td>' + pct(tq.PO) + '</td><td>' + pct(tq.FP) + '</td><td>' + tot.unconfirmed + '</td><td></td>' : '') + '</tr>';
    if (!psOn()) html += '</tbody></table></div>' + (lead ? '<button class="btn wa" data-act="report">📋 Copy for WhatsApp</button>' : '') + '</div>';
    var cl = closeList(d.events, d.r, sc);
    html += '<div class="card"><div class="row between"><h4>Close case list</h4>' + '</div>' +
      (cl.lines.length ? '<pre class="closelist">' + esc(cl.text) + '</pre><button class="btn wa" data-act="copy-close">📋 Copy for WhatsApp</button>' : '<p class="empty small">No closed cases yet in ' + esc(d.r.label.toLowerCase()) + '.</p>') + '</div>';
    if (lead) {
      var quiet = rows.filter(function (x) { return x.m.role !== 'leader' && x.m.id !== my && !d.events.some(function (e) { return e.ownerId === x.m.id && SELLING[e.type || e.t] && (e.out === 'done' || e.out === 'closed') && Date.now() - sMs(e) < 5 * DAY; }); });
      html += '<div class="card"><h4>Needs a check-in</h4><p class="tiny muted">No confirmed approach, open, present, follow-up, close or recruitment in the last 5 days.</p>' + (quiet.length ? quiet.map(function (x) { return '<div class="thread small">' + avatar(x.m, 'sm') + '<span class="tb"><b>' + esc(x.m.name) + '</b><small>' + x.s.unconfirmed + ' not confirmed</small></span></div>'; }).join('') : '<p class="empty small">Everyone is active 👍</p>') +
        '<div class="row"><button class="btn ghost" data-act="csv">⬇ Download CSV (Excel)</button></div></div>';
    }
    return html + '</main>' + tabs('stats');
  }
  function ratioNote(r) {
    var odd = []; if (r.OA > 1) odd.push('more opens than approaches'); if (r.PO > 1) odd.push('more presentations than opens'); if (r.CP > 1) odd.push('more closes than presentations');
    return odd.length ? '<p class="tiny warn-t">Over 100%: ' + odd.join(', ') + ' logged. Add each approach / open / presentation to the calendar so the ratios are true.</p>' : '';
  }
  /* agents: the team ANP sum comes from the server (individual ANP never reaches agents' phones) */
  function teamAnp(p, r) {
    var k = p + '|' + S.ver; S.teamTot = S.teamTot || {};
    if (S.teamTot[k]) return S.teamTot[k];
    if (!S.teamTot[k + '_ask']) { S.teamTot[k + '_ask'] = 1; api('teamtotals', {from: new Date(r.from).toISOString(), to: new Date(r.to).toISOString()}).then(function (j) { S.teamTot[k] = j; render(); }, function () {}); }
    return null;
  }
  /* Close case list, ready for WhatsApp:  "1. 1/11 Rex GMS 1198/M" ... "Total ANP: 23,705.65"
     One line per policy, in date order. Name = the agent's first name. ANP not entered yet shows as "ANP?". */
  function closeList(evs, r, sc) {
    var list = evs.filter(function (e) { return e.out === 'closed' && sMs(e) >= r.from && sMs(e) < r.to && members().some(function (m) { return m.id === C.creditId(e) && m.active !== false && inScope(m, sc || 'all'); }); })
      .sort(function (x, y) { return sMs(x) - sMs(y); }), lines = [], total = 0;
    list.forEach(function (e) {
      var p = P(sMs(e)), who = shortName(mem(C.creditId(e))), cs = e.cases && e.cases.length ? e.cases : [{plan: '(plan not entered)', anp: e.anp || '', mode: '?'}];
      if (!(e.cases && e.cases.length) && (e.noc || 1) > 1) for (var k = 1; k < e.noc; k++) cs.push({plan: '(plan not entered)', anp: '', mode: '?'});
      cs.forEach(function (c) {
        var has = c.anp !== '' && c.anp != null && +c.anp > 0; if (has) total += +c.anp;
        lines.push((lines.length + 1) + '. ' + p.d + '/' + (p.m + 1) + ' ' + who + ' ' + c.plan + ' ' + (has ? String(Math.round(+c.anp * 100) / 100) : 'ANP?') + '/' + (c.mode || '?'));
      });
    });
    var head = /^(This|Last) /.test(r.label) ? r.label.toUpperCase() : r.label.toUpperCase();
    return {lines: lines, text: '🔥' + head + ' CLOSE CASE LIST🔥\n\n' + lines.join('\n') + '\n\n\nTotal ANP: ' + money(total)};
  }
  function actTotal(s) { return s.A + s.O + s.P + s.F + s.recruit; }   // selling activities; NOC (results) shown separately
  /* ---------- goals: required weekly activity from my own ratios (last 90 days), or the team’s if I have too little history ---------- */
  function loadProgress(month) {
    var k = month || '';
    if (S.prog && S.prog.k === k && Date.now() - S.prog.at < 60e3) return S.prog.v;
    if (!S.progBusy) { S.progBusy = 1; api('progress', month ? {month: month} : {}).then(function (j) { S.progBusy = 0; S.prog = {k: k, at: Date.now(), v: j}; render(); }, function () { S.progBusy = 0; }); }
    return S.prog && S.prog.k === k ? S.prog.v : null;
  }
  function goalOf(key) { var g = ((S.data && S.data.goals) || []).filter(function (x) { return x.key === key; })[0]; return g ? +g.anp : 0; }
  function ratioBase(pr) {
    var m = pr.r90.me, t = pr.r90.team, okMe = m.P >= 5 && m.C >= 2 && m.anpCases >= 2;
    var s = okMe ? m : t;
    return {who: okMe ? 'your last 90 days' : 'the team’s last 90 days (you need a bit more history)', avg: s.anpCases ? s.anp / s.anpCases : null, CP: s.P ? s.C / s.P : null, PO: s.O ? s.P / s.O : null, OA: s.A ? s.O / s.A : null};
  }
  function needWeekly(remain, weeks, rb) {
    if (remain <= 0) return null;
    var out = {}, cases = rb.avg ? Math.ceil(remain / rb.avg) : null;
    if (cases == null) return {msg: 'Not enough closed cases with ANP yet to work this out.'};
    out.C = cases; out.P = rb.CP ? Math.ceil(cases / rb.CP) : null; out.O = out.P != null && rb.PO ? Math.ceil(out.P / rb.PO) : null; out.A = out.O != null && rb.OA ? Math.ceil(out.O / rb.OA) : null;
    var wk = {}; Object.keys(out).forEach(function (k2) { wk[k2] = out[k2] == null ? null : Math.ceil(out[k2] / weeks); });
    return {total: out, week: wk};
  }
  function goalsCard() {
    var pr = loadProgress(''); if (!pr) return '<div class="card goals"><h4>🎯 My goals</h4><p class="muted">Loading…</p></div>';
    var sel = S.goalP || 0, p = pr.periods[sel], goal = goalOf(p.key), got = p.s.anp, rb = ratioBase(pr);
    var weeks = Math.max(1, Math.ceil((p.to - Date.now()) / (7 * DAY))), need = goal ? needWeekly(goal - got, weeks, rb) : null, pc = goal ? Math.min(100, Math.round(got / goal * 100)) : 0;
    var h = '<div class="card goals"><div class="row between"><h4>🎯 My goals</h4><a class="btn tiny ghost" href="#/report">📄 Monthly report</a></div><div class="seg small">' + pr.periods.map(function (x, i) { return '<button class="' + (i === sel ? 'on' : '') + '" data-act="goalp" data-i="' + i + '">' + ({month: 'Month', quarter: 'Quarter', 'half-year': 'Half-year', year: 'Year'})[x.label] + '</button>'; }).join('') + '</div>' +
      '<div class="row"><label class="grow">ANP goal this ' + p.label + ' (RM)<input id="goalin" type="number" inputmode="numeric" min="0" step="100" value="' + (goal || '') + '" placeholder="e.g. 30000"></label><button class="btn primary" data-act="goalsave" data-key="' + p.key + '">Save</button></div>';
    if (!goal) return h + '<p class="tiny muted">Set a goal and the app works out how many approaches, opens, presentations and closes you need each week.</p></div>';
    h += '<div class="gbar"><i style="width:' + pc + '%"></i></div><p><b>' + rm(got) + '</b> of ' + rm(goal) + ' (' + pc + '%) · ' + weeks + ' week' + (weeks > 1 ? 's' : '') + ' left</p>';
    if (got >= goal) return h + '<p class="ok-t">🎉 Goal reached! Raise the bar?</p></div>';
    if (need && need.msg) return h + '<p class="muted">' + need.msg + '</p></div>';
    var cell = function (lbl, k2) { return '<div class="kpi"><small>' + lbl + '</small><b>' + (need.week[k2] == null ? '–' : need.week[k2]) + '</b><span>per week</span></div>'; };
    return h + '<h4 class="sub">You need each week</h4><div class="kpis">' + cell('A', 'A') + cell('O', 'O') + cell('P', 'P') + cell('C', 'C') + '</div><p class="tiny muted">Remaining ' + rm(goal - got) + ' ÷ avg case ' + (rb.avg ? rm(rb.avg) : '–') + ' = ' + need.total.C + ' cases → ' + (need.total.P == null ? '–' : need.total.P) + ' presentations → ' + (need.total.O == null ? '–' : need.total.O) + ' opens → ' + (need.total.A == null ? '–' : need.total.A) + ' approaches, using ' + rb.who + '.</p></div>';
  }
  /* ---------- monthly report with a coach’s note (rules, not AI) ---------- */
  function coachNote(ms, team, goal) {
    var out = [], r = C.ratios(ms), tr = C.ratios(team);
    if (goal) { var pc = Math.round(ms.anp / goal * 100); out.push(pc >= 100 ? '🎉 Goal reached: ' + rm(ms.anp) + ' of ' + rm(goal) + '. Set a bigger one for next month.' : pc >= 70 ? '💪 Close: ' + pc + '% of your goal. One or two more closes would do it.' : '📈 ' + pc + '% of your goal. The funnel below shows where to push.'); }
    else out.push('🎯 No goal set for this month. Set one in Activity → My goals so the app can plan your week.');
    if (!ms.A) out.push('👋 No new approaches logged. Everything starts here: aim for a few new friends every week.');
    if (ms.P < team.P) out.push('📊 Presentations: ' + ms.P + ' (team average ' + team.P.toFixed(1) + '). More presentations = more closes.');
    else if (ms.P) out.push('📊 Strong presentation activity: ' + ms.P + ' (team average ' + team.P.toFixed(1) + ').');
    var gaps = [['OA', 'Turn more approaches into appointments: ask for the meeting on the spot.'], ['PO', 'Too many booked presentations are not happening: confirm with the client the day before, and postpone instead of letting it drop.'], ['CP', 'Your closing ratio is below the team: follow up within 48 hours and ask for the decision.']]
      .map(function (g) { return {g: g, gap: r[g[0]] != null && tr[g[0]] != null ? tr[g[0]] - r[g[0]] : 0}; }).sort(function (x, y) { return y.gap - x.gap; });
    if (gaps[0].gap > 0.05) out.push('🔍 ' + gaps[0].g[1]);
    if (ms.unconfirmed) out.push('✅ ' + ms.unconfirmed + (ms.unconfirmed > 1 ? ' activities were' : ' activity was') + ' not confirmed, so ' + (ms.unconfirmed > 1 ? 'they' : 'it') + ' did not count. Confirm them after each meeting.');
    return out;
  }
  function reportScreen(month) {
    var now = P(Date.now()), def = new Date(Date.UTC(now.y, now.m - 1, 1)).toISOString().slice(0, 7), mk = /^\d{4}-\d{2}$/.test(month || '') ? month : def, pr = loadProgress(mk);
    var y = +mk.slice(0, 4), m = +mk.slice(5) - 1, prev = new Date(Date.UTC(y, m - 1, 1)).toISOString().slice(0, 7), next = new Date(Date.UTC(y, m + 1, 1)).toISOString().slice(0, 7);
    var head = topbar('Monthly report', {back: '#/stats'}) + '<main class="stats"><div class="monthnav"><a class="nav" href="#/report/' + prev + '">‹</a><b>' + MONTH[m] + ' ' + y + '</b><a class="nav" href="#/report/' + next + '">›</a></div>';
    if (!pr || !pr.month) return head + '<p class="empty">Loading…</p></main>' + tabs('stats');
    var ms = pr.month.me, t = pr.month.teamAvg, goal = goalOf('M' + mk), row = function (lbl, k2) { return '<tr><td class="l">' + lbl + '</td><td><b>' + ms[k2] + '</b></td><td>' + (+t[k2]).toFixed(1) + '</td></tr>'; };
    return head + '<div class="card"><h4>My numbers</h4><table class="board"><thead><tr><th class="l"></th><th>Me</th><th>Team avg</th></tr></thead><tbody>' + row('👋 Approach', 'A') + row('📅 Appointment (O)', 'O') + row('📊 Present', 'P') + row('🔁 Follow-up', 'F') + row('✍️ NOC', 'C') +
      '<tr><td class="l">💰 ANP</td><td><b>' + rm(ms.anp) + '</b></td><td>' + rm(t.anp) + '</td></tr>' + (goal ? '<tr><td class="l">🎯 Goal</td><td><b>' + rm(goal) + '</b></td><td></td></tr>' : '') + '</tbody></table></div>' +
      '<div class="card coach"><h4>📝 Coach’s note</h4>' + coachNote(ms, t, goal).map(function (l) { return '<p>' + esc(l) + '</p>'; }).join('') + '</div></main>' + tabs('stats');
  }
  function scopeSeg(sc) {
    var cur = psOn() ? 'ps' : sc;
    return '<div class="seg scope">' + scopeOpts().map(function (x) { return '<button class="' + (cur === x[0] ? 'on' : '') + '" data-act="scope" data-s="' + esc(x[0]) + '">' + esc(x[1]) + '</button>'; }).join('') + '</div>';
  }
  /* ---------- My figure (was "My PS"): my own sales figures, saved every morning by the owner's account (bot or by hand) ---------- */
  var PS_LIST = [['anp', 'ANP', 'rm'], ['sanp', 'SANP', 'rm'], ['noc', 'NOC', 'n'], ['pfylp', 'PFYLP', 'rm'], ['qfylp', 'QFYLP', 'rm'], ['cpd', 'CPD hours', 'h'], ['pr', 'PR', 'pc']];
  function psFmt(v, f) { if (v === null || v === undefined || v === '') return '–'; return f === 'rm' ? rm(v) : f === 'pc' ? money(v) + '%' : money(v); }
  function psWhen(iso) { if (!iso) return ''; var d = new Date(iso); return d.toLocaleTimeString('en-MY', {hour: 'numeric', minute: '2-digit'}).replace(/\s/g, '').toLowerCase() + ', ' + d.toLocaleDateString('en-MY', {weekday: 'short', day: 'numeric', month: 'short'}); }
  function psCard() {
    var ps = S.data.ps, owner = me().owner, top = '<div class="card ps"><h4>My figure' + (ps && ps.label ? ' · ' + esc(ps.label) : '') + '</h4>' + scopeSeg('ps');
    var tools = owner ? '<p class="unitlink"><a class="link" href="#/psupload">📥 Update everyone’s figures</a>' + (me().owner && S.data.psLast && S.data.psLast.at ? ' <span class="tiny muted">· last saved ' + esc(psWhen(S.data.psLast.at)) + ' for ' + S.data.psLast.n + '</span>' : '') + '</p>' : '';
    if (!ps || !ps.vals) return top + tools + '<p class="empty">No figures yet. Your ANP, SANP, NOC, PFYLP, QFYLP, CPD hours and PR show here every morning by 7am.</p></div>' + figTeamCard();
    var today = new Date(ps.at).toDateString() === new Date().toDateString();
    var tiles = PS_LIST.map(function (x) {
      var v = ps.vals[x[0]], pv = ps.prev && ps.prev[x[0]], ch = '';
      if (v != null && pv != null && v !== pv) { var dlt = Math.round((v - pv) * 100) / 100; ch = '<em class="' + (dlt > 0 ? 'up' : 'down') + '">' + (dlt > 0 ? '▲ +' : '▼ ') + psFmt(Math.abs(dlt) * (dlt > 0 ? 1 : -1), x[2]).replace('RM-', '-RM') + '</em>'; }
      return '<div class="kpi ps-' + x[0] + '"><small>' + x[1] + '</small><b>' + psFmt(v, x[2]) + '</b>' + (ch || '<span>&nbsp;</span>') + '</div>';
    }).join('');
    return top + tools + '<div class="pstiles">' + tiles + '</div>' +
      '<p class="tiny muted">' + (today ? '✅ Updated ' : '⏳ Last updated ') + esc(psWhen(ps.at)) + (ps.prev ? ' · ▲▼ = change since ' + esc(psWhen(ps.prevAt)) : '') + '. Seen only by you, your UM and the GM.</p></div>' + figTeamCard();
  }
  /* GM: everyone (Whole group or one unit); UM: their own unit. The server only sends what this rank may see. */
  var FIG_COLS = [['anp', 'ANP'], ['sanp', 'SANP'], ['qfylp', 'QFYLP'], ['pfylp', 'PFYLP'], ['noc', 'NOC'], ['pr', 'PR']];
  function figTeamCard() {
    var team = S.data.psTeam; if (!team) return '';
    var r = myRank(), my = me().id, by = {}; team.forEach(function (x) { by[x.id] = x.vals || {}; });
    var units = r === 'gm' ? [['all', 'Whole group']].concat(heads().map(function (h) { return ['u:' + h.id, h.id === my ? 'My unit' : shortName(h) + ' unit']; })) : null;
    var sc = units ? (units.some(function (u) { return u[0] === S.figScope; }) ? S.figScope : 'all') : 'u:' + my;
    var ms = members().filter(function (m) { return m.active !== false && (sc === 'all' ? true : unitOf(m) === sc.slice(2)); });
    var rows = ms.map(function (m) { return {m: m, v: by[m.id] || null}; });
    rows.sort(function (a, b) { return (b.v ? 1 : 0) - (a.v ? 1 : 0) || ((b.v && b.v.anp) || 0) - ((a.v && a.v.anp) || 0) || shortName(a.m).localeCompare(shortName(b.m)); });
    var tot = {}; FIG_COLS.forEach(function (c) { tot[c[0]] = 0; }); rows.forEach(function (x) { if (x.v) FIG_COLS.forEach(function (c) { if (c[0] !== 'pr') tot[c[0]] += +x.v[c[0]] || 0; }); });
    var cell = function (v, k) { return v == null || v === '' ? '–' : k === 'pr' ? money(v) + '%' : money(v); };
    var title = units ? (sc === 'all' ? 'Whole group' : units.filter(function (u) { return u[0] === sc; })[0][1]) : 'My unit';
    var missing = rows.filter(function (x) { return !x.v; }).length;
    return '<div class="card figteam"><h4>' + esc(title) + ' · figures' + (S.data.ps && S.data.ps.label ? ' · ' + esc(S.data.ps.label) : '') + '</h4>' +
      (units && units.length > 1 ? '<div class="chips figunits">' + units.map(function (u) { return '<button class="chip' + (sc === u[0] ? ' on' : '') + '" data-act="figscope" data-s="' + esc(u[0]) + '">' + esc(u[1]) + '</button>'; }).join('') + '</div>' : '') +
      '<div class="tablewrap"><table class="board fig"><thead><tr><th>#</th><th class="l">Agent</th>' + FIG_COLS.map(function (c) { return '<th>' + c[1] + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (x, i) { var you = x.m.id === my; return '<tr class="' + (you ? 'you' : '') + (x.v ? '' : ' nofig') + '"><td>' + (i + 1) + '</td><td class="l">' + avatar(x.m, 'xs') + ' ' + esc(you ? 'Me' : shortName(x.m)) + '</td>' + FIG_COLS.map(function (c) { return '<td>' + (x.v ? cell(x.v[c[0]], c[0]) : '–') + '</td>'; }).join('') + '</tr>'; }).join('') +
      '<tr class="tot"><td></td><td class="l">' + (sc === 'all' ? 'Group total' : 'Unit total') + '</td>' + FIG_COLS.map(function (c) { return '<td>' + (c[0] === 'pr' ? '' : money(Math.round(tot[c[0]] * 100) / 100)) + '</td>'; }).join('') + '</tr>' +
      '</tbody></table></div><p class="tiny muted">RM figures as saved from ePartner' + (missing ? ' · ' + missing + ' with no figures yet (–)' : '') + '. PR has no total.</p></div>';
  }
  function psUploadScreen() {
    if (!me().owner) return topbar('Update figures', {back: '#/stats'}) + '<main><p class="empty">Only the owner’s account can update everyone’s figures.</p></main>';
    var r = S.psRes, last = S.data.psLast;
    var opts = members().filter(function (m) { return m.active !== false; }).sort(function (a, b) { return a.name.localeCompare(b.name); }).map(function (m) { return '<option value="' + esc(m.id) + '">' + esc(m.name) + '</option>'; }).join('');
    return topbar('Update figures', {back: '#/stats'}) + '<main>' +
      '<div class="card"><h4>📥 Everyone’s figures for today</h4><p class="tiny muted">Paste the table copied from ePartner (one agent per line). Columns found by their titles: Name, ANP, SANP, NOC, PFYLP, QFYLP, CPD hours, PR. With no title row the order must be exactly that. Tab, comma, | or JSON all work. Each agent then sees only their own row in Activity → My figure.</p>' +
      (last && last.at ? '<p class="tiny">Last saved: <b>' + esc(psWhen(last.at)) + '</b> for ' + last.n + ' agent' + (last.n === 1 ? '' : 's') + '.</p>' : '') +
      '<label>What these figures cover (optional)<input id="ps-label" name="pslabel" placeholder="e.g. Year to date 2026" value="' + esc(LS.get('psLabel', '')) + '"></label>' +
      '<label>Table<textarea id="ps-paste" name="pspaste" rows="10" placeholder="Name&#9;ANP&#9;SANP&#9;NOC&#9;PFYLP&#9;QFYLP&#9;CPD hours&#9;PR\nTAN KAH YEE&#9;3600&#9;1200&#9;1&#9;3000&#9;2500&#9;12.5&#9;92%" style="font-family:monospace;font-size:13px"></textarea></label>' +
      '<div class="row"><button class="btn primary big" id="ps-save" data-act="pssave">Save figures</button></div>' +
      '<div id="ps-result" aria-live="polite">' + (r ? psResultHtml(r, opts) : '') + '</div></div></main>';
  }
  function psResultHtml(r, opts) {
    var h = '<p class="' + (r.saved ? 'ok-t' : 'warn-t') + '" id="ps-status" data-saved="' + r.saved + '" data-unmatched="' + r.unmatched.length + '">' + (r.saved ? '✅ Saved for ' + r.saved + ' agent' + (r.saved === 1 ? '' : 's') : 'Nothing saved') + (r.unmatched.length ? ' · ' + r.unmatched.length + ' name' + (r.unmatched.length === 1 ? '' : 's') + ' not matched' : '') + '</p>';
    if (r.unmatched.length) h += '<p class="tiny muted">Choose who each name is. The app remembers it, so tomorrow these match by themselves.</p>' + r.unmatched.map(function (n, i) { return '<label>' + esc(n) + '<select data-psname="' + esc(n) + '"><option value="">Skip (not in the team)</option>' + opts + '</select></label>'; }).join('') + '<div class="row"><button class="btn" data-act="pslink">Save these names</button></div>';
    return h;
  }
  function kpi(k, v, l) { return '<div class="kpi"><small>' + k + '</small><b>' + v + '</b><span>' + l + '</span></div>'; }
  function reportRows() {
    var d = statsData(S.statsPeriod); if (!d.events) return null;
    var by = C.stats(d.events, d.r.from, d.r.to, Date.now());
    var sc = statsScope();
    return {d: d, sc: sc, rows: members().filter(function (m) { return m.active !== false && inScope(m, sc); }).map(function (m) { return {m: m, s: by[m.id] || C.addStats([])}; }).sort(function (a, b) { return b.s.anp - a.s.anp || b.s.P - a.s.P; })};
  }
  function copyReport() {
    var x = reportRows(); if (!x) return;
    var tot = C.addStats(x.rows.map(function (r) { return r.s; })), tq = C.ratios(tot);
    var rows = x.rows.slice().sort(function (p, q) { return actTotal(q.s) - actTotal(p.s) || q.s.anp - p.s.anp; });
    var active = rows.filter(function (r) { return actTotal(r.s) || r.s.C; }), idle = rows.filter(function (r) { return !actTotal(r.s) && !r.s.C; });
    var medal = ['🥇', '🥈', '🥉'];
    var L = ['📊 *REDEFINE ' + (x.sc === 'all' ? 'TEAM BOARD' : unitTitle(x.sc).toUpperCase()) + '*', '🗓️ ' + x.d.r.label, WA_LINE,
      '*' + totLabel(x.sc).toUpperCase() + '*',
      '🔥 Activities: *' + actTotal(tot) + '*',
      '✍️ Cases closed: *' + tot.C + '*',
      '💰 ANP: *' + rm(tot.anp) + '*',
      '📈 Avg case: *' + (tq.M == null ? '–' : rm(tq.M)) + '*', WA_LINE, '🏆 *RANKING* (by activities)'];
    active.forEach(function (r, n) {
      var s = r.s;
      L.push('', (medal[n] || (n + 1) + '.') + ' *' + waName(r.m) + '* · ' + actTotal(s) + ' activit' + (actTotal(s) === 1 ? 'y' : 'ies'),
        '      A ' + s.A + ' · O ' + s.O + ' · P ' + s.P + ' · F ' + s.F + ' · R ' + s.recruit,
        '      ✍️ ' + s.C + ' case' + (s.C === 1 ? '' : 's') + ' · 💰 ' + (s.anp ? rm(s.anp) : 'RM0') + (s.unconfirmed ? ' · ⚠️ ' + s.unconfirmed + ' to confirm' : ''));
    });
    if (idle.length) { L.push('', '💤 *No activity yet (' + idle.length + ')*'); waNames(idle.map(function (r) { return r.m.id; })).forEach(function (l) { L.push(l); }); }
    L.push(WA_LINE, 'A = Approach · O = Open · P = Present', 'F = Follow-up · R = Recruit', '✅ Confirmed activities only. Keep your calendar updated 💪');
    copyText(L.join('\n'));
  }
  function downloadCsv() {
    var x = reportRows(); if (!x) return;
    var head = ['Agent', 'Approach', 'Appointment (O)', 'Present', 'Follow-up', 'Recruit', 'Total activities', 'NOC', 'ANP', 'Avg case', 'O/A', 'P/O', 'F/P', 'NOC/P', 'Meeting', 'Service', 'CRM', 'Paperwork', 'Not confirmed'];
    var all = {m: {name: totLabel(x.sc).toUpperCase()}, s: C.addStats(x.rows.map(function (r) { return r.s; }))};
    var lines = [head.join(',')].concat(x.rows.concat([all]).map(function (r) { var s = r.s, q = C.ratios(s); return ['"' + r.m.name.replace(/"/g, '""') + '"', s.A, s.O, s.P, s.F, s.recruit, actTotal(s), s.C, s.anp, q.M == null ? '' : Math.round(q.M), pct(q.OA), pct(q.PO), pct(q.FP), pct(q.CP), s.meeting, s.service, s.crm, s.paperwork, s.unconfirmed].join(','); }));
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\n')], {type: 'text/csv'})); a.download = 'REDEFINE activity ' + (x.sc === 'all' ? '' : unitTitle(x.sc) + ' ') + x.d.r.label + '.csv'; a.click();
  }

  /* ---------- me ---------- */
  function installHelp(forPush) {
    return '<h3>' + (forPush ? 'One step first' : 'Put the app on your home screen') + '</h3>' +
      (forPush ? '<p class="muted">iPhone only allows pop-ups for apps on the home screen (iOS 16.4 or newer).</p>' : '') +
      '<ol class="steps"><li><b>iPhone (Safari):</b> tap Share <span class="kbd">⬆︎</span> → <b>Add to Home Screen</b> → Add. Then open REDEFINE Cal from the home screen.</li>' +
      '<li><b>Android (Chrome):</b> tap ⋮ → <b>Add to Home screen</b> / <b>Install app</b>.</li></ol>' +
      '<div class="row end"><button class="btn primary" data-act="close-modal">OK</button></div>';
  }
  function meScreen() {
    var m = me(), perm = 'Notification' in window ? Notification.permission : 'unsupported';
    var push = pushOn() ? (me().devices ? '<p class="ok-t">🔔 Pop-ups are ON for this phone, even when the app is closed.</p>' : '<p class="warn-t">⚠️ The server lost this phone\'s pop-up registration. Tap Reconnect.</p>') + '<div class="row"><button class="btn primary" data-act="pushfix">Reconnect pop-ups</button><button class="btn ghost" data-act="pushtest">Send me a test</button><button class="btn ghost" data-act="pushtest15">Test in 15 s (lock phone)</button><button class="btn ghost" data-act="pushoff">Turn off</button></div>'
      : perm === 'granted' && !CFG.firebase ? '<p class="muted">Banners and sound work while the app is open. Pop-ups when closed will work once your leader finishes the Firebase setup.</p>'
      : perm === 'denied' ? '<p class="warn-t">Notifications are blocked for this app. Turn them on in your phone Settings → Notifications.</p>'
      : '<p class="muted">Get a WhatsApp-style pop-up for comments on your events, cheers, team wins and event reminders.</p><button class="btn primary" data-act="push">🔔 Turn on notifications</button>';
    return topbar('Me') + '<main class="me"><div class="card who">' + avatar(m, 'lg') + '<div><h3>' + esc(m.name) + '</h3><p class="muted">' + (myRank() === 'gm' ? '⭐ Group Manager' : myRank() === 'um' ? '⭐ Unit Manager' : m.leader ? '⭐ Leader' : 'Agent') + ' · REDEFINE</p></div></div>' +
      '<div class="card"><h4>My short name</h4><p class="tiny muted">What the team sees on chips, Team day, attendance and the close case list. Avoid surnames, e.g. KJ, MJ, Rex. Emoji are fine too, e.g. KJ 😎.</p><div class="row"><input id="shortin" maxlength="40" value="' + esc(me().short || '') + '" placeholder="e.g. KJ" style="flex:1;min-width:120px"><button class="btn primary" data-act="short">Save</button></div>' + (!me().shortSet ? '<p class="tiny warn-t">Suggested from your name. Change it if you like, then tap Save.</p>' : '') + '</div>' +
      '<div class="card who-photo"><h4>My photo</h4>' + avatar(m, 'xl') + '<p class="tiny muted">Your face shows on the calendar, Team day and the board so everyone knows it’s you.</p><label class="btn primary file">📷 ' + (m.photoV ? 'Change photo' : 'Upload my photo') + '<input type="file" accept="image/*" data-act="pick-photo" hidden></label></div>' +
      '<div class="card"><h4>Notifications</h4>' + push + '</div>' +
      '<div class="card"><h4>🎂 My birthday</h4><p class="tiny muted">The team sees it on the calendar and gets a reminder on the day. Only the day and month are shared; your year stays private.</p><div class="row"><input id="bdayin" type="date" value="' + (m.bday ? (m.bdayYear || '2000') + '-' + m.bday : '') + '" max="' + dayKey(Date.now()) + '" style="flex:1;min-width:150px"><button class="btn primary" data-act="bdaysave">Save</button>' + (m.bday ? '<button class="btn ghost" data-act="bdayclear">Remove</button>' : '') + '</div></div>' +
      peopleCard() +
      partnerCard() +
      prospectingCard() +
      meetingCard() +
      '<div class="card"><h4>Move my calendar here</h4><p class="muted">Google Calendar, TimeTree, iPhone, or a paper diary: snap photos or screenshots and the AI copies them in. You check every row first.</p><a class="btn primary" href="#/import">⤓ Import calendar</a></div>' +
      (!standalone() ? '<div class="card"><h4>Install</h4><p class="muted">Add REDEFINE Calendar to your home screen so it opens like an app.</p><button class="btn ghost" data-act="install">How?</button></div>' : '') +
      (myRank() ? '<div class="card"><h4>My unit</h4><a class="btn ghost" href="#/myunit">✏️ Choose my direct agents</a></div>' : '') +
      (m.leader ? '<div class="card"><h4>Leader</h4><a class="btn ghost" href="#/members">👥 Manage members</a></div>' : '') +
      '<div class="card"><h4>How counting works</h4><p class="tiny muted">Each event has a type (👋 Approach, 📊 Present, 🔁 Follow-up (signing meetings too), 🤝 Join field, 🌱 Recruit, 👥 Meeting, 🛠️ Service, 🎁 CRM, 📝 Paperwork, 🏠 Personal). The app guesses it from the title. After the event, tap ✓ Done, 💰 Closed (with ANP) or ✕ Didn\'t happen. Only confirmed events count, except: setting a 📊 presentation counts O (appointment) straight away; P counts when it’s Done. O/A = prospecting, P/O = presentation, F/P = follow-up, NOC/P = closing ratio. Personal events never count.</p></div>' +
      subCard() + soundCard() + (m.owner ? '<div class="card"><h4>🎉 Celebration themes</h4><p class="tiny muted">Only you (the owner) see this. Upload a festival poster: the app takes its colours and pictures for the whole team.</p><a class="btn primary" href="#/themes">Manage themes</a></div>' : '') +
      '<div class="card"><h4>Help & security</h4><div class="row"><button class="btn primary" data-act="tour">📖 Take the tour</button><button class="btn ghost" data-act="pinchange">🔑 Change my PIN</button></div></div>' +
      '<p class="center tiny muted">App version ' + APP_VERSION + ' · ' + frameInfo() + ' · ' + (isIOS() ? 'iPhone' : 'Android / other') + (standalone() ? ' · home-screen app' : ' · browser') + ' · notifications: ' + ('Notification' in window ? Notification.permission : 'not supported') + ' · server has ' + (me().devices || 0) + ' phone(s) for you</p>' +
      '<p class="center"><button class="link danger" data-act="signout">Sign out of this phone</button></p></main>' + tabs('me');
  }
  /* Each manager ticks their own direct agents. Tapping a row saves at once. */
  function myUnitScreen() {
    var r = myRank(), my = me().id, hs = heads();
    if (!r) return topbar('My unit', {back: '#/stats'}) + '<main><p class="empty">Only a GM or UM chooses direct agents. Ask your GM to mark you as a UM first.</p></main>';
    var list = members().filter(function (m) { return m.active !== false && m.id !== my && !m.rank; });
    var headOf = function (m) { return m.unit && hs.filter(function (h) { return h.id === m.unit; })[0]; };
    var mine = list.filter(function (m) { return m.unit === my; }).length;
    var ord = function (m) { var h = headOf(m); return !h ? 1 : h.id === my ? 0 : 2; };
    list.sort(function (a, b) { return ord(a) - ord(b) || String(a.name).localeCompare(String(b.name)); });
    return topbar('My unit', {back: '#/stats'}) + '<main><div class="card"><h4>My direct agents · ' + mine + ' chosen</h4><p class="tiny muted">Tap an agent to tick or untick. It saves at once. ' +
      (r === 'gm' ? 'My unit in Activity shows only the agents ticked here. Agents nobody has ticked appear in Whole group only. Tapping an agent who is in a UM’s unit moves them to yours.' : 'You can tick agents nobody has chosen yet. An agent already in another manager’s unit can only be moved by the GM.') + '</p></div>' +
      (list.length ? list.map(function (m) {
        var h = headOf(m), on = !!h && h.id === my, taken = !!h && h.id !== my, lock = taken && r !== 'gm';
        var txt = on ? 'In my unit' : taken ? 'In ' + shortName(h) + (h.rank === 'gm' ? '’s unit (GM direct)' : '’s unit') : r === 'gm' ? 'Not ticked by anyone' : 'Not chosen yet';
        return '<button class="card mrow pick' + (on ? ' on' : '') + (lock ? ' lock' : '') + '" data-act="unit-pick" data-id="' + m.id + '"' + (lock ? ' disabled' : '') + '><span class="tick">' + (on ? '✓' : lock ? '🔒' : '') + '</span>' + avatar(m, 'sm') + '<span class="grow"><b>' + esc(m.name) + '</b><small class="muted">' + esc(txt) + '</small></span></button>';
      }).join('') : '<p class="empty">No agents yet.</p>') + '</main>';
  }
  function membersScreen() {
    if (!isLeader()) return topbar('Members', {back: '#/me'}) + '<main><p class="empty">Leaders only.</p></main>';
    var gm = myRank() === 'gm' || !!me().owner, hs = heads();
    var unset = members().filter(function (m) { return m.active !== false && !m.rank && !(m.unit && hs.some(function (h) { return h.id === m.unit; })); }).length;
    var place = function (m) {
      var v = m.rank ? 'r:' + m.rank : 'u:' + (hs.some(function (h) { return h.id === m.unit; }) ? m.unit : '');
      var o = [['r:gm', '⭐ GM (Group Manager)'], ['r:um', '⭐ UM (leads a unit)']].concat(hs.filter(function (h) { return h.id !== m.id; }).map(function (h) { return ['u:' + h.id, 'Agent in ' + shortName(h) + (h.rank === 'gm' ? ' (GM direct)' : ' unit')]; })).concat([['u:', 'Agent · unit not set (Whole group only)']]);
      return '<label class="mplace">Unit <select data-act="place" data-id="' + m.id + '">' + o.map(function (x) { return '<option value="' + esc(x[0]) + '"' + (x[0] === v ? ' selected' : '') + '>' + esc(x[1]) + '</option>'; }).join('') + '</select></label>';
    };
    var placeTxt = function (m) { return m.rank === 'gm' ? ' · GM' : m.rank === 'um' ? ' · UM' : ' · ' + (hs.some(function (h) { return h.id === m.unit; }) ? (mem(m.unit).rank === 'gm' ? 'GM direct' : shortName(mem(m.unit)) + ' unit') : 'unit not set'); };
    return topbar('Members', {back: '#/me'}) + '<main><p class="muted">' + (CFG.loginApi ? 'Agents join by signing in with their REDEFINE login (you add them on the login admin page). 🔗 Link login connects an existing member to their login once.' : 'Members join by signing in with the team code.') + ' Removing someone signs them out everywhere; their events stay.</p>' +
      (gm ? '<div class="card"><h4>Units</h4><p class="tiny muted">Set each person\'s unit below. In Activity, a UM sees the full numbers (ratios, last seen) of their own unit only; the GM sees the whole group and each unit.' + (unset ? ' <b>' + unset + ' member' + (unset > 1 ? 's have' : ' has') + ' no unit yet</b> (shown in Whole group only).' : '') + '</p></div>' : '') +
      members().map(function (m) {
        var you = m.id === me().id;
        return '<div class="card mrow' + (m.active === false ? ' off' : '') + '">' + avatar(m, 'sm') + '<div class="grow"><b>' + esc(m.name) + '</b><small class="muted">' + (m.role === 'leader' ? '⭐ Leader' : 'Agent') + placeTxt(m) + (m.active === false ? ' · removed' : '') + ' · last seen ' + (m.seen ? ago(m.seen) : 'never') + '</small></div>' +
          (you ? '<small class="muted">you</small>' + (CFG.loginApi && !m.linked ? ' <button class="btn tiny ghost" data-act="central-link" data-id="' + m.id + '">🔗 Link my login</button>' : '') : '<div class="mbtns">' + (m.active === false ? '<button class="btn tiny ghost" data-act="mem" data-id="' + m.id + '" data-do="back">Bring back</button>'
            : '<button class="btn tiny ghost" data-act="mem" data-id="' + m.id + '" data-do="' + (m.role === 'leader' ? 'agent' : 'leader') + '">' + (m.role === 'leader' ? 'Make agent' : 'Make leader') + '</button><button class="btn tiny danger ghost" data-act="mem" data-id="' + m.id + '" data-do="remove">Remove</button><button class="btn tiny ghost" data-act="mem" data-id="' + m.id + '" data-do="reset">🔑 Reset PIN</button>') + (m.linked || m.active === false ? '' : '<button class="btn tiny ghost" data-act="central-link" data-id="' + m.id + '">🔗 Link login</button>') + (gm && m.active !== false ? place(m) : '') + '</div>') + '</div>';
      }).join('') + '</main>';
  }

  /* ---------- import: photos / screenshots / .ics ---------- */
  function importScreen() {
    var rows = S.importRows;
    if (rows) return importReview();
    return topbar('Import calendar', {back: '#/me'}) + '<main class="import"><p class="muted">Bring your existing appointments in. Nothing is added until you check the list and tap Add.</p>' +
      '<div class="card"><h4>⌨️ Type or paste words</h4><p class="tiny muted">Paste a WhatsApp message, your notes or a list, or just type, e.g. “Tomorrow 3pm present Mr Lim at Gurney, Sat 10am coffee Ali, next Mon 8pm team meeting”. The AI works out each appointment. Clear ones are added straight away; anything without a clear date or time is shown for you to fix.</p>' +
      '<form id="impwords"><textarea name="w" rows="5" maxlength="8000" placeholder="Type or paste here…"></textarea><button class="btn primary big">✨ Add from words</button></form></div>' +
      '<div class="card"><h4>📷 Photos or screenshots</h4><p class="tiny muted">Google Calendar, TimeTree, iPhone Calendar, Samsung, WhatsApp, or a handwritten diary. Up to 10 at a time. Week or day view reads best; zoom in on busy months.</p>' +
      '<label class="btn primary big file">Choose photos<input type="file" accept="image/*" multiple data-act="pick-photos" hidden></label>' +
      '<label class="btn ghost file">Take a photo<input type="file" accept="image/*" capture="environment" data-act="pick-photos" hidden></label></div>' +
      '<div class="card"><h4>📄 Calendar file (.ics)</h4><p class="tiny muted">Exact copy, no AI needed. Google Calendar on a computer: Settings → Import & export → Export, unzip, pick the .ics. Imports events from 30 days ago to 1 year ahead.</p>' +
      '<label class="btn ghost file">Choose .ics file<input type="file" accept=".ics,text/calendar" data-act="pick-ics" hidden></label></div>' +
      '<p class="tiny muted">Photos are read by AI on REDEFINE\'s server and not stored. Tip: blur or crop out client phone numbers / IC first.</p></main>';
  }
  /* portrait: centre square, 192 px JPEG (about 10 KB) */
  /* Pick a photo -> crop it (drag to move, pinch / slider to zoom) inside a circle -> 192 px JPEG */
  function uploadPhoto(file) {
    var img = new Image(), url = URL.createObjectURL(file);
    img.onload = function () { cropPhoto(img, url); };
    img.onerror = function () { URL.revokeObjectURL(url); toast('That picture could not be read.', 'bad'); };
    img.src = url;
  }
  function cropPhoto(img, url) {
    var W0 = img.naturalWidth || img.width, H0 = img.naturalHeight || img.height, V = 260, base = V / Math.min(W0, H0), ZMAX = 5;
    var st = {z: 1, x: 0, y: 0}, pts = {}, pinch = null;
    modal('<div class="row between"><h3>Adjust your photo</h3><button type="button" class="icon-btn" data-x="no" aria-label="Close">✕</button></div>' +
      '<p class="tiny muted center">Drag to move · pinch or slide to zoom. Keep your face inside the circle.</p>' +
      '<div class="crop-view" style="width:' + V + 'px;height:' + V + 'px"><img class="crop-img" alt="" draggable="false"><div class="crop-ring"></div></div>' +
      '<div class="crop-zoom"><span>－</span><input type="range" min="1" max="' + ZMAX + '" step="0.01" value="1" aria-label="Zoom"><span>＋</span></div>' +
      '<div class="row sheet-btns"><button type="button" class="btn ghost" data-x="no">Cancel</button><button type="button" class="btn primary big" data-x="ok">Save photo</button></div>', function (sh) {
      var view = sh.querySelector('.crop-view'), im = sh.querySelector('.crop-img'), rng = sh.querySelector('input[type=range]');
      im.src = url;
      var clamp = function () {
        st.z = Math.max(1, Math.min(ZMAX, st.z));
        var mx = (W0 * base * st.z - V) / 2, my = (H0 * base * st.z - V) / 2;
        st.x = Math.max(-mx, Math.min(mx, st.x)); st.y = Math.max(-my, Math.min(my, st.y));
      };
      var draw = function () {
        clamp(); var w = W0 * base * st.z, h = H0 * base * st.z;
        im.style.width = w + 'px'; im.style.height = h + 'px';
        im.style.transform = 'translate(' + (V / 2 - w / 2 + st.x) + 'px,' + (V / 2 - h / 2 + st.y) + 'px)';
        rng.value = st.z;
      };
      var zoomTo = function (z, cx, cy) {   // keep the point under the fingers still
        var k = Math.max(1, Math.min(ZMAX, z)) / st.z; cx = cx == null ? 0 : cx; cy = cy == null ? 0 : cy;
        st.x = cx - (cx - st.x) * k; st.y = cy - (cy - st.y) * k; st.z *= k; draw();
      };
      var rel = function (e) { var r = view.getBoundingClientRect(); return {x: e.clientX - r.left - V / 2, y: e.clientY - r.top - V / 2}; };
      view.addEventListener('pointerdown', function (e) { e.preventDefault(); try { view.setPointerCapture(e.pointerId); } catch (x) {} pts[e.pointerId] = {x: e.clientX, y: e.clientY}; pinch = null; });
      view.addEventListener('pointermove', function (e) {
        var p0 = pts[e.pointerId]; if (!p0) return; e.preventDefault();
        var ids = Object.keys(pts);
        if (ids.length >= 2) {
          pts[e.pointerId] = {x: e.clientX, y: e.clientY};
          var a = pts[ids[0]], b = pts[ids[1]], d = Math.hypot(a.x - b.x, a.y - b.y), r = view.getBoundingClientRect(), mid = {x: (a.x + b.x) / 2 - r.left - V / 2, y: (a.y + b.y) / 2 - r.top - V / 2};
          if (pinch) { st.x += mid.x - pinch.mid.x; st.y += mid.y - pinch.mid.y; zoomTo(st.z * d / pinch.d, mid.x, mid.y); }
          pinch = {d: d || 1, mid: mid}; return;
        }
        st.x += e.clientX - p0.x; st.y += e.clientY - p0.y; pts[e.pointerId] = {x: e.clientX, y: e.clientY}; draw();
      });
      var up = function (e) { delete pts[e.pointerId]; pinch = null; };
      view.addEventListener('pointerup', up); view.addEventListener('pointercancel', up); view.addEventListener('lostpointercapture', up);
      view.addEventListener('wheel', function (e) { e.preventDefault(); var q = rel(e); zoomTo(st.z * (e.deltaY < 0 ? 1.1 : 1 / 1.1), q.x, q.y); }, {passive: false});
      rng.addEventListener('input', function () { zoomTo(+rng.value); });
      draw();
      Array.prototype.forEach.call(sh.querySelectorAll('[data-x=no]'), function (b) { b.onclick = function () { closeModal(); URL.revokeObjectURL(url); }; });
      sh.querySelector('[data-x=ok]').onclick = function () {
        var k = base * st.z, s = V / k, sx = W0 / 2 - (V / 2 + st.x) / k, sy = H0 / 2 - (V / 2 + st.y) / k;
        var c = document.createElement('canvas'); c.width = c.height = 192;
        var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 192, 192); g.drawImage(img, sx, sy, s, s, 0, 0, 192, 192);
        closeModal(); URL.revokeObjectURL(url); savePhoto(c);
      };
    });
  }
  function savePhoto(c) {
    {
      var q = 0.82, data = c.toDataURL('image/jpeg', q).split(',')[1]; while (data.length > 55000 && q > 0.4) { q -= 0.1; data = c.toDataURL('image/jpeg', q).split(',')[1]; }
      var my = me().id, v = new Date().toISOString();
      photoCache[my] = {v: v, d: data};
      optimistic(function (dd) { dd.me.photoV = v; dd.members.forEach(function (x) { if (x.id === my) x.photoV = v; }); }, 'photo', {data: data}, 'Photo saved 📷', function (j) { photoCache[my] = {v: j.photoV, d: data}; S.data.me.photoV = j.photoV; S.data.members.forEach(function (x) { if (x.id === my) x.photoV = j.photoV; }); try { LS.set('photos', photoCache); } catch (x) {} });
    }
  }
  function shrink(file) {
    return new Promise(function (ok, bad) {
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var max = 2000, s = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url); ok(c.toDataURL('image/jpeg', 0.85).split(',')[1]);
      };
      img.onerror = function () { URL.revokeObjectURL(url); bad({code: 'bad_photo'}); };
      img.src = url;
    });
  }
  function existingKeys() { var k = {}, my = me().id; rawEvents().forEach(function (e) { if (e.ownerId !== my || e.busy) return; var s = e.allDay ? String(e.start).slice(0, 10) : new Date(sMs(e)).toISOString(); (k[s] = k[s] || []).push(e.title); }); return k; }
  function readPhotos(files) {
    files = Array.prototype.slice.call(files, 0, 10); if (!files.length || S.reading) return;
    S.reading = true;
    var rows = [], notes = [], i = 0;
    var prog = function (t) { modal('<h3>Reading your calendar…</h3><p class="muted">' + esc(t) + '</p><div class="spinner"></div><p class="tiny muted">About 10–30 seconds per photo.</p>'); };
    function next() {
      if (i >= files.length) { closeModal(); S.reading = false; return finish(); }
      var f = files[i++]; prog('Photo ' + i + ' of ' + files.length);
      return Promise.resolve().then(function () { return shrink(f); }).then(function (b64) { return api('read', {image: b64}); }).then(function (j) {
        j.read.events.forEach(function (r) { r.photo = i; rows.push(r); }); if (j.read.notes) notes.push('Photo ' + i + ': ' + j.read.notes);
        return next();
      }, function (e) { notes.push('Photo ' + i + ': ' + errText(e)); return next(); });
    }
    function finish() {
      var have = existingKeys();
      S.importRows = rows.map(function (r) {
        var x = {title: r.title, type: r.type, typeGuessed: r.typeGuessed, date: r.date, st: r.start, et: r.end, allDay: r.allDay, count: r.count, problems: r.problems.slice(), photo: r.photo, vis: r.type === 'personal' ? 'private' : 'team', on: r.ok, source: 'photo'};
        if (x.date && dup(x, have)) { x.on = false; x.problems.unshift('already in your calendar'); }
        return x;
      });
      S.importNotes = notes; S.importFrom = 'photos';
      if (!rows.length) toast(notes.length ? notes[0] : 'No events found in those photos.', 'bad');
      render();
    }
    next();
  }
  function readWords(text) {
    if (S.reading || S.importBusy) return;
    S.reading = true;
    modal('<h3>Reading your words…</h3><div class="spinner"></div><p class="tiny muted">A few seconds.</p>');
    api('readtext', {text: text}).then(function (j) {
      S.reading = false;
      var have = existingKeys(), rows = j.read.events.map(function (r) {
        var x = {title: r.title, type: r.type, typeGuessed: r.typeGuessed, date: r.date, st: r.start, et: r.end, allDay: r.allDay, count: r.count, problems: r.problems.slice(), vis: r.type === 'personal' ? 'private' : 'team', on: r.ok, source: 'manual'};
        if (x.date && dup(x, have)) { x.on = false; x.problems.unshift('already in your calendar'); x.dupe = true; }
        return x;
      });
      if (!rows.length) { closeModal(); return toast(j.read.notes || 'No appointments found in those words.', 'bad'); }
      var clear = rows.filter(function (r) { return r.on && !r.problems.length; }), rest = rows.filter(function (r) { return clear.indexOf(r) < 0 && !r.dupe; }), dupes = rows.filter(function (r) { return r.dupe; }).length;
      var show = function (added) {
        closeModal();
        if (rest.length) { S.importRows = rest; S.importNotes = [(added ? added + ' clear appointment' + (added > 1 ? 's were' : ' was') + ' added already. ' : '') + 'These need a date or time from you: fix, tick and tap Add.'].concat(j.read.notes ? [j.read.notes] : []); S.importFrom = 'words'; render(); }
        else { S.importRows = null; location.hash = '#/'; }
        toast((added ? '✅ Added ' + added + ' appointment' + (added > 1 ? 's' : '') : rest.length ? 'Nothing added yet' : 'Nothing new') + (dupes ? ' · ' + dupes + ' already there' : '') + (rest.length ? ' · ' + rest.length + ' to check' : ''), added ? 'good' : '');
      };
      if (!clear.length) return show(0);
      S.importBusy = true;
      api('import', {events: clear.map(rowToEvent)}).then(function (k) { S.importBusy = false; show(k.added); sync(true); }, function (e) { S.importBusy = false; rest = clear.concat(rest); show(0); toast(errText(e), 'bad'); });
    }, function (e) { S.reading = false; closeModal(); toast(errText(e), 'bad'); });
  }
  function rowToEvent(r) {
    var e = {title: r.title, type: r.type, allDay: r.allDay, vis: r.vis, count: r.count, place: r.place || '', source: r.source, remind: r.allDay ? '' : '30'};
    if (r.allDay) { e.start = r.date; e.end = r.date2 && r.date2 >= r.date ? r.date2 : r.date; }
    else { e.start = new Date(r.date + 'T' + r.st + ':00+08:00').toISOString(); var en = r.et ? Date.parse(r.date + 'T' + r.et + ':00+08:00') : 0; e.end = new Date(en > Date.parse(e.start) ? en : Date.parse(e.start) + 3600e3).toISOString(); }
    return e;
  }
  function dup(x, have) {
    var start = x.allDay ? x.date : x.st ? new Date(x.date + 'T' + x.st + ':00+08:00').toISOString() : '';
    return !!start && (have[start] || []).some(function (t) { return C.similarTitle(t, x.title); });
  }
  function readIcs(file) {
    var fr = new FileReader();
    fr.onload = function () {
      var now = Date.now(), r = C.parseICS(fr.result, now - 30 * DAY, now + 366 * DAY), have = existingKeys();
      if (!r.events.length) return toast('No events in that date range in this file.', 'bad');
      S.importRows = r.events.map(function (e) {
        var x = {title: e.title, type: e.type, typeGuessed: e.typeGuessed, allDay: e.allDay, date: e.allDay ? e.start : dayKey(sMs(e)), st: e.allDay ? '' : hm24(sMs(e)), et: e.allDay ? '' : hm24(eMs(e)), date2: e.allDay ? e.end : '', place: e.place, count: 1, problems: [], vis: e.type === 'personal' ? 'private' : 'team', on: true, source: 'ics'};
        if (e.repeats) x.problems.push('repeating: only the first one is copied');
        if (dup(x, have)) { x.on = false; x.problems.unshift('already in your calendar'); }
        return x;
      });
      S.importNotes = [r.outside ? r.outside + ' events outside 30 days ago – 1 year ahead were left out.' : ''].filter(Boolean); S.importFrom = 'file';
      render();
    };
    fr.readAsText(file);
  }
  function importReview() {
    var rows = S.importRows, on = rows.filter(function (r) { return r.on; }).length, priv = rows.filter(function (r) { return r.on && r.vis === 'private'; }).length;
    return topbar('Check & add', {back: '#/import', right: '<button class="icon-btn" data-act="imp-cancel" aria-label="Cancel">✕</button>'}) + '<main class="import">' +
      '<p class="muted">Found <b>' + rows.length + '</b> event' + (rows.length === 1 ? '' : 's') + '. Rows in red need you: fix the date / time, then tick. Unclear rows are never added by themselves.</p>' +
      (S.importNotes && S.importNotes.length ? '<div class="note">' + S.importNotes.map(esc).join('<br>') + '</div>' : '') +
      '<div class="row"><button class="btn tiny ghost" data-act="imp-all" data-v="private">🔒 All only me</button><button class="btn tiny ghost" data-act="imp-all" data-v="team">👥 All team</button></div>' +
      rows.map(function (r, i) {
        var bad = !r.date || (!r.allDay && !r.st);
        return '<div class="imp' + (bad ? ' bad' : '') + (r.on ? ' on' : '') + '" data-i="' + i + '">' +
          '<label class="tick"><input type="checkbox" data-imp="on"' + (r.on ? ' checked' : '') + '></label><div class="grow">' +
          '<input class="it" data-imp="title" value="' + esc(r.title) + '" maxlength="120">' +
          '<div class="irow"><input type="date" data-imp="date" value="' + esc(r.date) + '">' + (r.allDay ? '<span class="pill grey">All day</span>' : '<input type="time" data-imp="st" value="' + esc(r.st) + '"><input type="time" data-imp="et" value="' + esc(r.et) + '">') + '<button class="link tiny" data-act="imp-allday">' + (r.allDay ? 'set time' : 'all day') + '</button></div>' +
          '<div class="irow"><select data-imp="type">' + C.TYPE_ORDER.map(function (t) { return '<option value="' + t + '"' + (r.type === t ? ' selected' : '') + '>' + T(t).emoji + ' ' + T(t).label + '</option>'; }).join('') + '</select>' +
          '<button class="vis-t" data-act="imp-vis">' + (r.vis === 'private' ? '🔒 Only me' : '👥 Team') + '</button></div>' +
          (r.problems.length || r.typeGuessed ? '<small class="probs">' + esc(r.problems.concat(r.typeGuessed && r.problems.indexOf('type?') < 0 ? ['type guessed'] : []).join(' · ')) + (r.photo ? ' · photo ' + r.photo : '') + '</small>' : (r.photo ? '<small class="muted tiny">photo ' + r.photo + '</small>' : '')) +
          '</div></div>';
      }).join('') +
      '<div class="sticky-actions"><button class="btn primary big" data-act="imp-go"' + (on && !S.importBusy ? '' : ' disabled') + '>Add ' + on + ' event' + (on === 1 ? '' : 's') + (priv ? ' (' + priv + ' private)' : '') + '</button></div></main>';
  }
  function importGo() {
    var list = [], blocked = 0;
    S.importRows.forEach(function (r) {
      if (!r.on) return;
      if (!r.date || (!r.allDay && !r.st) || !r.title.trim()) { blocked++; return; }
      list.push(rowToEvent(r));
    });
    if (blocked) return toast(blocked + ' ticked row' + (blocked > 1 ? 's need' : ' needs') + ' a date and time first.', 'bad');
    var priv = list.filter(function (e) { return e.vis === 'private'; }).length;
    if (S.importBusy) return;
    confirmBox('Add ' + list.length + ' events?', (list.length - priv) + ' visible to the team, ' + priv + ' only you (team sees "Busy"). Duplicates are skipped.', 'Add').then(function (y) {
      if (!y || S.importBusy) return;
      S.importBusy = true;   // one tap = one upload: the button is locked and a progress box covers the screen until the server answers
      modal('<h3>Adding ' + list.length + ' event' + (list.length === 1 ? '' : 's') + '…</h3><div class="spinner"></div><p class="tiny muted">Please keep the app open. This takes a few seconds.</p>');
      api('import', {events: list}).then(function (j) {
        S.importBusy = false; closeModal(); S.importRows = null;
        toast('Added ' + j.added + (j.skipped ? ', ' + j.skipped + ' already there' : '') + (j.bad ? ', ' + j.bad + ' unusable' : ''), 'good');
        location.hash = '#/'; return sync(true);
      }, function (e) {
        // no answer (weak signal): the events may have been added anyway. Check before letting them tap Add again.
        sync(true).catch(function () {}).then(function () {
          S.importBusy = false; closeModal();
          var have = existingKeys(), done = 0;
          (S.importRows || []).forEach(function (r) { if (r.on && r.date && dup(r, have)) { r.on = false; done++; if (r.problems.indexOf('already in your calendar') < 0) r.problems.unshift('already in your calendar'); } });
          render();
          toast(done ? done + ' were added before the connection dropped (now unticked). Tap Add again only for the rest.' : errText(e) + ' Nothing was added. Try again when the signal is better.', 'bad');
        });
      });
    });
  }

  /* ---------- router + render ---------- */
  function route() { return (location.hash || '#/').slice(1); }
  var lastRoute = '';
  /* ---------- REDEFINE Prospecting link: #/link-prospecting?code=... (from Prospecting → Me → Connected apps) ---------- */
  /* REDEFINE Meeting App link: #/link-meeting?code=... (from the Meeting App: ☰ Menu → Connect my REDEFINE Calendar) */
  function catchMsLink() {
    var m = /^#\/?link-meeting\?(.*)$/.exec(location.hash); if (!m) return false;
    var code = (new URLSearchParams(m[1]).get('code') || '').replace(/[^a-z0-9]/gi, '').slice(0, 40);
    if (code) { LS.set('mslink', code); S.fullAt = 0; }
    history.replaceState(null, '', location.pathname + location.search + '#/me');
    return true;
  }
  function linkMs(code) {
    LS.del('mslink');
    return api('mslink', {code: code}).then(function (r) {
      toast('✅ Connected to REDEFINE Meeting App' + (r.changed ? ' · ' + r.changed + ' appointment(s) added' : '') + '. Kick Start appointments now come in by themselves.', 'good');
      return quietSync(true);
    }, function (e) { toast(errText(e), 'bad'); });
  }
  function meetingCard() {
    var on = me().msLinked;
    return '<div class="card"><h4>🎓 REDEFINE Meeting App</h4>' + (on
      ? '<p class="ok-t">✅ Connected. 90 Days Kick Start weekly appointments come in by themselves as 👥 Meeting / training (not counted in A/O/P), and move or disappear when they change there.</p><div class="row"><button class="btn ghost" data-act="mspull">Update now</button><button class="btn ghost" data-act="msunlink">Disconnect</button></div>'
      : '<p class="tiny muted">In the Meeting App: ☰ Menu → Connect my REDEFINE Calendar. It opens here and connects itself.</p>') + '</div>';
  }
  function catchPrLink() {
    catchMsLink();
    var m = /^#\/?link-prospecting\?(.*)$/.exec(location.hash); if (!m) return;
    var code = (new URLSearchParams(m[1]).get('code') || '').replace(/[^a-z0-9]/gi, '').slice(0, 60);
    if (code) { LS.set('prlink', code); S.fullAt = 0; }
    history.replaceState(null, '', location.pathname + location.search + '#/me');
  }
  function linkPr(code) {
    LS.del('prlink');
    return api('prlink', {code: code}).then(function (r) {
      toast('✅ Connected to REDEFINE Prospecting' + (r.changed ? ' · ' + r.changed + ' event(s) added' : '') + '. Calls and appointments now come in by themselves.', 'good');
      return quietSync(true);
    }, function (e) { toast(errText(e), 'bad'); });
  }
  function prospectingCard() {
    var on = me().prLinked;
    return '<div class="card"><h4>📒 REDEFINE Prospecting</h4>' + (on
      ? '<p class="ok-t">✅ Connected. 📞 Called, 📅 Set appointment and ☕ Appointment done from Prospecting come in by themselves as private events (they count on the board).</p><div class="row"><button class="btn ghost" data-act="prpull">Update now</button><button class="btn ghost" data-act="prunlink">Disconnect</button></div>'
      : '<p class="tiny muted">In Prospecting → Me → Connected apps → Connect REDEFINE Calendar. It opens here and connects itself. Or paste the code:</p><div class="row"><input id="prcodein" placeholder="Paste the code" style="flex:1;min-width:150px;font-family:monospace"><button class="btn primary" data-act="prconnect">Connect</button></div>') + '</div>';
  }

  function render() {
    catchPrLink();
    if (HOLD || (PG && PG.drag)) { S.renderLater = true; return; }   // never swap the screen while someone is holding 🎤 (their finger would lose the button)
    if (!S.token) { $app.innerHTML = CFG.loginApi ? rlScreen() : signInScreen(); return; }
    if (!S.data) { $app.innerHTML = topbar('REDEFINE Calendar') + '<main><p class="empty">Loading your team…</p></main>'; return; }
    S.drawnAt = Date.now(); celebrate();
    var r = route(), parts = r.split('/').filter(Boolean), html;
    var active = document.activeElement, typing = active && /INPUT|TEXTAREA|SELECT/.test(active.tagName) && $app.contains(active);
    if (typing && active.closest('#todoadd')) {   // quick to-do entry: refresh the boxes, keep the cursor and what is typed
      var keepT = active.value, keepN = active.name;
      setTimeout(function () { var el = document.querySelector('#todoadd [name="' + keepN + '"]'); if (el && el.type !== 'checkbox') { el.value = keepT; el.focus(); } }, 0);
    } else if (typing && r === lastRoute) {   // don't wipe what someone is typing: only refresh the live lists
      var live = $app.querySelector('[data-live]');
      if (live && live.dataset.live === 'comments') live.innerHTML = commentList((S.data.msgs || []).filter(function (m) { return m.to === 'ev:' + parts[1] && m.kind !== 'cheer' && m.kind !== 'rsvp'; }));
      return;
    }
    /* link from another REDEFINE app (e.g. On Field follow-up): #/new?t=title&d=YYYY-MM-DD&s=HH:MM&n=notes opens a pre-filled New event; nothing is saved until the agent taps Add */
    if (/^new(\?|$)/.test(parts[0] || '')) {
      var qs = new URLSearchParams(r.split('?')[1] || '');
      history.replaceState(null, '', location.pathname + location.search + '#/');
      var chX = ($app.querySelector('.chips') || {}).scrollLeft || 0; lastRoute = '/'; $app.innerHTML = calendarScreen(); if (chX && $app.querySelector('.chips')) $app.querySelector('.chips').scrollLeft = chX; markMicBusy();
      setTimeout(function () { editor(null, {title: qs.get('t'), date: qs.get('d'), time: qs.get('s'), notes: qs.get('n')}); }, 30);
      return;
    }
    if (parts[0] === 'e' && parts[1]) html = eventScreen(parts[1]);
    else if (parts[0] === 'feed' || parts[0] === 'chat') html = feedScreen();
    else if (parts[0] === 'stats') html = statsScreen();
    else if (parts[0] === 'me') html = meScreen();
    else if (parts[0] === 'members') html = membersScreen();
    else if (parts[0] === 'myunit') html = myUnitScreen();
    else if (parts[0] === 'import') html = importScreen();
    else if (parts[0] === 'confirm') html = confirmScreen();
    else if (parts[0] === 'invites') html = invitesScreen();
    else if (parts[0] === 'teamevents') html = teamEventsScreen();
    else if (parts[0] === 'todo') html = todoScreen();
    else if (parts[0] === 'voicecheck') html = voiceCheckScreen();
    else if (parts[0] === 'search') { html = searchScreen(); setTimeout(searchMount, 0); }
    else if (parts[0] === 'besttime') html = bestTimeScreen();
    else if (parts[0] === 'psupload') html = psUploadScreen();
    else if (parts[0] === 'themes') html = themesScreen();
    else if (parts[0] === 'report') html = reportScreen(parts[1]);
    else html = calendarScreen();
    var y = r === lastRoute ? $scroll.scrollTop : 0;   // only #scroll scrolls; the frame (body) never moves
    var chipsEl = $app.querySelector('.chips'), chipsX = chipsEl ? chipsEl.scrollLeft : 0;
    $app.innerHTML = html; lastRoute = r;
    if (chipsX) { var ch2 = $app.querySelector('.chips'); if (ch2) ch2.scrollLeft = chipsX; }
    $scroll.scrollTop = y; markMicBusy(); segPills(); if (S.view === 'agenda' && !parts[0]) { placeNowLine(); if (S.wantNow > Date.now()) scrollToNow(); }
    if (parts[0] === 'e' && parts[2] === 'c' && y === 0) { var cm = $app.querySelector('.comments'); if (cm) setTimeout(function () { cm.scrollIntoView({block: 'start'}); }, 30); }
  }

  /* ---------- taps ---------- */
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-act]'); if (!b || b.tagName === 'FORM' || b.tagName === 'INPUT') return;
    var a = b.dataset.act, today = dayKey(Date.now());
    if (a === 'close-modal') return closeModal();
    if (/^rl-/.test(a)) {
      ev.preventDefault();
      if (a === 'rl-continue') { RL.rltoken = rlStored(); b.disabled = true; return rlFinish().catch(function () { b.disabled = false; }); }
      if (a === 'rl-old') { RL.step = 'oldacct'; return render(); }
      if (a === 'rl-back') { RL.step = 'choose'; return render(); }
      if (a === 'rl-restart') { RL.step = 'login'; RL.rltoken = ''; return render(); }
      if (a === 'rl-new') { b.disabled = true; return rlFinish({create: true}).catch(function () { b.disabled = false; }); }
      if (a === 'rl-oldway') { RL.old = true; return render(); }
      if (a === 'rl-newway') { RL.old = false; return render(); }
    }
    if (a === 'sclear') { SR.q = ''; SR.res = null; LS.set('searchQ', ''); var si = document.getElementById('sq'); if (si) { si.value = ''; si.focus(); } var sb = document.getElementById('sres'); if (sb) sb.innerHTML = searchResults(); return; }
    if (a === 'btquick') { var tq = dayKey(Date.now()); S.btOpt.from = tq; S.btOpt.to = addDays(tq, +b.dataset.n); return render(); }
    if (a === 'btopt') { S.btOpt[b.dataset.k] = b.dataset.k === 'when' ? b.dataset.v : +b.dataset.v; return render(); }
    if (a === 'btset') {
      var bs = b.dataset.s, be = b.dataset.e, bo = S.btOpt || {}, chosen = bo.who === 'pick' ? (bo.ids || []).filter(function (id) { return id !== me().id; }) : null;
      return editor(null, {date: dayKey(Date.parse(bs)), time: hm24(Date.parse(bs)), ev: chosen ? {all: false, type: 'meeting', start: bs, end: be, with: chosen} : {all: true, type: 'meeting', start: bs, end: be}});
    }
    if (a === 'btwhoall') { S.btOpt.who = 'all'; return render(); }
    if (a === 'btwhopick') { S.btOpt.who = 'pick'; return render(); }
    if (a === 'btwhonone') { S.btOpt.ids = []; return render(); }
    if (a === 'btwho') { var bi = S.btOpt.ids || (S.btOpt.ids = []), bx = bi.indexOf(b.dataset.id); if (bx >= 0) bi.splice(bx, 1); else bi.push(b.dataset.id); return render(); }
    if (a === 'open-ask') return openAsk();
    if (a === 'vcheck') return send('checked', {id: b.dataset.id}, '✓ Checked');
    if (a === 'vdel') return confirmBox('Delete this entry?', 'It is removed from your calendar.', 'Delete', true).then(function (y) { if (y) send('del', {id: b.dataset.id}, 'Deleted'); });
    if (a === 'feedget' || a === 'feedreset' || a === 'feedoff') {
      var go = function () { api('feed', a === 'feedreset' ? {reset: true} : a === 'feedoff' ? {off: true} : {}).then(function (j) { S.feedTok = j.feed; render(); if (a === 'feedreset') toast('New link made. Subscribe again with it on your other calendars.', 'good'); }, function (e) { toast(errText(e), 'bad'); }); };
      if (a === 'feedget') return go();
      return confirmBox(a === 'feedreset' ? 'Make a new link?' : 'Turn off the subscription?', a === 'feedreset' ? 'The old link stops working. Calendars that use it will stop updating until you subscribe with the new one.' : 'Apple / Google Calendar will stop getting your appointments.', a === 'feedreset' ? 'New link' : 'Turn off', a === 'feedoff').then(function (y) { if (y) go(); });
    }
    if (a === 'feedcopy') { var fu = feedUrl(S.feedTok); return (navigator.clipboard ? navigator.clipboard.writeText(fu) : Promise.reject()).then(function () { toast('Link copied 📋', 'good'); }, function () { toast('Press and hold the link box to copy it.', 'bad'); }); }
    if (a === 'poster') { var pt = activeTheme(); if (!pt || !pt.poster) return; return mediaUrl(pt.poster).then(function (u) { if (u) modal('<img class="poster-full" src="' + u + '" alt="Poster"><div class="row end"><button class="btn primary" data-act="close-modal">Close</button></div>'); }); }
    if (a === 'themes-on') return api('themeson', {on: b.dataset.v === '1'}).then(function (j) { S.themeList.themesOn = j.themesOn; quietSync(true); render(); toast(j.themesOn ? '🎉 Themes on for everyone' : 'Back to the normal look', 'good'); }, function (e) { toast(errText(e), 'bad'); });
    if (a === 'theme-new') return themeEditor(null);
    if (a === 'theme-edit') return themeEditor(S.themeList.themes.filter(function (t) { return t.id === b.dataset.id; })[0]);
    if (a === 'theme-preview') { if (S.previewTheme && S.previewTheme.id === b.dataset.id) { S.previewTheme = null; celebrate(); return render(); } var tp = S.themeList.themes.filter(function (t) { return t.id === b.dataset.id; })[0]; S.previewTheme = Object.assign({}, tp, {preview: true, who: tp.occasion === 'birthday' ? [me()] : null}); celebrate(); render(); return toast('Preview on this device. Tap 👀 Preview again to stop.', 'good'); }
    if (a === 'theme-del') return confirmBox('Delete this theme?', 'Its poster and music are deleted too.', 'Delete', true).then(function (y) { if (y) api('themedel', {id: b.dataset.id}).then(function () { S.themeList = null; quietSync(true); render(); }, function (e) { toast(errText(e), 'bad'); }); });
    if (a === 'tour') { location.hash = '#/'; return setTimeout(function () { tour(0); }, 200); }
    if (a === 'pinchange') return askNewPin(true);
    if (a === 'todotab') { S.todoTab = b.dataset.v; return render(); }
    if (a === 'noop') return;
    if (a === 'todo-new') return todoSheet(null, b.dataset.q);
    if (a === 'todo-edit') { var te = todos().filter(function (x) { return x.id === b.dataset.id; })[0]; return te ? todoSheet(te) : null; }
    if (a === 'note-new') return noteSheet(null);
    if (a === 'note-edit') { var ne = todos().filter(function (x) { return x.id === b.dataset.id; })[0]; return ne ? noteSheet(ne) : null; }
    if (a === 'todo-del') { var tdid = b.dataset.id; return confirmBox('Delete this?', 'It will be removed from all your devices.', 'Delete', true).then(function (y) { if (y) { closeModal(); send('tododel', {id: tdid}, 'Deleted'); } }); }

    if (a === 'todoshowdone') { S.showDone = !S.showDone; return render(); }
    if (a === 'todotick') { var tx = todos().filter(function (x) { return x.id === b.dataset.id; })[0]; if (!tx) return; var was = tdDone(tx); return send('todo', {item: {id: tx.id, text: tx.text, q: tx.q, due: tx.due, at: tx.at || '', daily: tx.daily || '', done: !was}}, was ? '' : tx.daily ? '✅ Done for ' + repWord(tx.daily) + '!' : '✅ Done!'); }
    if (a === 'todo-x') {
      var tz = todos().filter(function (x) { return x.id === b.dataset.id; })[0]; if (!tz) return;
      if (tz.daily) return confirmBox('Delete this routine?', '"' + tz.text + '" will stop coming back (' + repText(tz.daily).toLowerCase() + ').', 'Delete', true).then(function (y) { if (y) send('tododel', {id: tz.id}, 'Deleted'); });
      return send('tododel', {id: tz.id}, '🗑️ Deleted');
    }

    if (a === 'goalp') { S.goalP = +b.dataset.i; return render(); }
    if (a === 'central-link') {   // owner: type the agent's phone number once; it must match the login list
      var lp = window.prompt('Type this person\'s phone number (as in the REDEFINE login list):');
      if (lp) send('centrallink', {memberId: b.dataset.id, phone: lp}, '🔗 Linked to login');
      return;
    }
    if (a === 'goalsave') { var gv = (document.getElementById('goalin') || {}).value || ''; if (gv !== '' && !(+gv >= 0)) return toast('Type the ANP goal in RM.', 'bad'); S.prog = null; return send('goal', {key: b.dataset.key, anp: gv === '' ? '' : Math.round(+gv)}, gv === '' ? 'Goal removed' : '🎯 Goal saved'); }
    if (a === 'bdaysave') { var bv = (document.getElementById('bdayin') || {}).value || ''; if (!bv) return toast('Pick your birthday first.', 'bad'); return send('profile', {bday: bv}, '🎂 Birthday saved'); }
    if (a === 'bdayclear') return send('profile', {bday: ''}, 'Removed');
    if (a === 'person-del') return confirmBox('Remove this?', 'It will no longer repeat every year.', 'Remove', true).then(function (y) { if (y) send('del', {id: b.dataset.id}, 'Removed'); });
    if (a === 'filter' && b.dataset.id === 'pick') return pickMerge();
    if (a === 'filter' && Date.now() - CHIPDRAG.ended < 500) return;   // the end of a press-and-hold move is not a tap
    if (a === 'filter') { S.filter = b.dataset.id; LS.set('filter', S.filter); return render(); }
    if (a === 'kind') { S.kind = b.dataset.k; LS.set('kind', S.kind); return render(); }
    if (a === 'wx') return openWeather();
    if (a === 'wxloc') { LS.del('wxDenied'); WXL = null; LS.del('wxLoc'); closeModal(); toast('📍 Finding your location…'); return loadWeather(true, true, true); }
    if (a === 'morning') return openMorning();
    if (a === 'morning-ok') { LS.set('morning', dayKey(Date.now())); closeModal(); return render(); }
    if (a === 'merge-keep') { var mk = keptMerges(); if (mk.indexOf(b.dataset.id) < 0) mk.push(b.dataset.id); setKept(mk); toast('Kept. It stays on your chips.', 'good'); return render(); }
    if (a === 'merge-x') { setKept(keptMerges().filter(function (x) { return x !== b.dataset.id; })); if (S.filter === 'me+' + b.dataset.id) { S.filter = 'me'; LS.set('filter', 'me'); } return render(); }
    if (a === 'merge') { closeModal(); S.filter = 'me+' + b.dataset.id; LS.set('filter', S.filter); return render(); }
    if (a === 'merge-go') { var picked = Array.prototype.map.call(document.querySelectorAll('#mpick .wp.on'), function (x) { return x.dataset.id; }); if (!picked.length) return toast('Tick at least one person.', 'bad'); closeModal(); S.filter = 'me+' + picked.join('.'); LS.set('filter', S.filter); return render(); }
    if (a === 'partner') {
      var pa = b.dataset.do, pid = b.dataset.id || (document.getElementById('ptn') || {}).value;
      if (pa === 'request' && !pid) return toast('Pick your partner first.', 'bad');
      var pmsg = {request: 'Send a link request to ' + mem(pid).name + '? Once they accept, you both see each other\'s private events.', accept: 'Link calendars with ' + mem(pid).name + '? You will both see each other\'s private events.', unlink: 'Unlink from ' + mem(me().partner).name + '? Your private events become private again for both of you.'}[pa];
      var go = function () { return send('partner', {action: pa, id: pid}, {request: 'Request sent 💌', accept: 'Linked 💑', decline: 'Declined', cancel: 'Request cancelled', unlink: 'Unlinked'}[pa]); };
      return pmsg ? confirmBox('Partner calendar', pmsg, pa === 'unlink' ? 'Unlink' : 'Yes', pa === 'unlink').then(function (y) { if (y) go(); }) : go();
    }
    if (a === 'view') { if (S.view === b.dataset.v) return; S.view = b.dataset.v; LS.set('view', S.view); if (S.view === 'agenda') S.agWeek = mondayOf(S.sel || today); if (S.view === 'day' && !S.dayView) S.dayView = S.sel || today; return withMotion('fade', render); }
    if (a === 'sel' && S.view === 'month' && S.sel === b.dataset.k) return openDay(b.dataset.k);
    if (a === 'sel') { S.sel = b.dataset.k; var p = P(keyMs(S.sel)); if (p.m !== S.cursor.m) { S.cursor = {y: p.y, m: p.m}; quietSync(); } return render(); }
    if (a === 'month') return slideTo(+b.dataset.d);
    if (a === 'day') return slideTo(+b.dataset.d);
    if (a === 'week') return slideTo(+b.dataset.d);
    if (a === 'today') { var t = P(Date.now()); S.cursor = {y: t.y, m: t.m}; S.sel = today; S.agWeek = mondayOf(today); S.dayView = today; render(); if (S.view === 'agenda') { placeNowLine(); S.wantNow = Date.now() + 2500; scrollToNow(); } return quietSync(); }
    if (a === 'new') return editor(null);
    if (a === 'ag-new') { closeModal(); S.sel = b.dataset.k; return editor(null); }
    if ((a === 'edit' || a === 'out' || a === 'cheer' || a === 'invite' || a === 'rsvp') && /^tmp/.test(b.dataset.id || '')) return toast('Still saving… one moment.');
    if (a === 'edit') {
      var eid = String(b.dataset.id || '').split('~')[0], occ = String(b.dataset.id || '').split('~')[1] || '', base = rawEvents().filter(function (e) { return e.id === eid; })[0];
      if (base && base.rep) return editor(base, {occ: occ || dayKey(sMs(base))});
      return editor(base);
    }
    if (a === 'dup') {   // same details as a NEW event: change the date / time and tap Add
      var src = events().filter(function (x) { return x.id === b.dataset.id; })[0]; if (!src || src.busy) return;
      var mineSrc = src.ownerId === me().id;
      return editor(null, {date: dayKey(sMs(src)), ev: {title: src.title, type: src.type, allDay: !!src.allDay, start: src.start, end: src.end, place: src.place || '', notes: String(src.notes || '').replace(/\n?🎤 You said:[\s\S]*$/, '').slice(0, 1500), vis: src.vis, all: mineSrc && !!src.all,
        with: mineSrc ? (src.with || []).slice() : [], remind: src.remind || '30', count: src.count || 1, jfKind: src.jfKind || '', agentId: mineSrc ? src.agentId || '' : ''}, dup: true});
    }
    if (a === 'out') return setOutcome(b.dataset.id, b.dataset.v);
    if (a === 'postpone') { var pe = events().filter(function (x) { return x.id === b.dataset.id; })[0]; if (pe) postponeBox(pe, false); return; }
    if (a === 'cheer') return send('send', {to: 'ev:' + b.dataset.id, kind: 'cheer'});
    if (a === 'invite') {
      var iv = b.dataset.v, go = function () { return send('rsvp', {id: b.dataset.id, answer: iv}, iv === 'yes' ? '✅ Accepted. It is on your calendar.' : 'Rejected. Removed from your calendar.'); };
      return iv === 'no' ? confirmBox('Reject this invitation?', 'It will disappear from your calendar and the owner will be told. You can still accept later from the event link.', 'Reject', true).then(function (y) { if (y) go(); }) : go();
    }
    if (a === 'cr-send' || a === 'cr-copy') { var cr = events().filter(function (x) { return x.id === b.dataset.id; })[0]; if (cr) { if (a === 'cr-send') waSend(custText(cr)); else copyText(custText(cr)); } return; }
    if (a === 'sy-send' || a === 'sy-copy') { var sy = events().filter(function (x) { return x.id === b.dataset.id; })[0]; if (sy) { if (a === 'sy-send') waSend(seeYouText(sy)); else copyText(seeYouText(sy)); } return; }
    if (a === 'wa-send') { closeModal(); var ws = events().filter(function (x) { return x.id === b.dataset.id; })[0]; if (ws) waSend(teamShareText(ws)); return; }
    if (a === 'wa-team') { var we = events().filter(function (x) { return x.id === b.dataset.id; })[0]; if (we) copyText(teamShareText(we)); return; }
    if (a === 'rsvp') return send('rsvp', {id: b.dataset.id, answer: b.dataset.v}, b.dataset.v === 'yes' ? '✅ See you there!' : b.dataset.v === 'no' ? 'Noted: can\'t go' : 'Answer cleared');
    if (a === 'unit-pick') {
      var um = mem(b.dataset.id), uon = um.unit !== me().id, uh = um.unit && heads().filter(function (h) { return h.id === um.unit; })[0];
      var ugo = function () { send('myunit', {id: um.id, on: uon}, uon ? shortName(um) + ' is in your unit' : shortName(um) + ' removed from your unit'); };
      if (uon && uh && uh.id !== me().id) return confirmBox('Move ' + um.name + '?', 'They are in ' + shortName(uh) + '’s unit now. Move them to your unit?', 'Move').then(function (y) { if (y) ugo(); });
      return ugo();
    }
    if (a === 'goto-day') { var gk = b.dataset.k, gp = P(keyMs(gk)); S.sel = gk; S.dayView = gk; S.agWeek = mondayOf(gk); S.cursor = {y: gp.y, m: gp.m}; if (route() === '/' || route() === '') render(); else location.hash = '#/'; return quietSync(); }
    if (a === 'scope') { S.statsScope = b.dataset.s; LS.set('statsScope', S.statsScope); return render(); }
    if (a === 'figscope') { S.figScope = b.dataset.s; return render(); }
    if (a === 'netretry') {
      b.disabled = true; b.textContent = 'Checking…'; dropFrozen(true); syncGen++; syncing = null;
      return sync(true).then(function () { render(); toast(S.online && !outbox().length ? '✅ Back online.' : S.online ? 'Online. Still sending changes…' : '📴 ' + (S.netWhy || 'Still no connection.'), S.online ? 'good' : 'bad'); },
        function (e) { render(); toast((e && e.code === 'network' ? '📴 ' : '⚠️ ') + (S.netWhy || errText(e)), 'bad'); });
    }
    if (a === 'pssave' || a === 'pslink') {
      var pt = document.getElementById('ps-paste'), pl = document.getElementById('ps-label');
      var links = {}; document.querySelectorAll('select[data-psname]').forEach(function (x) { if (x.value) links[x.dataset.psname] = x.value; });
      var text = a === 'pslink' ? S.psText : (pt && pt.value || '');
      if (a === 'pslink' && !Object.keys(links).length) return toast('Choose a name first, or leave them skipped.');
      var rows = C.psParse(text);
      if (!rows.length) { toast('No figures found. Paste the table with one agent per line.', 'bad'); if (pt) { pt.classList.add('shake'); setTimeout(function () { pt.classList.remove('shake'); }, 400); } return; }
      if (pl) LS.set('psLabel', pl.value.trim());
      b.disabled = true;
      return api('psput', {rows: a === 'pslink' ? rows.filter(function (r) { return links[r.name]; }) : rows, links: links, label: pl ? pl.value.trim() : LS.get('psLabel', '')}).then(function (r) {
        S.psText = text; S.psRes = a === 'pslink' ? {saved: r.saved, unmatched: S.psRes.unmatched.filter(function (n) { return !links[n]; }), matched: r.matched} : r;
        toast('✅ Saved for ' + r.saved + ' agent' + (r.saved === 1 ? '' : 's'), 'good');
        return quietSync(true).then(function () { render(); }, function () { render(); });
      }, function (e) { b.disabled = false; toast(errText(e), 'bad'); });
    }
    if (a === 'period') { S.statsPeriod = b.dataset.p; LS.set('statsPeriod', S.statsPeriod); return render(); }
    if (a === 'report') return copyReport();
    if (a === 'csv') return downloadCsv();
    if (a === 'copy-close') { var dd = statsData(S.statsPeriod); if (!dd.events) return; return copyText(closeList(dd.events, dd.r, statsScope()).text); }
    if (a === 'push') return enablePush();
    if (a === 'pushfix') return repairPush(true).then(render);
    if (a === 'prconnect') { var pc = (($app.querySelector('#prcodein') || {}).value || '').replace(/[^a-z0-9]/gi, ''); if (!pc) return toast('Paste the code from Prospecting first', 'bad'); return linkPr(pc); }
    if (a === 'prpull') return api('prpull').then(function (x) { toast(x.changed ? x.changed + ' event(s) updated from Prospecting' : 'Up to date with Prospecting', 'good'); return quietSync(true); }, function (e) { toast(errText(e), 'bad'); });
    if (a === 'mspull') return api('mspull').then(function (x) { toast(x.changed ? x.changed + ' appointment(s) updated from the Meeting App' : 'Up to date with the Meeting App', 'good'); return quietSync(true); }, function (e) { toast(errText(e), 'bad'); });
    if (a === 'msunlink') return confirmBox('Disconnect REDEFINE Meeting App?', 'Kick Start appointments stop coming in, and the ones still ahead are taken off this calendar.', 'Disconnect').then(function (y) { if (y) return api('msunlink').then(function () { toast('Disconnected'); return quietSync(true); }); });
    if (a === 'prunlink') return confirmBox('Disconnect REDEFINE Prospecting?', 'New calls and appointments will stop coming in. Events already here stay.', 'Disconnect').then(function (y) { if (y) return api('prunlink').then(function () { toast('Disconnected'); return quietSync(true); }); });
    if (a === 'pushtest15') { toast('Lock your phone now. A pop-up should arrive in about 15 seconds.'); return api('pushtest', {delay: 15}).catch(function () {}); }
    if (a === 'pushtest') return api('pushtest').then(function () { toast('Sent. It should pop up in a few seconds.'); }, function (e) { toast(errText(e), 'bad'); });
    if (a === 'pushoff') return api('pushoff', {pushToken: LS.get('pushToken', '')}).then(function () { LS.del('pushToken'); toast('Pop-ups off for this phone'); render(); });
    if (a === 'install') return modal(installHelp(false));
    if (a === 'color') return send('profile', {color: b.dataset.c});
    if (a === 'short') { var sv = (document.getElementById('shortin') || {}).value || ''; if (!sv.trim()) return toast('Type a short name first.', 'bad'); return send('profile', {short: sv.trim()}, 'Saved: the team now sees you as ' + sv.trim()); }
    if (a === 'signout') return confirmBox('Sign out?', (CFG.loginApi ? 'You will need your phone, email and REDEFINE PIN to sign in again on this phone.' : 'You will need the team code, your name and PIN to sign in again on this phone.'), 'Sign out', true).then(function (y) { if (y) api('signout', {pushToken: LS.get('pushToken', '')}).catch(function () {}).then(function () { signOutLocal(); }); });
    if (a === 'mem' && b.dataset.do === 'reset') {
      var rw = mem(b.dataset.id);
      return confirmBox('Reset PIN?', 'Give ' + rw.name + ' a temporary PIN? They choose a new one when they sign in. Phones already signed in stay signed in.', 'Reset').then(function (y) {
        if (!y) return; api('member', {id: rw.id, reset: true}).then(function (j) { modal('<h3>🔑 Temporary PIN</h3><p>Tell <b>' + esc(rw.name) + '</b>:</p><p class="bigpin">' + j.tempPin + '</p><p class="tiny muted">Name to type: <b>' + esc(rw.name) + '</b>. They will choose a new PIN right after signing in. This PIN is shown only once.</p><div class="row end"><button class="btn primary" data-act="close-modal">Done</button></div>'); }, function (e) { toast(errText(e), 'bad'); });
      });
    }
    if (a === 'mem') {
      var who = mem(b.dataset.id), d = b.dataset.do;
      var txt = d === 'remove' ? 'Remove ' + who.name + '? They are signed out on every phone. Their events stay.' : d === 'back' ? 'Let ' + who.name + ' sign in again?' : 'Make ' + who.name + ' ' + (d === 'leader' ? 'a leader? Leaders see ANP and ratios of everyone.' : 'an agent?');
      return confirmBox('Please confirm', txt, d === 'remove' ? 'Remove' : 'Yes', d === 'remove').then(function (y) { if (y) send('member', d === 'remove' ? {id: who.id, active: false} : d === 'back' ? {id: who.id, active: true} : {id: who.id, role: d}, 'Done'); });
    }
    if (a === 'imp-cancel') { S.importRows = null; location.hash = '#/import'; return render(); }
    if (a === 'imp-all') { S.importRows.forEach(function (r) { r.vis = b.dataset.v; }); return render(); }
    if (a === 'imp-go') return importGo();
    var row = b.closest('.imp');
    if (row) {
      var r = S.importRows[+row.dataset.i];
      if (a === 'imp-vis') { r.vis = r.vis === 'private' ? 'team' : 'private'; return render(); }
      if (a === 'imp-allday') { r.allDay = !r.allDay; return render(); }
    }
    if (b.dataset.mid) return;
  });
  function fileChosen(t) {
    if (!t.files || !t.files.length) return false;
    if (t.dataset.act === 'pick-photo') { uploadPhoto(t.files[0]); t.value = ''; return true; }
    if (t.dataset.act === 'pick-photos') { readPhotos(t.files); t.value = ''; return true; }
    if (t.dataset.act === 'pick-ics') { readIcs(t.files[0]); t.value = ''; return true; }
    return false;
  }
  document.addEventListener('click', function (ev) {
    var t = ev.target;
    if (!t || t.tagName !== 'INPUT' || t.type !== 'file' || t._fc) return;
    t._fc = 1; t.addEventListener('change', function () { if (fileChosen(t)) t._picked = 1; });
  }, true);
  document.addEventListener('change', function (ev) {
    var t = ev.target;
    if (t.dataset.act === 'place') {
      var pv = t.value, pm = mem(t.dataset.id), body = pv.indexOf('r:') === 0 ? {id: pm.id, rank: pv.slice(2)} : {id: pm.id, rank: '', unit: pv.slice(2)};
      var msg = body.rank === 'gm' ? shortName(pm) + ' is now a GM' : body.rank === 'um' ? shortName(pm) + ' now leads a unit' : body.unit ? shortName(pm) + ' is in ' + shortName(mem(body.unit)) + (mem(body.unit).rank === 'gm' ? ' (GM direct)' : ' unit') : 'Unit cleared for ' + shortName(pm);
      if (pm.rank === 'um' && !body.rank && members().some(function (x) { return x.unit === pm.id; })) return confirmBox('Stop ' + pm.name + ' leading a unit?', 'Their agents will show "unit not set" until you give them a unit again.', 'Yes').then(function (y) { if (y) send('member', body, msg); else render(); });
      return send('member', body, msg);
    }
    if (t._picked) { t._picked = 0; return; }   // already handled on the input itself
    if (fileChosen(t)) return;
    var row = t.closest && t.closest('.imp');
    if (row && t.dataset.imp) {
      var r = S.importRows[+row.dataset.i], k = t.dataset.imp;
      if (k === 'on') r.on = t.checked; else r[k] = t.value;
      if (k === 'title') { var d = C.detectType(t.value); if (d && r.typeGuessed) r.type = d; }
      if (k === 'type') r.typeGuessed = false;
      var fixed = r.date && (r.allDay || r.st);
      if (fixed) r.problems = r.problems.filter(function (p) { return p !== 'date unclear' && p !== 'time unclear'; });
      render();
    }
  });
  document.addEventListener('submit', function (ev) {
    var f = ev.target;
    if (f.id === 'signin') { ev.preventDefault(); return doSignIn(f); }
    if (f.id === 'rlsignin') { ev.preventDefault(); return doRlSignIn(f); }
    if (f.id === 'rlpin') { ev.preventDefault(); return doRlPin(f); }
    if (f.id === 'rlold') { ev.preventDefault(); return doRlOld(f); }
    if (f.id === 'impwords') { ev.preventDefault(); var ww = f.w.value.trim(); if (ww.length < 4) return toast('Type or paste your appointments first.', 'bad'); f.w.blur(); return readWords(ww); }
    if (f.id === 'todoform') {
      ev.preventDefault(); var txt = f.t.value.trim(); if (!txt) return toast('Type what to do.', 'bad');
      var tid = f.dataset.id, old = tid ? todos().filter(function (x) { return x.id === tid; })[0] : null, qv = (f.querySelector('[name=q]:checked') || {}).value || '1';
      var wm = f.mode.value, wat = wm !== 'none' && f.timeon.checked ? f.at.value || '' : '';
      if (wm === 'date' && !f.due.value) return toast('Pick a date, or choose No date.', 'bad');
      var wrep = wm !== 'repeat' ? '' : f.rk.value === 'w' ? 'w' + f.rw.value : f.rk.value === 'm' ? 'm' + f.rm.value : '1';
      if (!tid) { LS.set('todoWhen', wm); if (wm === 'date') LS.set('todoOnCal', f.oncal.checked); if (wrep) LS.set('todoRep', wrep); }   // next new to-do starts the same way
      closeModal(); return send('todo', {item: {id: tid || undefined, text: txt, notes: f.n.value.trim(), q: qv, due: wm === 'date' ? f.due.value : '', at: wat, daily: wrep, noCal: wm === 'date' && !f.oncal.checked, done: !!(old && tdDone(old))}}, tid ? 'Saved' : '✅ Added');
    }
    if (f.id === 'noteform') {
      ev.preventDefault(); var nt = f.t.value.trim(); if (!nt) return toast('Write something first.', 'bad');
      closeModal(); return send('todo', {item: {id: f.dataset.id || undefined, kind: 'note', text: nt}}, f.dataset.id ? 'Saved' : '📝 Note saved');
    }
    if (f.id === 'personadd') {
      ev.preventDefault(); var nm = f.n.value.trim(), dd = f.d.value; if (!nm || !dd) return toast('Name and date please.', 'bad');
      var bd = f.k.value === 'b', ttl = (bd ? '🎂 ' : '💍 ') + nm + (bd ? '’s birthday' : '’s anniversary');
      return send('save', {event: {title: ttl, type: f.w.value, allDay: true, start: dd, end: dd, rep: 'y', vis: f.v.value, remind: '', source: 'manual'}}, (bd ? '🎂' : '💍') + ' Added: repeats every year');
    }
    if (f.dataset.act === 'comment') {
      ev.preventDefault();
      var text = f.t.value.trim(); if (!text) return;
      var to = 'ev:' + f.dataset.id;
      f.t.value = ''; f.t.focus();
      optimistic(applyFor('send', {to: to, text: text}), 'send', {to: to, text: text}).catch(function () { var inp = document.querySelector('form.composer input[name=t]'); if (inp && !inp.value) inp.value = text; });
    }
  });
  // tap and hold your own comment to delete it
  var holdTimer = null;
  document.addEventListener('touchstart', function (ev) { var m = ev.target.closest && ev.target.closest('.cmt.mine'); if (!m) return; holdTimer = setTimeout(function () { delMsg(m.dataset.mid); }, 650); }, {passive: true});
  ['touchend', 'touchmove'].forEach(function (n) { document.addEventListener(n, function () { clearTimeout(holdTimer); }, {passive: true}); });
  document.addEventListener('contextmenu', function (ev) { var m = ev.target.closest && ev.target.closest('.cmt.mine'); if (m) { ev.preventDefault(); delMsg(m.dataset.mid); } });
  function delMsg(id) { confirmBox('Delete this comment?', 'It will be removed for everyone.', 'Delete', true).then(function (y) { if (y) send('delmsg', {id: id}); }); }

  var CHIPDRAG = {t: 0, el: null, on: false, x0: 0, y0: 0, ended: 0};
  function chipDragStart(el, x, y) {
    clearTimeout(CHIPDRAG.t); CHIPDRAG = {t: 0, el: el, on: false, x0: x, y0: y, ended: CHIPDRAG.ended};
    CHIPDRAG.t = setTimeout(function () { if (!CHIPDRAG.el) return; CHIPDRAG.on = true; el.classList.add('dragging'); try { navigator.vibrate && navigator.vibrate(20); } catch (x) {} toast('Slide left or right, then let go', ''); }, 450);
  }
  function chipDragMove(x, y, ev) {
    if (!CHIPDRAG.el) return;
    if (!CHIPDRAG.on) { if (Math.abs(x - CHIPDRAG.x0) > 8 || Math.abs(y - CHIPDRAG.y0) > 8) { clearTimeout(CHIPDRAG.t); CHIPDRAG.el = null; } return; }   // moved first = scrolling the row
    if (ev && ev.cancelable) ev.preventDefault();
    CHIPDRAG.el.style.transform = 'translateX(' + (x - CHIPDRAG.x0) + 'px) scale(1.08)'; CHIPDRAG.lastX = x;
    var row = CHIPDRAG.el.parentNode, r = row.getBoundingClientRect();   // near the edge: scroll the row along
    if (x < r.left + 30) row.scrollLeft -= 8; else if (x > r.right - 30) row.scrollLeft += 8;
  }
  function chipDragEnd() {
    clearTimeout(CHIPDRAG.t); var d = CHIPDRAG; CHIPDRAG = {t: 0, el: null, on: false, ended: d.ended};
    if (!d.el || !d.on) return;
    CHIPDRAG.ended = Date.now();
    var x = d.lastX == null ? d.x0 : d.lastX, others = Array.prototype.filter.call(d.el.parentNode.querySelectorAll('[data-person]'), function (b) { return b !== d.el; });
    var ids = others.map(function (b) { return b.dataset.person; }), at = others.filter(function (b) { var r = b.getBoundingClientRect(); return r.left + r.width / 2 < x; }).length;
    ids.splice(at, 0, d.el.dataset.person); d.el.style.transform = ''; d.el.classList.remove('dragging');
    setChipOrder(ids); render(); toast('Order saved', 'good');
  }
  document.addEventListener('touchstart', function (ev) { var el = ev.target.closest && ev.target.closest('.chip[data-person]'); if (el && ev.touches.length === 1) chipDragStart(el, ev.touches[0].clientX, ev.touches[0].clientY); }, {passive: true});
  document.addEventListener('touchmove', function (ev) { if (CHIPDRAG.el) chipDragMove(ev.touches[0].clientX, ev.touches[0].clientY, ev); }, {passive: false});
  document.addEventListener('touchend', chipDragEnd, {passive: true}); document.addEventListener('touchcancel', chipDragEnd, {passive: true});
  document.addEventListener('mousedown', function (ev) { var el = ev.target.closest && ev.target.closest('.chip[data-person]'); if (el) chipDragStart(el, ev.clientX, ev.clientY); });
  document.addEventListener('mousemove', function (ev) { if (CHIPDRAG.el) chipDragMove(ev.clientX, ev.clientY, ev); });
  document.addEventListener('mouseup', chipDragEnd);
  var sw0 = null;
  document.addEventListener('touchstart', function (ev) {
    sw0 = null;
    if (!ev.target.closest || ev.touches.length > 1 || PG.drag || route().replace(/^[/]+/, '') || S.view === 'list') return;
    var t = ev.target.closest('#ptrack'); if (!t || ev.target.closest('.gd.sel .gd-evs, .chips, .tablewrap')) return;
    sw0 = {x: ev.touches[0].clientX, y: ev.touches[0].clientY, t: Date.now(), mode: '', track: t, w: t.parentNode.offsetWidth};
  }, {passive: true});
  document.addEventListener('touchmove', function (ev) {
    if (!sw0 || ev.touches.length > 1) return;
    var dx = ev.touches[0].clientX - sw0.x, dy = ev.touches[0].clientY - sw0.y;
    if (!sw0.mode) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      sw0.mode = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v';
      if (sw0.mode === 'v') { sw0 = null; return; }
      PG.track = sw0.track; PG.drag = true; PG.top0 = $scroll.scrollTop; pgAdd(sw0.track, 1); pgAdd(sw0.track, -1);
    }
    sw0.lx = dx; sw0.lt = Date.now(); pgSet(dx, false);
  }, {passive: true});
  function swipeEnd(ev) {
    if (!sw0) return; var s = sw0; sw0 = null; if (s.mode !== 'h') return;
    var dx = s.lx || 0, v = dx / Math.max(1, Date.now() - s.t), step = 0;
    if (ev.type === 'touchend' && (Math.abs(dx) > s.w * 0.22 || (Math.abs(v) > 0.45 && Math.abs(dx) > 30))) step = dx < 0 ? 1 : -1;   // swipe left = next month / week / day
    if (!step) { pgSet(0, true); setTimeout(function () { PG.drag = false; if (S.renderLater) { S.renderLater = false; render(); } }, 260); return; }
    var done = false, fin = function () { if (done) return; done = true; commitStep(step); };
    pgSet(-step * s.w, true); s.track.addEventListener('transitionend', fin, {once: true}); setTimeout(fin, 480);
  }
  document.addEventListener('touchend', swipeEnd, {passive: true});
  /* ---------- Pinch the Month view, like the iPhone Calendar: pinch out = more detail, pinch in = less.
     0 Compact (dots) · 1 Stacked (default) · 2 Details (times, full titles) · 3 Expanded (big days, everything). ---------- */
  var ZOOM_MAX = 3, PZ = null;
  function zoomLv() { var z = LS.get('zoom', 1); return z >= 0 && z <= ZOOM_MAX ? z : 1; }
  function setZoomClass(z, anchor) {
    var before = anchor ? anchor.getBoundingClientRect().top : 0;
    document.querySelectorAll('.grid').forEach(function (g) { g.className = g.className.replace(/\bz\d\b/, 'z' + z); });
    if (anchor) $scroll.scrollTop += anchor.getBoundingClientRect().top - before;   // keep the pinched day where the fingers are
  }
  /* Smooth pinch: the days follow the fingers frame by frame (a CSS height variable, no steps), the content style
     (dots / bars / details / expanded) cross-fades when the size passes a level, and on release it glides to the nearest level. */
  function levelHeights(grid) {   // the day height of each level on this screen size, read from the stylesheet
    var cell = grid.querySelector('.gd'), cls = grid.className, out = [];
    for (var z = 0; z <= ZOOM_MAX; z++) { grid.className = cls.replace(/\bz\d\b/, 'z' + z).replace(/\bpinching\b/, '') + ' measuring'; out.push(parseFloat(getComputedStyle(cell).minHeight) || 74); }   // no animation while measuring
    grid.className = cls + ' measuring'; void cell.offsetHeight; grid.classList.remove('measuring'); return out;
  }
  function nearestLv(H, h) { var best = 0; for (var z = 1; z <= ZOOM_MAX; z++) if (Math.abs(H[z] - h) < Math.abs(H[best] - h)) best = z; return best; }
  function zoomStart(grid, x, y) {
    if (PZ && PZ.settle) { cancelAnimationFrame(PZ.settle); PZ.settle = 0; }
    var el = document.elementFromPoint(x, y), anchor = el && el.closest ? el.closest('.gd') : null, H = levelHeights(grid), z = zoomLv();
    var h0 = PZ && PZ.grid === grid && PZ.h ? PZ.h : H[z];
    grid.style.setProperty('--ph', h0 + 'px'); grid.classList.add('pinching'); grid.classList.remove('settling');
    PZ = {grid: grid, H: H, h0: h0, h: h0, z: z, anchor: anchor, ay: anchor ? y - anchor.getBoundingClientRect().top : 0, y: y, r: 1, raf: 0};
  }
  function zoomFrame() {   // one screen refresh: size, content level, keep the pinched day under the fingers
    if (!PZ) return; PZ.raf = 0;
    var H = PZ.H, lo = H[0], hi = H[ZOOM_MAX], h = PZ.h0 * PZ.r;
    if (h < lo) h = lo - (lo - h) * 0.25; if (h > hi) h = hi + (h - hi) * 0.25;   // soft rubber band past the ends
    PZ.h = Math.max(lo * 0.8, Math.min(hi * 1.15, h));
    PZ.grid.style.setProperty('--ph', PZ.h.toFixed(1) + 'px');
    var z = nearestLv(H, PZ.h);
    if (z !== PZ.z) {
      PZ.z = z; PZ.grid.className = PZ.grid.className.replace(/\bz\d\b/, 'z' + z);
      PZ.grid.classList.remove('zfade'); void PZ.grid.offsetWidth; PZ.grid.classList.add('zfade');
      if (navigator.vibrate) try { navigator.vibrate(6); } catch (x) {}
    }
    if (PZ.anchor) { var t = PZ.anchor.getBoundingClientRect().top; $scroll.scrollTop += t - (PZ.y - PZ.ay); }
  }
  function zoomTo(r, y) { if (!PZ) return; PZ.r = r; if (y != null) PZ.y = y; if (!PZ.raf) PZ.raf = requestAnimationFrame(zoomFrame); }
  function zoomEnd() {   // glide to the nearest level, then hand the size back to the stylesheet
    if (!PZ) return; var P0 = PZ; if (P0.raf) { cancelAnimationFrame(P0.raf); P0.raf = 0; zoomFrame(); }
    var z = nearestLv(P0.H, P0.h), from = P0.h, to = P0.H[z], t0 = performance.now(), D = 260, g = P0.grid;
    LS.set('zoom', z); if (z !== P0.z) { P0.z = z; g.className = g.className.replace(/\bz\d\b/, 'z' + z); }
    var step = function (now) {
      var k = Math.min(1, (now - t0) / D), e = 1 - Math.pow(1 - k, 3), h = from + (to - from) * e;   // ease-out, like the iPhone
      g.style.setProperty('--ph', h.toFixed(1) + 'px');
      if (P0.anchor) { var t = P0.anchor.getBoundingClientRect().top; $scroll.scrollTop += t - (P0.y - P0.ay); }
      if (k < 1 && PZ === P0) { P0.settle = requestAnimationFrame(step); return; }
      if (PZ === P0) PZ = null;
      g.classList.remove('pinching', 'zfade'); g.style.removeProperty('--ph');
      document.querySelectorAll('.grid').forEach(function (x) { if (x !== g) x.className = x.className.replace(/\bz\d\b/, 'z' + z); });
    };
    P0.settle = requestAnimationFrame(step);
  }
  function pinchDist(ev) { var a = ev.touches[0], b = ev.touches[1]; return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); }
  document.addEventListener('touchstart', function (ev) {
    if (ev.touches.length !== 2 || S.view !== 'month' || route().replace(/^[/]+/, '') || !ev.target.closest || !ev.target.closest('.grid')) return;
    if (sw0 && sw0.mode === 'h') { pgSet(0, true); setTimeout(function () { PG.drag = false; }, 260); }
    sw0 = null;
    var mx = (ev.touches[0].clientX + ev.touches[1].clientX) / 2, my = (ev.touches[0].clientY + ev.touches[1].clientY) / 2;
    zoomStart(ev.target.closest('.grid'), mx, my); PZ.d0 = pinchDist(ev); PZ.touch = true;
  }, {passive: true});
  document.addEventListener('touchmove', function (ev) {
    if (!PZ || !PZ.touch || ev.touches.length !== 2) return;
    ev.preventDefault();   // the app zooms its calendar, not the whole page
    zoomTo(pinchDist(ev) / Math.max(1, PZ.d0), (ev.touches[0].clientY + ev.touches[1].clientY) / 2);
  }, {passive: false});
  function pinchEnd(ev) { if (!PZ || !PZ.touch || (ev.touches && ev.touches.length >= 2)) return; PZ.touch = false; zoomEnd(); }
  document.addEventListener('touchend', pinchEnd, {passive: true});
  document.addEventListener('touchcancel', pinchEnd, {passive: true});
  ['gesturestart', 'gesturechange'].forEach(function (n) { document.addEventListener(n, function (ev) { if (ev.target && ev.target.closest && ev.target.closest('.grid')) ev.preventDefault(); }, {passive: false}); });   // iPhone Safari: no page zoom on the calendar
  // computer: trackpad pinch (or Ctrl + mouse wheel) on the Month view, also smooth; glides to a level when the fingers stop
  var wheelT = 0;
  document.addEventListener('wheel', function (ev) {
    if (!ev.ctrlKey || S.view !== 'month' || !ev.target.closest || !ev.target.closest('.grid')) return;
    ev.preventDefault();
    var g = ev.target.closest('.grid');
    if (!PZ || PZ.grid !== g || PZ.touch || PZ.settle) { zoomStart(g, ev.clientX, ev.clientY); PZ.wr = 1; }
    var d = ev.deltaMode === 1 ? ev.deltaY * 16 : ev.deltaY;
    PZ.wr = Math.max(0.3, Math.min(4, PZ.wr * Math.exp(-d / 220))); zoomTo(PZ.wr, ev.clientY);
    clearTimeout(wheelT); wheelT = setTimeout(function () { if (PZ && !PZ.touch) zoomEnd(); }, 160);
  }, {passive: false});
  document.addEventListener('touchcancel', swipeEnd, {passive: true});
  window.addEventListener('hashchange', function () { var from = lastRoute, to = route(); closeModal(); if (from === to || !S.data || !S.token) return render(); withMotion(navKind(from, to), render); });
  /* Phones keep home-screen apps paused in memory, so an update would only arrive after swiping the app away.
     Instead: whenever the app comes back on screen, check for a newer version and reload (never mid-typing / with a form open). */
  function checkUpdate() {
    fetch('version.json?t=' + Date.now(), {cache: 'no-store'}).then(function (r) { return r.json(); }).then(function (j) {
      var v = String(j.v || '');
      if (!v || v === APP_VERSION || LS.get('reloadedFor', '') === v) return;
      var busy = document.getElementById('modal-root').className || (document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName));
      if (busy) return;
      refreshShell().then(function () { LS.set('reloadedFor', v); location.reload(); });
    }).catch(function () {});
  }
  function refreshShell() {   // ask the service worker to download every app file fresh (up to 15 s), so the reload opens the new version
    return new Promise(function (ok) {
      var c = navigator.serviceWorker && navigator.serviceWorker.controller; if (!c || !window.MessageChannel) return ok();
      var ch = new MessageChannel(), t = setTimeout(ok, 15e3); ch.port1.onmessage = function () { clearTimeout(t); ok(); };
      try { c.postMessage({rcalRefresh: 1}, [ch.port2]); } catch (x) { clearTimeout(t); ok(); }
    });
  }
  /* ---------- app frame ----------
     iPhone sometimes leaves the visible area (visualViewport) shifted down or a different height from the page's own viewport:
     after the keyboard, reopening the app, coming back after hours. Elements pinned to the page then float up with a gap below and
     their top (the sheet's ✕) is cut off. Fix at the source: keep the frame (body, see style.css) exactly on the visible area.
     Checked on every viewport event and once a second, because iOS does not always fire an event when it gets it wrong. */
  var FRAME = {top: -1, h: -1, kb: null};
  if (navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches)) document.documentElement.classList.add('standalone');
  function fitFrame() {
    var v = window.visualViewport, root = document.documentElement;
    if (!v || Math.abs((v.scale || 1) - 1) > 0.01) return;          // pinch-zoomed: leave the frame alone
    var top = Math.max(0, Math.round(v.offsetTop)), h = Math.round(v.height);
    var f = document.activeElement, typing = !!(f && /^(INPUT|TEXTAREA|SELECT)$/.test(f.tagName) && !/^(checkbox|radio|button|submit|file|color|range)$/.test(f.type || ''));
    // iPhone Home Screen app: iOS sometimes reports (and lays out) a viewport shorter than the screen by about the status bar,
    // and every height it gives (innerHeight, 100%, vh, visualViewport) agrees with the wrong number, so the bottom bar floats.
    // The physical screen size is never wrong: when the app fills the screen and no keyboard is up, the frame IS the screen.
    var full = fullScreenH();
    if (full && !typing) { top = 0; h = full; }
    // iPhone Safari 26+ (not the Home Screen app): the floating toolbar at the bottom is drawn OVER the page, and the
    // viewport iOS reports runs underneath it. Stop the app above the toolbar so the tabs, the day panel and the
    // sheet buttons (Add to calendar) can be seen and tapped.
    var bar = safariBar();
    var kbUp = typing && Math.round(v.height) < window.innerHeight - 120;   // a field can be selected with no keyboard (Repeat, Remind me): still keep clear of the toolbar
    if (bar && !kbUp) h -= bar;
    FRAME.bar = bar; FRAME.full = full; FRAME.vv = Math.round(v.height); FRAME.ih = window.innerHeight;
    var kb = typing && h < window.innerHeight - 120;                  // keyboard is up: hide the bottom bar, the frame ends at the keyboard
    if (top !== FRAME.top) { FRAME.top = top; root.style.setProperty('--frame-top', top + 'px'); }
    if (h !== FRAME.h) { FRAME.h = h; root.style.setProperty('--frame-h', h + 'px'); }
    if (kb !== FRAME.kb) { FRAME.kb = kb; root.classList.toggle('kb', kb); }
    if (!typing && (window.scrollY || window.scrollX)) window.scrollTo(0, 0);
  }
  var SAFARI_BAR = 64;   // the iOS 26 floating Safari toolbar with its gap (about 60 pt)
  function safariVersion() { var ua = navigator.userAgent || ''; if (!/iphone|ipod/i.test(ua) || /CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua)) return 0; var m = /Version\/(\d+)/.exec(ua); return m ? +m[1] : 0; }
  function safariBar() {
    if (standalone() || safariVersion() < 26) return 0;
    var portrait = window.matchMedia ? matchMedia('(orientation: portrait)').matches : innerHeight >= innerWidth;
    return portrait ? SAFARI_BAR : 0;   // landscape: the toolbar is at the top
  }
  function fullScreenH() {
    if (navigator.standalone !== true || !window.screen) return 0;             // only the iPhone/iPad Home Screen app has this bug
    var portrait = window.matchMedia ? matchMedia('(orientation: portrait)').matches : innerHeight >= innerWidth;
    var sw = Math.min(screen.width, screen.height), sh = Math.max(screen.width, screen.height);
    var W = portrait ? sw : sh, H = portrait ? sh : sw;
    return Math.abs(window.innerWidth - W) <= 2 ? H : 0;                      // not full width (iPad split view): trust the browser
  }
  function frameInfo() { var F = FRAME || {}; return (F.bar ? 'Safari bar ' + F.bar + ' · ' : '') + 'Screen ' + (F.full || '–') + ' · view ' + (F.ih || innerHeight) + ' · visible ' + (F.vv || '–') + ' · app ' + (F.h > 0 ? F.h : '–') + ' · page ' + document.documentElement.offsetHeight; }
  function fitSoon() { fitFrame(); setTimeout(fitFrame, 60); setTimeout(fitFrame, 350); setTimeout(fitFrame, 800); }
  if (window.visualViewport) { visualViewport.addEventListener('resize', fitFrame); visualViewport.addEventListener('scroll', fitFrame); }
  ['resize', 'orientationchange', 'pageshow', 'focus'].forEach(function (ev) { window.addEventListener(ev, fitSoon); });
  document.addEventListener('focusin', fitSoon); document.addEventListener('focusout', fitSoon);
  /* Typing: (1) the pinned Save / Add bar stops floating over the field (html.typing, see style.css);
     (2) the field being typed in is scrolled to a clear spot above the keyboard, again once the keyboard has finished opening. */
  function textField(el) { return !!(el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|file|color|range|hidden)$/.test(el.type || '')) || el.isContentEditable)); }
  function keepInView(el) {
    if (!el || document.activeElement !== el || !el.isConnected) return;
    var box = el.closest('.sheet') || document.getElementById('scroll'); if (!box) return;
    var b = box.getBoundingClientRect(), v = window.visualViewport, bottom = Math.min(b.bottom, v ? v.offsetTop + v.height : innerHeight), top = b.top + 56;   // below a sticky sheet title
    var r = el.getBoundingClientRect(), room = bottom - top;
    if (r.top >= top && r.bottom <= bottom - 12) return;                                   // already fully in view
    var want = r.height > room * 0.7 ? top + 8 : top + (room - r.height) * 0.35;            // tall boxes: show their top; others a bit above the middle
    box.scrollTop += r.top - want;
  }
  document.addEventListener('focusin', function (ev) {
    var el = ev.target; if (!textField(el)) return;
    document.documentElement.classList.add('typing');
    [60, 320, 650].forEach(function (ms) { setTimeout(function () { keepInView(el); }, ms); });
  });
  document.addEventListener('focusout', function () { setTimeout(function () { if (!textField(document.activeElement)) document.documentElement.classList.remove('typing'); }, 80); });
  if (window.visualViewport) visualViewport.addEventListener('resize', function () { var el = document.activeElement; if (textField(el)) setTimeout(function () { keepInView(el); }, 30); });
  setInterval(fitFrame, 1000);
  setInterval(placeNowLine, 30e3);
  setTimeout(function () { loadWeather(); morningCheck(); }, 1200);
  setInterval(function () { loadWeather(); morningCheck(); if (!route().replace(/^[/]+/, '') && !document.getElementById('modal-root').className) render(); }, 5 * 60e3);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') S.mornShown = false; if (document.visibilityState === 'visible') setTimeout(function () { loadWeather(); morningCheck(); }, 600); });
  setTimeout(function () { if (S.token && vAsks().length) openAsk(); }, 3500);
  fitFrame();
  setTimeout(function () {   // iPhone in Safari: once, suggest the Home Screen app (full screen + pop-ups)
    try {
      if (!isIOS() || standalone() || LS.get('homeTip', 0) || !(S.data && S.data.me) || document.getElementById('modal-root').className) return;
      LS.set('homeTip', 1);
      modal('<h3>📲 Use it as an app</h3><p class="muted">You are using REDEFINE Calendar inside Safari. Put it on your home screen: it opens full screen (no Safari bar covering buttons) and you can get pop-up reminders.</p>' + installHelp(false).replace(/^<h3>[^<]*<\/h3>/, ''));
    } catch (x) {}
  }, 2500);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { fitSoon(); wake(); checkUpdate(); } });
  window.addEventListener('pageshow', function (e) { if (e.persisted) { wake(); checkUpdate(); } });
  window.addEventListener('online', wake);
  window.addEventListener('focus', function () { if (!S.online) wake(); });

  /* ---------- start ---------- */
  var t0 = P(Date.now()); S.cursor = {y: t0.y, m: t0.m}; S.sel = dayKey(Date.now()); S.dayView = S.sel;
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(function () {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
  render();
  if (S.token) { wake(); refreshPush(); }
  setTimeout(checkUpdate, 3000);
  // keep fresh: every 6 s on an event, every 20 s elsewhere; nothing while hidden
  var lastPoll = 0;
  setInterval(function () {
    if (!S.token || document.hidden) return;
    dropFrozen(false); fixBar();
    var fast = /^#\/e\//.test(location.hash), now = Date.now();
    if (!S.waking && now - lastPoll >= (!S.online ? 5e3 : fast ? 6e3 : 20e3)) { lastPoll = now; quietSync(); }
    checkReminders(); runVoiceQ();
  }, 3000);
  // REDEFINE Login: terminated people are removed by the server every 5 minutes (loginSync); the phone does not check.
  window.RCAL = {S: S, sync: sync, render: render, MUS: MUS};   // for testing in the browser console
})();
