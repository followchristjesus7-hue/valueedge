/*
524d38f307f53655a024d48528a4f73
 * ValueEdge live-data layer (browser only, no backend).
524d38f307f53655a024d48528a4f73
 *
524d38f307f53655a024d48528a4f73
 * Data sources (free tiers):
524d38f307f53655a024d48528a4f73
 *  - API-Football (free key): https://www.api-football.com/ (v3.football.api-sports.io)
524d38f307f53655a024d48528a4f73
 *  - The Odds API (free quota): https://the-odds-api.com/
524d38f307f53655a024d48528a4f73
 *  - TheSportsDB (free): https://www.thesportsdb.com/api/v1/json/3/...
524d38f307f53655a024d48528a4f73
 *  - localStorage cache / manual form fallback
524d38f307f53655a024d48528a4f73
 *
524d38f307f53655a024d48528a4f73
 * Public API (window.ValueEdgeLiveData):
524d38f307f53655a024d48528a4f73
 *  fetchLiveData(options) -> Promise<normalized data>
524d38f307f53655a024d48528a4f73
 *  fetchLiveOdds(options) -> Promise<odds data or demo fallback>
524d38f307f53655a024d48528a4f73
 *  getCachedData(), clearCache(), getLastUpdated()
524d38f307f53655a024d48528a4f73
 *  setApiKey(key), getApiKey()
524d38f307f53655a024d48528a4f73
 *  getAutoRefresh(), setAutoRefresh(bool)
524d38f307f53655a024d48528a4f73
 *  getApiUsage()
524d38f307f53655a024d48528a4f73
 *  saveManualForm(teamName, formArray), getManualForms()
524d38f307f53655a024d48528a4f73
 */
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
(function (global) {
524d38f307f53655a024d48528a4f73
  'use strict';
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  // User: replace [YOUR_KEY] with your key from the-odds-api.com - Free plan 500 calls/month.
524d38f307f53655a024d48528a4f73
  const ODDS_API_KEY = "NEW_KEY_HERE";
524d38f307f53655a024d48528a4f73
  var API_KEY_DEFAULT = 'YOUR_API_KEY';
524d38f307f53655a024d48528a4f73
  var ODDS_CACHE_TTL_MS = 15 * 60 * 1000;
524d38f307f53655a024d48528a4f73
  var ODDS_API_SPORTS = [
524d38f307f53655a024d48528a4f73
    { key: 'soccer_epl', sport: 'soccer' },
524d38f307f53655a024d48528a4f73
    { key: 'cricket_ipl', sport: 'cricket' },
524d38f307f53655a024d48528a4f73
    { key: 'rugby_league_nrl', sport: 'rugby' }
524d38f307f53655a024d48528a4f73
  ];
524d38f307f53655a024d48528a4f73
  var STORAGE = {
524d38f307f53655a024d48528a4f73
    apiKey: 'valueedge_api_football_key_v1',
524d38f307f53655a024d48528a4f73
    autoRefresh: 'valueedge_auto_refresh_v1',
524d38f307f53655a024d48528a4f73
    refreshInterval: 'valueedge_refresh_interval',
524d38f307f53655a024d48528a4f73
    smartPickRefreshDefaults: 'valueedge_smart_pick_refresh_defaults_v1',
524d38f307f53655a024d48528a4f73
    oddsCache: 'valueedge_odds_api_cache_v1',
524d38f307f53655a024d48528a4f73
    oddsLastCallAt: 'valueedge_odds_api_last_call_v1',
524d38f307f53655a024d48528a4f73
    oddsRemaining: 'valueedge_odds_api_remaining_v1',
524d38f307f53655a024d48528a4f73
    cache: 'valueedge_live_cache_v1',
524d38f307f53655a024d48528a4f73
    manualForms: 'valueedge_manual_forms_v1',
524d38f307f53655a024d48528a4f73
    usage: 'valueedge_api_usage_v1'
524d38f307f53655a024d48528a4f73
  };
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  var SOURCES = {
524d38f307f53655a024d48528a4f73
    API_FOOTBALL: 'API-FOOTBALL',
524d38f307f53655a024d48528a4f73
    THESPORTSDB: 'THESPORTSDB',
524d38f307f53655a024d48528a4f73
    CACHE: 'CACHE',
524d38f307f53655a024d48528a4f73
    MANUAL: 'MANUAL',
524d38f307f53655a024d48528a4f73
    ODDS_API: 'ODDS_API',
524d38f307f53655a024d48528a4f73
    DEMO: 'DEMO',
524d38f307f53655a024d48528a4f73
    NONE: 'NONE'
524d38f307f53655a024d48528a4f73
  };
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  var SPORT_DB_LEAGUES = [
524d38f307f53655a024d48528a4f73
    { league: 'English Premier League', sport: 'soccer', country: 'England' },
524d38f307f53655a024d48528a4f73
    { league: 'La Liga', sport: 'soccer', country: 'Spain' },
524d38f307f53655a024d48528a4f73
    { league: 'Serie A', sport: 'soccer', country: 'Italy' },
524d38f307f53655a024d48528a4f73
    { league: 'Bundesliga', sport: 'soccer', country: 'Germany' },
524d38f307f53655a024d48528a4f73
    { league: 'Ligue 1', sport: 'soccer', country: 'France' },
524d38f307f53655a024d48528a4f73
    { league: 'Champions League', sport: 'soccer', country: 'Europe' },
524d38f307f53655a024d48528a4f73
    { league: 'Premiership Rugby', sport: 'rugby', country: 'England' },
524d38f307f53655a024d48528a4f73
    { league: 'United Rugby Championship', sport: 'rugby', country: 'International' },
524d38f307f53655a024d48528a4f73
    { league: 'Indian Premier League', sport: 'cricket', country: 'India' },
524d38f307f53655a024d48528a4f73
    { league: 'Big Bash League', sport: 'cricket', country: 'Australia' }
524d38f307f53655a024d48528a4f73
  ];
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  // API-Football league IDs for the v1 focus set (PSL + EPL + UCL + common big leagues).
524d38f307f53655a024d48528a4f73
  var API_FOOTBALL_LEAGUES = [
524d38f307f53655a024d48528a4f73
    { id: 218, name: 'PSL', country: 'South Africa' },
524d38f307f53655a024d48528a4f73
    { id: 39, name: 'Premier League', country: 'England' },
524d38f307f53655a024d48528a4f73
    { id: 140, name: 'La Liga', country: 'Spain' },
524d38f307f53655a024d48528a4f73
    { id: 135, name: 'Serie A', country: 'Italy' },
524d38f307f53655a024d48528a4f73
    { id: 78, name: 'Bundesliga', country: 'Germany' },
524d38f307f53655a024d48528a4f73
    { id: 61, name: 'Ligue 1', country: 'France' },
524d38f307f53655a024d48528a4f73
    { id: 2, name: 'Champions League', country: 'Europe' }
524d38f307f53655a024d48528a4f73
  ];
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  // ---------------- storage helpers ----------------
524d38f307f53655a024d48528a4f73
  function read(key, fallback) {
524d38f307f53655a024d48528a4f73
    try {
524d38f307f53655a024d48528a4f73
      var raw = global.localStorage && global.localStorage.getItem(key);
524d38f307f53655a024d48528a4f73
      return raw !== null && raw !== undefined ? JSON.parse(raw) : fallback;
524d38f307f53655a024d48528a4f73
    } catch (e) {
524d38f307f53655a024d48528a4f73
      return fallback;
524d38f307f53655a024d48528a4f73
    }
524d38f307f53655a024d48528a4f73
  }
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  function write(key, value) {
524d38f307f53655a024d48528a4f73
    try {
524d38f307f53655a024d48528a4f73
      if (global.localStorage) global.localStorage.setItem(key, JSON.stringify(value));
524d38f307f53655a024d48528a4f73
      return true;
524d38f307f53655a024d48528a4f73
    } catch (e) {
524d38f307f53655a024d48528a4f73
      return false;
524d38f307f53655a024d48528a4f73
    }
524d38f307f53655a024d48528a4f73
  }
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  function todayKey() {
524d38f307f53655a024d48528a4f73
    var d = new Date();
524d38f307f53655a024d48528a4f73
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
524d38f307f53655a024d48528a4f73
  }
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  function getApiKey() {
524d38f307f53655a024d48528a4f73
    var key = read(STORAGE.apiKey, API_KEY_DEFAULT);
524d38f307f53655a024d48528a4f73
    return key && key !== API_KEY_DEFAULT ? String(key).trim() : API_KEY_DEFAULT;
524d38f307f53655a024d48528a4f73
  }
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  function setApiKey(key) {
524d38f307f53655a024d48528a4f73
    var clean = String(key || '').trim();
524d38f307f53655a024d48528a4f73
    if (!clean) clean = API_KEY_DEFAULT;
524d38f307f53655a024d48528a4f73
    write(STORAGE.apiKey, clean);
524d38f307f53655a024d48528a4f73
    return getApiKey();
524d38f307f53655a024d48528a4f73
  }
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  function getAutoRefresh() { return !!read(STORAGE.autoRefresh, true); }
524d38f307f53655a024d48528a4f73
  function setAutoRefresh(value) { write(STORAGE.autoRefresh, !!value); return !!value; }
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  function ensureSmartPickRefreshDefaults() {
524d38f307f53655a024d48528a4f73
    if (read(STORAGE.smartPickRefreshDefaults, false)) return;
524d38f307f53655a024d48528a4f73
    setAutoRefresh(true);
524d38f307f53655a024d48528a4f73
    setRefreshInterval(5);
524d38f307f53655a024d48528a4f73
    write(STORAGE.smartPickRefreshDefaults, true);
524d38f307f53655a024d48528a4f73
  }
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  function getRefreshInterval() {
524d38f307f53655a024d48528a4f73
    var stored = read(STORAGE.refreshInterval, 5);
524d38f307f53655a024d48528a4f73
    var mins = parseInt(stored, 10);
524d38f307f53655a024d48528a4f73
    if (!isFinite(mins) || mins < 1 || mins > 120) return 5;
524d38f307f53655a024d48528a4f73
    return mins;
524d38f307f53655a024d48528a4f73
  }
524d38f307f53655a024d48528a4f73
  function setRefreshInterval(minutes) {
524d38f307f53655a024d48528a4f73
    var mins = parseInt(minutes, 10);
524d38f307f53655a024d48528a4f73
    if (!isFinite(mins) || mins < 1 || mins > 120) mins = 5;
524d38f307f53655a024d48528a4f73
    write(STORAGE.refreshInterval, mins);
524d38f307f53655a024d48528a4f73
    return mins;
524d38f307f53655a024d48528a4f73
  }
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  function getApiUsage() {
524d38f307f53655a024d48528a4f73
    var usage = read(STORAGE.usage, null);
524d38f307f53655a024d48528a4f73
    var date = todayKey();
524d38f307f53655a024d48528a4f73
    if (!usage || usage.date !== date) {
524d38f307f53655a024d48528a4f73
      usage = { date: date, used: 0, limit: 100 };
524d38f307f53655a024d48528a4f73
      write(STORAGE.usage, usage);
524d38f307f53655a024d48528a4f73
    }
524d38f307f53655a024d48528a4f73
    return usage;
524d38f307f53655a024d48528a4f73
  }
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  function incrementApiUsage(count) {
524d38f307f53655a024d48528a4f73
    var usage = getApiUsage();
524d38f307f53655a024d48528a4f73
    usage.used += (count || 1);
524d38f307f53655a024d48528a4f73
    usage.date = todayKey();
524d38f307f53655a024d48528a4f73
    write(STORAGE.usage, usage);
524d38f307f53655a024d48528a4f73
    return usage;
524d38f307f53655a024d48528a4f73
  }
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  function getCachedData() { return read(STORAGE.cache, null); }
524d38f307f53655a024d48528a4f73
  function saveCachedData(data) {
524d38f307f53655a024d48528a4f73
    var payload = Object.assign({}, data, {
524d38f307f53655a024d48528a4f73
      cachedAt: new Date().toISOString(),
524d38f307f53655a024d48528a4f73
      source: data && data.source ? data.source : SOURCES.CACHE
524d38f307f53655a024d48528a4f73
    });
524d38f307f53655a024d48528a4f73
    write(STORAGE.cache, payload);
524d38f307f53655a024d48528a4f73
    return payload;
524d38f307f53655a024d48528a4f73
  }
524d38f307f53655a024d48528a4f73
  function clearCache() {
524d38f307f53655a024d48528a4f73
    try { if (global.localStorage) global.localStorage.removeItem(STORAGE.cache); } catch (e) {}
524d38f307f53655a024d48528a4f73
  }
524d38f307f53655a024d48528a4f73
  function getLastUpdated() {
524d38f307f53655a024d48528a4f73
    var cached = getCachedData();
524d38f307f53655a024d48528a4f73
    return cached && cached.lastUpdated ? cached.lastUpdated : (cached && cached.cachedAt ? cached.cachedAt : null);
524d38f307f53655a024d48528a4f73
  }
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  function getManualFormForTeam(teamName) {
524d38f307f53655a024d48528a4f73
    var entry = getManualForms()[normalizeTeam(teamName)];
524d38f307f53655a024d48528a4f73
    return entry || null;
524d38f307f53655a024d48528a4f73
  }
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  function getManualForms() { return read(STORAGE.manualForms, {}); }
524d38f307f53655a024d48528a4f73
  function saveManualForm(teamName, form) {
524d38f307f53655a024d48528a4f73
    if (!teamName) return null;
524d38f307f53655a024d48528a4f73
    var forms = getManualForms();
524d38f307f53655a024d48528a4f73
    forms[normalizeTeam(teamName)] = {
524d38f307f53655a024d48528a4f73
      team: teamName,
524d38f307f53655a024d48528a4f73
      form: normalizeForm(form),
524d38f307f53655a024d48528a4f73
      updatedAt: new Date().toISOString()
524d38f307f53655a024d48528a4f73
    };
524d38f307f53655a024d48528a4f73
    write(STORAGE.manualForms, forms);
524d38f307f53655a024d48528a4f73
    return forms[normalizeTeam(teamName)];
524d38f307f53655a024d48528a4f73
  }
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  // ---------------- helpers ----------------
524d38f307f53655a024d48528a4f73
  function normalizeTeam(name) {
524d38f307f53655a024d48528a4f73
    return String(name || '')
524d38f307f53655a024d48528a4f73
      .toLowerCase()
524d38f307f53655a024d48528a4f73
      .replace(/fc|club|cf|sc/i, '')
524d38f307f53655a024d48528a4f73
      .replace(/[^a-z0-9]/g, '')
524d38f307f53655a024d48528a4f73
      .trim();
524d38f307f53655a024d48528a4f73
  }
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  function parseScore(text) {
524d38f307f53655a024d48528a4f73
    var m = String(text || '').match(/(\d+)\s*[-–:]\s*(\d+)/);
524d38f307f53655a024d48528a4f73
    if (!m) return null;
524d38f307f53655a024d48528a4f73
    return { gf: parseInt(m[1], 10), ga: parseInt(m[2], 10) };
524d38f307f53655a024d48528a4f73
  }
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  function normalizeForm(form) {
524d38f307f53655a024d48528a4f73
    if (!form) return [];
524d38f307f53655a024d48528a4f73
    if (typeof form === 'string') {
524d38f307f53655a024d48528a4f73
      return String(form).split(',').map(parseScore).filter(Boolean).slice(0, 5);
524d38f307f53655a024d48528a4f73
    }
524d38f307f53655a024d48528a4f73
    if (Array.isArray(form)) {
524d38f307f53655a024d48528a4f73
      return form.map(function (item) {
524d38f307f53655a024d48528a4f73
        if (typeof item === 'string') return parseScore(item);
524d38f307f53655a024d48528a4f73
        if (item && typeof item === 'object') {
524d38f307f53655a024d48528a4f73
          var gf = item.gf !== undefined ? item.gf : item.for;
524d38f307f53655a024d48528a4f73
          var ga = item.ga !== undefined ? item.ga : item.against;
524d38f307f53655a024d48528a4f73
          if (gf !== undefined && ga !== undefined) return { gf: Number(gf), ga: Number(ga) };
524d38f307f53655a024d48528a4f73
        }
524d38f307f53655a024d48528a4f73
        return null;
524d38f307f53655a024d48528a4f73
      }).filter(Boolean).slice(0, 5);
524d38f307f53655a024d48528a4f73
    }
524d38f307f53655a024d48528a4f73
    return [];
524d38f307f53655a024d48528a4f73
  }
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  function formResult(entry) {
524d38f307f53655a024d48528a4f73
    if (!entry) return '?';
524d38f307f53655a024d48528a4f73
    return entry.gf > entry.ga ? 'W' : (entry.gf === entry.ga ? 'D' : 'L');
524d38f307f53655a024d48528a4f73
  }
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  function formSummary(form) {
524d38f307f53655a024d48528a4f73
    var arr = normalizeForm(form);
524d38f307f53655a024d48528a4f73
    return {
524d38f307f53655a024d48528a4f73
      form: arr,
524d38f307f53655a024d48528a4f73
      results: arr.map(formResult),
524d38f307f53655a024d48528a4f73
      gfAvg: arr.length ? arr.reduce(function (s, m) { return s + m.gf; }, 0) / arr.length : null,
524d38f307f53655a024d48528a4f73
      gaAvg: arr.length ? arr.reduce(function (s, m) { return s + m.ga; }, 0) / arr.length : null
524d38f307f53655a024d48528a4f73
    };
524d38f307f53655a024d48528a4f73
  }
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  function safeFetch(url, options) {
524d38f307f53655a024d48528a4f73
    if (!global.fetch) return Promise.reject(new Error('fetch unavailable'));
524d38f307f53655a024d48528a4f73
    return global.fetch(url, options || {});
524d38f307f53655a024d48528a4f73
  }
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  function fetchJson(url, options, timeoutMs) {
524d38f307f53655a024d48528a4f73
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
524d38f307f53655a024d48528a4f73
    var opts = Object.assign({}, options || {});
524d38f307f53655a024d48528a4f73
    if (controller) opts.signal = controller.signal;
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
    return new Promise(function (resolve, reject) {
524d38f307f53655a024d48528a4f73
      var timer = null;
524d38f307f53655a024d48528a4f73
      if (controller && timeoutMs) {
524d38f307f53655a024d48528a4f73
        timer = setTimeout(function () { controller.abort(); }, timeoutMs);
524d38f307f53655a024d48528a4f73
      }
524d38f307f53655a024d48528a4f73
      safeFetch(url, opts).then(function (res) {
524d38f307f53655a024d48528a4f73
        if (timer) clearTimeout(timer);
524d38f307f53655a024d48528a4f73
        if (!res.ok) return reject(new Error('HTTP ' + res.status));
524d38f307f53655a024d48528a4f73
        return res.json().then(resolve).catch(reject);
524d38f307f53655a024d48528a4f73
      }).catch(function (err) {
524d38f307f53655a024d48528a4f73
        if (timer) clearTimeout(timer);
524d38f307f53655a024d48528a4f73
        reject(err);
524d38f307f53655a024d48528a4f73
      });
524d38f307f53655a024d48528a4f73
    });
524d38f307f53655a024d48528a4f73
  }
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  // ---------------- normalization ----------------
524d38f307f53655a024d48528a4f73
  function normalizeApiFootballFixture(fixture, leagueMeta) {
524d38f307f53655a024d48528a4f73
    var teams = fixture.teams || {};
524d38f307f53655a024d48528a4f73
    var goals = fixture.goals || {};
524d38f307f53655a024d48528a4f73
    var score = fixture.score || {};
524d38f307f53655a024d48528a4f73
    var status = (fixture.status || {}).short || (fixture.status || {}).long || 'NS';
524d38f307f53655a024d48528a4f73
    var isLive = /live|1h|2h|ht|et|p/i.test(String(fixture.status && fixture.status.long || '')) ||
524d38f307f53655a024d48528a4f73
      ['1H', '2H', 'HT', 'ET', 'P', 'LIVE'].indexOf(status) !== -1;
524d38f307f53655a024d48528a4f73
    var isFinished = /ft|aet|pen/i.test(String(status)) || (fixture.status && fixture.status.long === 'Finished');
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
    return {
524d38f307f53655a024d48528a4f73
      id: 'api-fb-' + (fixture.fixture && fixture.fixture.id),
524d38f307f53655a024d48528a4f73
      homeName: (teams.home && teams.home.name) || 'Home',
524d38f307f53655a024d48528a4f73
      awayName: (teams.away && teams.away.name) || 'Away',
524d38f307f53655a024d48528a4f73
      homeLogoUrl: (teams.home && teams.home.logo) || '',
524d38f307f53655a024d48528a4f73
      awayLogoUrl: (teams.away && teams.away.logo) || '',
524d38f307f53655a024d48528a4f73
      homeScore: goals.home !== null && goals.home !== undefined ? goals.home : (score.fulltime && score.fulltime.home),
524d38f307f53655a024d48528a4f73
      awayScore: goals.away !== null && goals.away !== undefined ? goals.away : (score.fulltime && score.fulltime.away),
524d38f307f53655a024d48528a4f73
      status: isLive ? 'LIVE' : (isFinished ? 'FINISHED' : 'UPCOMING'),
524d38f307f53655a024d48528a4f73
      minute: (fixture.status && fixture.status.elapsed) || null,
524d38f307f53655a024d48528a4f73
      leagueName: (leagueMeta && leagueMeta.name) || (fixture.league && fixture.league.name) || 'League',
524d38f307f53655a024d48528a4f73
      leagueId: (leagueMeta && ('api-fb-' + leagueMeta.id)) || 'api-fb-league',
524d38f307f53655a024d48528a4f73
      sport: 'soccer',
524d38f307f53655a024d48528a4f73
      country: (leagueMeta && leagueMeta.country) || (fixture.league && fixture.league.country) || '',
524d38f307f53655a024d48528a4f73
      kickoff: fixture.fixture && fixture.fixture.date ? fixture.fixture.date : null,
524d38f307f53655a024d48528a4f73
      homeForm: [],
524d38f307f53655a024d48528a4f73
      awayForm: [],
524d38f307f53655a024d48528a4f73
      injuries: [],
524d38f307f53655a024d48528a4f73
      lineups: null,
524d38f307f53655a024d48528a4f73
      source: 'LIVE'
524d38f307f53655a024d48528a4f73
    };
524d38f307f53655a024d48528a4f73
  }
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  function normalizeTheSportsDbEvent(event, leagueMeta) {
524d38f307f53655a024d48528a4f73
    return {
524d38f307f53655a024d48528a4f73
      id: 'tsdb-' + (event.idEvent || event.id),
524d38f307f53655a024d48528a4f73
      homeName: event.strHomeTeam || 'Home',
524d38f307f53655a024d48528a4f73
      awayName: event.strAwayTeam || 'Away',
524d38f307f53655a024d48528a4f73
      homeLogoUrl: event.strHomeTeamBadge || event.strHomeTeamLogo || '',
524d38f307f53655a024d48528a4f73
      awayLogoUrl: event.strAwayTeamBadge || event.strAwayTeamLogo || '',
524d38f307f53655a024d48528a4f73
      homeScore: event.intHomeScore !== null && event.intHomeScore !== undefined ? Number(event.intHomeScore) : null,
524d38f307f53655a024d48528a4f73
      awayScore: event.intAwayScore !== null && event.intAwayScore !== undefined ? Number(event.intAwayScore) : null,
524d38f307f53655a024d48528a4f73
      status: event.strStatus === 'Live' || /live/i.test(event.strStatus || '') ? 'LIVE' : (/\d/.test(String(event.intHomeScore)) ? 'FINISHED' : 'UPCOMING'),
524d38f307f53655a024d48528a4f73
      minute: null,
524d38f307f53655a024d48528a4f73
      leagueName: leagueMeta.league || event.strLeague || 'League',
524d38f307f53655a024d48528a4f73
      leagueId: 'tsdb-' + String(leagueMeta.league || event.strLeague || '').replace(/\s+/g, '-').toLowerCase(),
524d38f307f53655a024d48528a4f73
      sport: leagueMeta.sport || 'soccer',
524d38f307f53655a024d48528a4f73
      country: leagueMeta.country || '',
524d38f307f53655a024d48528a4f73
      kickoff: event.dateEvent && event.strTime ? (event.dateEvent + 'T' + event.strTime) : event.dateEvent,
524d38f307f53655a024d48528a4f73
      homeForm: [],
524d38f307f53655a024d48528a4f73
      awayForm: [],
524d38f307f53655a024d48528a4f73
      injuries: [],
524d38f307f53655a024d48528a4f73
      lineups: null,
524d38f307f53655a024d48528a4f73
      source: 'LIVE'
524d38f307f53655a024d48528a4f73
    };
524d38f307f53655a024d48528a4f73
  }
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  function attachManualForms(matches) {
524d38f307f53655a024d48528a4f73
    var forms = getManualForms();
524d38f307f53655a024d48528a4f73
    matches.forEach(function (m) {
524d38f307f53655a024d48528a4f73
      var hf = forms[normalizeTeam(m.homeName)];
524d38f307f53655a024d48528a4f73
      var af = forms[normalizeTeam(m.awayName)];
524d38f307f53655a024d48528a4f73
      if (hf) {
524d38f307f53655a024d48528a4f73
        m.homeForm = hf.form.slice();
524d38f307f53655a024d48528a4f73
        m.formSource = 'MANUAL';
524d38f307f53655a024d48528a4f73
      }
524d38f307f53655a024d48528a4f73
      if (af) {
524d38f307f53655a024d48528a4f73
        m.awayForm = af.form.slice();
524d38f307f53655a024d48528a4f73
        m.formSource = 'MANUAL';
524d38f307f53655a024d48528a4f73
      }
524d38f307f53655a024d48528a4f73
    });
524d38f307f53655a024d48528a4f73
    return matches;
524d38f307f53655a024d48528a4f73
  }
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  // ---------------- API-Football fetch ----------------
524d38f307f53655a024d48528a4f73
  function fetchApiFootball(options) {
524d38f307f53655a024d48528a4f73
    var key = getApiKey();
524d38f307f53655a024d48528a4f73
    if (!key || key === API_KEY_DEFAULT) return Promise.reject(new Error('No API-Football key configured'));
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
    var season = options.season || new Date().getFullYear();
524d38f307f53655a024d48528a4f73
    var leagues = options.apiFootballLeagues || API_FOOTBALL_LEAGUES;
524d38f307f53655a024d48528a4f73
    var calls = 0;
524d38f307f53655a024d48528a4f73
    var headers = { 'x-apisports-key': key };
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
    // Fixtures for all focus leagues (count against free tier).
524d38f307f53655a024d48528a4f73
    var fixtureRequests = leagues.map(function (lg) {
524d38f307f53655a024d48528a4f73
      calls += 1;
524d38f307f53655a024d48528a4f73
      var url = 'https://v3.football.api-sports.io/fixtures?league=' + lg.id + '&season=' + season;
524d38f307f53655a024d48528a4f73
      return fetchJson(url, { headers: headers }, 8000).then(function (json) {
524d38f307f53655a024d48528a4f73
        incrementApiUsage(1);
524d38f307f53655a024d48528a4f73
        var fixtures = (json && json.response) || [];
524d38f307f53655a024d48528a4f73
        return fixtures.map(function (f) { return normalizeApiFootballFixture(f, lg); });
524d38f307f53655a024d48528a4f73
      }).catch(function () { return []; });
524d38f307f53655a024d48528a4f73
    });
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
    return Promise.all(fixtureRequests).then(function (arrays) {
524d38f307f53655a024d48528a4f73
      var matches = [].concat.apply([], arrays);
524d38f307f53655a024d48528a4f73
      if (!matches.length) throw new Error('No API-Football fixtures returned');
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
      // Form/injuries/lineups for a small subset to protect the 100/day limit.
524d38f307f53655a024d48528a4f73
      var sample = matches.slice(0, Math.min(options.detailLimit || 4, matches.length));
524d38f307f53655a024d48528a4f73
      var detailRequests = [];
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
      sample.forEach(function (m) {
524d38f307f53655a024d48528a4f73
        var fixtureId = String(m.id).replace('api-fb-', '');
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
        // Injuries endpoint
524d38f307f53655a024d48528a4f73
        calls += 1;
524d38f307f53655a024d48528a4f73
        detailRequests.push(
524d38f307f53655a024d48528a4f73
          fetchJson('https://v3.football.api-sports.io/fixtures/injuries?fixture=' + fixtureId, { headers: headers }, 7000)
524d38f307f53655a024d48528a4f73
            .then(function (json) {
524d38f307f53655a024d48528a4f73
              incrementApiUsage(1);
524d38f307f53655a024d48528a4f73
              var injuries = (json && json.response) || [];
524d38f307f53655a024d48528a4f73
              m.injuries = injuries.map(function (i) {
524d38f307f53655a024d48528a4f73
                return {
524d38f307f53655a024d48528a4f73
                  team: (i.team && i.team.name) || '',
524d38f307f53655a024d48528a4f73
                  player: (i.player && i.player.name) || 'Unknown player',
524d38f307f53655a024d48528a4f73
                  position: (i.player && i.player.position) || '',
524d38f307f53655a024d48528a4f73
                  status: (i.player && i.player.reason) || (i.player && i.player.status) || 'Out'
524d38f307f53655a024d48528a4f73
                };
524d38f307f53655a024d48528a4f73
              });
524d38f307f53655a024d48528a4f73
            }).catch(function () {})
524d38f307f53655a024d48528a4f73
        );
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
        // Lineups endpoint
524d38f307f53655a024d48528a4f73
        calls += 1;
524d38f307f53655a024d48528a4f73
        detailRequests.push(
524d38f307f53655a024d48528a4f73
          fetchJson('https://v3.football.api-sports.io/fixtures/lineups?fixture=' + fixtureId, { headers: headers }, 7000)
524d38f307f53655a024d48528a4f73
            .then(function (json) {
524d38f307f53655a024d48528a4f73
              incrementApiUsage(1);
524d38f307f53655a024d48528a4f73
              var lineups = (json && json.response) || [];
524d38f307f53655a024d48528a4f73
              if (lineups.length) {
524d38f307f53655a024d48528a4f73
                var home = lineups.find(function (l) { return l.team && normalizeTeam(l.team.name) === normalizeTeam(m.homeName); });
524d38f307f53655a024d48528a4f73
                var away = lineups.find(function (l) { return l.team && normalizeTeam(l.team.name) === normalizeTeam(m.awayName); });
524d38f307f53655a024d48528a4f73
                m.lineups = {
524d38f307f53655a024d48528a4f73
                  home: { confirmed: !!(home && home.players && home.players.length), players: (home && home.players) || [] },
524d38f307f53655a024d48528a4f73
                  away: { confirmed: !!(away && away.players && away.players.length), players: (away && away.players) || [] }
524d38f307f53655a024d48528a4f73
                };
524d38f307f53655a024d48528a4f73
              }
524d38f307f53655a024d48528a4f73
            }).catch(function () {})
524d38f307f53655a024d48528a4f73
        );
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
        // Last-5 form for each team via team statistics endpoint (uses season stats as a form proxy).
524d38f307f53655a024d48528a4f73
        [m.homeName, m.awayName].forEach(function (teamName) {
524d38f307f53655a024d48528a4f73
          calls += 1;
524d38f307f53655a024d48528a4f73
          detailRequests.push(
524d38f307f53655a024d48528a4f73
            fetchJson('https://v3.football.api-sports.io/teams?search=' + encodeURIComponent(teamName), { headers: headers }, 7000)
524d38f307f53655a024d48528a4f73
              .then(function (json) {
524d38f307f53655a024d48528a4f73
                incrementApiUsage(1);
524d38f307f53655a024d48528a4f73
                var team = (json && json.response && json.response[0]) || null;
524d38f307f53655a024d48528a4f73
                if (!team) return;
524d38f307f53655a024d48528a4f73
                var teamId = team.team.id;
524d38f307f53655a024d48528a4f73
                return fetchJson('https://v3.football.api-sports.io/fixtures?team=' + teamId + '&last=5', { headers: headers }, 7000)
524d38f307f53655a024d48528a4f73
                  .then(function (statsJson) {
524d38f307f53655a024d48528a4f73
                    incrementApiUsage(1);
524d38f307f53655a024d48528a4f73
                    var vargames = (statsJson && statsJson.response) || [];
524d38f307f53655a024d48528a4f73
                    var form = vargames.slice(0, 5).map(function (g) {
524d38f307f53655a024d48528a4f73
                      var isHome = g.teams && g.teams.home && normalizeTeam(g.teams.home.name) === normalizeTeam(teamName);
524d38f307f53655a024d48528a4f73
                      var gf = g.goals && g.goals.home !== null && g.goals.home !== undefined ? g.goals.home : 0;
524d38f307f53655a024d48528a4f73
                      var ga = g.goals && g.goals.away !== null && g.goals.away !== undefined ? g.goals.away : 0;
524d38f307f53655a024d48528a4f73
                      if (!isHome) { var t = gf; gf = ga; ga = t; }
524d38f307f53655a024d48528a4f73
                      return { gf: gf, ga: ga };
524d38f307f53655a024d48528a4f73
                    });
524d38f307f53655a024d48528a4f73
                    if (normalizeTeam(teamName) === normalizeTeam(m.homeName)) m.homeForm = form;
524d38f307f53655a024d48528a4f73
                    else m.awayForm = form;
524d38f307f53655a024d48528a4f73
                  }).catch(function () {});
524d38f307f53655a024d48528a4f73
              }).catch(function () {})
524d38f307f53655a024d48528a4f73
          );
524d38f307f53655a024d48528a4f73
        });
524d38f307f53655a024d48528a4f73
      });
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
      return Promise.all(detailRequests).then(function () {
524d38f307f53655a024d48528a4f73
        attachManualForms(matches);
524d38f307f53655a024d48528a4f73
        return {
524d38f307f53655a024d48528a4f73
          source: SOURCES.API_FOOTBALL,
524d38f307f53655a024d48528a4f73
          lastUpdated: new Date().toISOString(),
524d38f307f53655a024d48528a4f73
          matches: matches,
524d38f307f53655a024d48528a4f73
          usage: getApiUsage(),
524d38f307f53655a024d48528a4f73
          note: calls + ' API calls attempted'
524d38f307f53655a024d48528a4f73
        };
524d38f307f53655a024d48528a4f73
      });
524d38f307f53655a024d48528a4f73
    });
524d38f307f53655a024d48528a4f73
  }
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  // ---------------- TheSportsDB fetch (free public test key) ----------------
524d38f307f53655a024d48528a4f73
  function fetchTheSportsDb(options) {
524d38f307f53655a024d48528a4f73
    var leagues = options.sportsDbLeagues || SPORT_DB_LEAGUES;
524d38f307f53655a024d48528a4f73
    var requests = leagues.map(function (lg) {
524d38f307f53655a024d48528a4f73
      // The former public key "3" was retired by TheSportsDB; "123" is their
524d38f307f53655a024d48528a4f73
      // published test key. Team records include strTeamBadge where available.
524d38f307f53655a024d48528a4f73
      var teamsUrl = 'https://www.thesportsdb.com/api/v1/json/123/search_all_teams.php?l=' + encodeURIComponent(lg.league);
524d38f307f53655a024d48528a4f73
      var eventsUrl = 'https://www.thesportsdb.com/api/v1/json/123/eventsseason.php?l=' + encodeURIComponent(lg.league);
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
      return Promise.all([
524d38f307f53655a024d48528a4f73
        fetchJson(teamsUrl, null, 9000).catch(function () { return { teams: null }; }),
524d38f307f53655a024d48528a4f73
        fetchJson(eventsUrl, null, 9000).catch(function () { return { events: null }; })
524d38f307f53655a024d48528a4f73
      ]).then(function (results) {
524d38f307f53655a024d48528a4f73
        var teams = (results[0] && results[0].teams) || [];
524d38f307f53655a024d48528a4f73
        var events = (results[1] && results[1].events) || [];
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
        if (!events.length) return [];
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
        // Attach real team badge URLs to event rows using the free team lookup.
524d38f307f53655a024d48528a4f73
        var teamsByName = Object.create(null);
524d38f307f53655a024d48528a4f73
        teams.forEach(function (team) {
524d38f307f53655a024d48528a4f73
          if (team.strTeam) teamsByName[normalizeTeam(team.strTeam)] = team;
524d38f307f53655a024d48528a4f73
        });
524d38f307f53655a024d48528a4f73
        return events.slice(0, 20).map(function (event) {
524d38f307f53655a024d48528a4f73
          var normalized = normalizeTheSportsDbEvent(event, lg);
524d38f307f53655a024d48528a4f73
          var home = teamsByName[normalizeTeam(normalized.homeName)];
524d38f307f53655a024d48528a4f73
          var away = teamsByName[normalizeTeam(normalized.awayName)];
524d38f307f53655a024d48528a4f73
          if (home && home.strTeamBadge) normalized.homeLogoUrl = home.strTeamBadge;
524d38f307f53655a024d48528a4f73
          if (away && away.strTeamBadge) normalized.awayLogoUrl = away.strTeamBadge;
524d38f307f53655a024d48528a4f73
          return normalized;
524d38f307f53655a024d48528a4f73
        });
524d38f307f53655a024d48528a4f73
      }).catch(function () { return []; });
524d38f307f53655a024d48528a4f73
    });
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
    return Promise.all(requests).then(function (arrays) {
524d38f307f53655a024d48528a4f73
      var matches = [].concat.apply([], arrays);
524d38f307f53655a024d48528a4f73
      if (!matches.length) throw new Error('No TheSportsDB fixtures returned');
524d38f307f53655a024d48528a4f73
      attachManualForms(matches);
524d38f307f53655a024d48528a4f73
      return {
524d38f307f53655a024d48528a4f73
        source: SOURCES.THESPORTSDB,
524d38f307f53655a024d48528a4f73
        lastUpdated: new Date().toISOString(),
524d38f307f53655a024d48528a4f73
        matches: matches,
524d38f307f53655a024d48528a4f73
        usage: getApiUsage(),
524d38f307f53655a024d48528a4f73
        note: 'TheSportsDB free public test key'
524d38f307f53655a024d48528a4f73
      };
524d38f307f53655a024d48528a4f73
    });
524d38f307f53655a024d48528a4f73
  }
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  // ---------------- The Odds API (free plan) ----------------
524d38f307f53655a024d48528a4f73
  function fetchOddsApiJson(url) {
524d38f307f53655a024d48528a4f73
    if (!global.fetch) return Promise.reject(new Error('fetch unavailable'));
524d38f307f53655a024d48528a4f73
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
524d38f307f53655a024d48528a4f73
    var opts = controller ? { signal: controller.signal } : {};
524d38f307f53655a024d48528a4f73
    return new Promise(function (resolve, reject) {
524d38f307f53655a024d48528a4f73
      var timer = controller ? setTimeout(function () { controller.abort(); }, 10000) : null;
524d38f307f53655a024d48528a4f73
      global.fetch(url, opts).then(function (response) {
524d38f307f53655a024d48528a4f73
        if (timer) clearTimeout(timer);
524d38f307f53655a024d48528a4f73
        var remainingHeader = response.headers && response.headers.get ? response.headers.get('x-requests-remaining') : null;
524d38f307f53655a024d48528a4f73
        var remaining = remainingHeader !== null && remainingHeader !== '' ? parseInt(remainingHeader, 10) : null;
524d38f307f53655a024d48528a4f73
        if (!response.ok) {
524d38f307f53655a024d48528a4f73
          var httpError = new Error('The Odds API HTTP ' + response.status);
524d38f307f53655a024d48528a4f73
          httpError.status = response.status;
524d38f307f53655a024d48528a4f73
          httpError.remaining = isFinite(remaining) ? remaining : null;
524d38f307f53655a024d48528a4f73
          reject(httpError);
524d38f307f53655a024d48528a4f73
          return;
524d38f307f53655a024d48528a4f73
        }
524d38f307f53655a024d48528a4f73
        response.json().then(function (data) {
524d38f307f53655a024d48528a4f73
          resolve({ data: data, remaining: isFinite(remaining) ? remaining : null });
524d38f307f53655a024d48528a4f73
        }).catch(reject);
524d38f307f53655a024d48528a4f73
      }).catch(function (error) {
524d38f307f53655a024d48528a4f73
        if (timer) clearTimeout(timer);
524d38f307f53655a024d48528a4f73
        reject(error);
524d38f307f53655a024d48528a4f73
      });
524d38f307f53655a024d48528a4f73
    });
524d38f307f53655a024d48528a4f73
  }
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  function normalizeOddsApiEvent(event, sportConfig) {
524d38f307f53655a024d48528a4f73
    var markets = { h2h: [], totals: [] };
524d38f307f53655a024d48528a4f73
    var seen = Object.create(null);
524d38f307f53655a024d48528a4f73
    (event.bookmakers || []).forEach(function (bookmaker) {
524d38f307f53655a024d48528a4f73
      (bookmaker.markets || []).forEach(function (market) {
524d38f307f53655a024d48528a4f73
        var key = String(market.key || '').toLowerCase();
524d38f307f53655a024d48528a4f73
        if (!markets[key]) return;
524d38f307f53655a024d48528a4f73
        (market.outcomes || []).forEach(function (outcome) {
524d38f307f53655a024d48528a4f73
          var item = {
524d38f307f53655a024d48528a4f73
            name: outcome.name || '',
524d38f307f53655a024d48528a4f73
            price: Number(outcome.price),
524d38f307f53655a024d48528a4f73
            point: outcome.point !== undefined ? Number(outcome.point) : null
524d38f307f53655a024d48528a4f73
          };
524d38f307f53655a024d48528a4f73
          if (!Number.isFinite(item.price)) return;
524d38f307f53655a024d48528a4f73
          var itemKey = key + '|' + normalizeTeam(item.name) + '|' + item.point;
524d38f307f53655a024d48528a4f73
          if (!seen[itemKey] || item.price > seen[itemKey].price) {
524d38f307f53655a024d48528a4f73
            seen[itemKey] = item;
524d38f307f53655a024d48528a4f73
          }
524d38f307f53655a024d48528a4f73
        });
524d38f307f53655a024d48528a4f73
      });
524d38f307f53655a024d48528a4f73
    });
524d38f307f53655a024d48528a4f73
    Object.keys(seen).forEach(function (itemKey) {
524d38f307f53655a024d48528a4f73
      var marketKey = itemKey.split('|')[0];
524d38f307f53655a024d48528a4f73
      markets[marketKey].push(seen[itemKey]);
524d38f307f53655a024d48528a4f73
    });
524d38f307f53655a024d48528a4f73
    return {
524d38f307f53655a024d48528a4f73
      id: 'odds-api-' + String(event.id || ''),
524d38f307f53655a024d48528a4f73
      homeName: event.home_team || '',
524d38f307f53655a024d48528a4f73
      awayName: event.away_team || '',
524d38f307f53655a024d48528a4f73
      leagueName: event.sport_title || sportConfig.key,
524d38f307f53655a024d48528a4f73
      sportKey: event.sport_key || sportConfig.key,
524d38f307f53655a024d48528a4f73
      sport: sportConfig.sport,
524d38f307f53655a024d48528a4f73
      commenceTime: event.commence_time || null,
524d38f307f53655a024d48528a4f73
      odds: markets,
524d38f307f53655a024d48528a4f73
      source: SOURCES.ODDS_API
524d38f307f53655a024d48528a4f73
    };
524d38f307f53655a024d48528a4f73
  }
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  function getOddsCallsRemaining() {
524d38f307f53655a024d48528a4f73
    var value = read(STORAGE.oddsRemaining, null);
524d38f307f53655a024d48528a4f73
    var number = value === null || value === '' ? null : parseInt(value, 10);
524d38f307f53655a024d48528a4f73
    return isFinite(number) ? number : null;
524d38f307f53655a024d48528a4f73
  }
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  function oddsDemoFallback(reason) {
524d38f307f53655a024d48528a4f73
    return {
524d38f307f53655a024d48528a4f73
      source: SOURCES.DEMO,
524d38f307f53655a024d48528a4f73
      fallback: true,
524d38f307f53655a024d48528a4f73
      matches: [],
524d38f307f53655a024d48528a4f73
      fetchedAt: null,
524d38f307f53655a024d48528a4f73
      remaining: getOddsCallsRemaining(),
524d38f307f53655a024d48528a4f73
      note: reason || 'The Odds API unavailable; using demo/team-form data'
524d38f307f53655a024d48528a4f73
    };
524d38f307f53655a024d48528a4f73
  }
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  function fetchLiveOdds(options) {
524d38f307f53655a024d48528a4f73
    var opts = options || {};
524d38f307f53655a024d48528a4f73
    var now = Date.now();
524d38f307f53655a024d48528a4f73
    var requestedSport = String(opts.sport || 'soccer').toLowerCase();
524d38f307f53655a024d48528a4f73
    var sportConfig = ODDS_API_SPORTS.find(function (item) { return item.sport === requestedSport; }) || ODDS_API_SPORTS[0];
524d38f307f53655a024d48528a4f73
    var oddsCacheKey = STORAGE.oddsCache + '_' + sportConfig.key;
524d38f307f53655a024d48528a4f73
    var oddsLastCallKey = STORAGE.oddsLastCallAt + '_' + sportConfig.key;
524d38f307f53655a024d48528a4f73
    var cache = read(oddsCacheKey, null);
524d38f307f53655a024d48528a4f73
    var lastCallAt = parseInt(read(oddsLastCallKey, 0), 10) || 0;
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
    if (!opts.force && lastCallAt && (now - lastCallAt) < ODDS_CACHE_TTL_MS) {
524d38f307f53655a024d48528a4f73
      if (cache && Array.isArray(cache.matches) && cache.matches.length) {
524d38f307f53655a024d48528a4f73
        return Promise.resolve(Object.assign({}, cache, {
524d38f307f53655a024d48528a4f73
          source: SOURCES.ODDS_API,
524d38f307f53655a024d48528a4f73
          fromCache: true,
524d38f307f53655a024d48528a4f73
          remaining: cache.remaining !== undefined && cache.remaining !== null ? cache.remaining : getOddsCallsRemaining()
524d38f307f53655a024d48528a4f73
        }));
524d38f307f53655a024d48528a4f73
      }
524d38f307f53655a024d48528a4f73
      return Promise.resolve(oddsDemoFallback('The Odds API is cached for 15 minutes; using demo/team-form data'));
524d38f307f53655a024d48528a4f73
    }
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
    write(oddsLastCallKey, now);
524d38f307f53655a024d48528a4f73
    var remaining = getOddsCallsRemaining();
524d38f307f53655a024d48528a4f73
    var url = 'https://api.the-odds-api.com/v4/sports/' + encodeURIComponent(sportConfig.key)
524d38f307f53655a024d48528a4f73
      + '/odds/?apiKey=' + encodeURIComponent(ODDS_API_KEY)
524d38f307f53655a024d48528a4f73
      + '&regions=uk&markets=h2h,totals&oddsFormat=decimal';
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
    // Query only the selected sport per refresh to conserve the free monthly quota.
524d38f307f53655a024d48528a4f73
    return fetchOddsApiJson(url).then(function (result) {
524d38f307f53655a024d48528a4f73
      if (result.remaining !== null) {
524d38f307f53655a024d48528a4f73
        remaining = result.remaining;
524d38f307f53655a024d48528a4f73
        write(STORAGE.oddsRemaining, remaining);
524d38f307f53655a024d48528a4f73
        if (remaining <= 0) {
524d38f307f53655a024d48528a4f73
          var quotaError = new Error('The Odds API monthly quota is exhausted');
524d38f307f53655a024d48528a4f73
          quotaError.remaining = remaining;
524d38f307f53655a024d48528a4f73
          throw quotaError;
524d38f307f53655a024d48528a4f73
        }
524d38f307f53655a024d48528a4f73
      }
524d38f307f53655a024d48528a4f73
      var events = Array.isArray(result.data) ? result.data : [];
524d38f307f53655a024d48528a4f73
      var matches = events.map(function (event) { return normalizeOddsApiEvent(event, sportConfig); });
524d38f307f53655a024d48528a4f73
      if (!matches.length) return oddsDemoFallback('No Odds API events returned; using demo/team-form data');
524d38f307f53655a024d48528a4f73
      var payload = {
524d38f307f53655a024d48528a4f73
        source: SOURCES.ODDS_API,
524d38f307f53655a024d48528a4f73
        fallback: false,
524d38f307f53655a024d48528a4f73
        matches: matches,
524d38f307f53655a024d48528a4f73
        fetchedAt: new Date().toISOString(),
524d38f307f53655a024d48528a4f73
        remaining: remaining,
524d38f307f53655a024d48528a4f73
        calls: 1
524d38f307f53655a024d48528a4f73
      };
524d38f307f53655a024d48528a4f73
      write(oddsCacheKey, payload);
524d38f307f53655a024d48528a4f73
      return payload;
524d38f307f53655a024d48528a4f73
    }).catch(function (error) {
524d38f307f53655a024d48528a4f73
      if (error && error.remaining !== undefined && error.remaining !== null) {
524d38f307f53655a024d48528a4f73
        remaining = error.remaining;
524d38f307f53655a024d48528a4f73
        write(STORAGE.oddsRemaining, remaining);
524d38f307f53655a024d48528a4f73
      }
524d38f307f53655a024d48528a4f73
      return oddsDemoFallback(error && error.message ? error.message : 'The Odds API failed; using demo/team-form data');
524d38f307f53655a024d48528a4f73
    });
524d38f307f53655a024d48528a4f73
  }
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  // ---------------- public fetch ----------------
524d38f307f53655a024d48528a4f73
  function fetchLiveData(options) {
524d38f307f53655a024d48528a4f73
    var opts = options || {};
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
    // Manual-only refresh: re-apply saved manual forms to cached/app fallback data
524d38f307f53655a024d48528a4f73
    // without spending API calls or waiting on external services.
524d38f307f53655a024d48528a4f73
    if (opts.manualOnly) {
524d38f307f53655a024d48528a4f73
      var base = getCachedData();
524d38f307f53655a024d48528a4f73
      var manualMatches = base && Array.isArray(base.matches) && base.matches.length
524d38f307f53655a024d48528a4f73
        ? base.matches.map(function (m) { return Object.assign({}, m); })
524d38f307f53655a024d48528a4f73
        : [];
524d38f307f53655a024d48528a4f73
      if (opts.fallbackMatches && opts.fallbackMatches.length) {
524d38f307f53655a024d48528a4f73
        manualMatches = opts.fallbackMatches.map(function (m) {
524d38f307f53655a024d48528a4f73
          return {
524d38f307f53655a024d48528a4f73
            id: m.id,
524d38f307f53655a024d48528a4f73
            homeName: m.home && m.home.name,
524d38f307f53655a024d48528a4f73
            awayName: m.away && m.away.name,
524d38f307f53655a024d48528a4f73
            homeScore: null,
524d38f307f53655a024d48528a4f73
            awayScore: null,
524d38f307f53655a024d48528a4f73
            status: m.status || 'UPCOMING',
524d38f307f53655a024d48528a4f73
            minute: null,
524d38f307f53655a024d48528a4f73
            leagueName: m.league || '',
524d38f307f53655a024d48528a4f73
            leagueId: m.leagueId || '',
524d38f307f53655a024d48528a4f73
            sport: m.sport || '',
524d38f307f53655a024d48528a4f73
            country: '',
524d38f307f53655a024d48528a4f73
            homeForm: [],
524d38f307f53655a024d48528a4f73
            awayForm: [],
524d38f307f53655a024d48528a4f73
            injuries: [],
524d38f307f53655a024d48528a4f73
            lineups: null,
524d38f307f53655a024d48528a4f73
            source: 'MANUAL'
524d38f307f53655a024d48528a4f73
          };
524d38f307f53655a024d48528a4f73
        });
524d38f307f53655a024d48528a4f73
      }
524d38f307f53655a024d48528a4f73
      attachManualForms(manualMatches);
524d38f307f53655a024d48528a4f73
      return Promise.resolve({
524d38f307f53655a024d48528a4f73
        source: manualMatches.length ? SOURCES.MANUAL : SOURCES.NONE,
524d38f307f53655a024d48528a4f73
        lastUpdated: new Date().toISOString(),
524d38f307f53655a024d48528a4f73
        matches: manualMatches,
524d38f307f53655a024d48528a4f73
        usage: getApiUsage(),
524d38f307f53655a024d48528a4f73
        note: 'Manual form data applied'
524d38f307f53655a024d48528a4f73
      });
524d38f307f53655a024d48528a4f73
    }
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
    return fetchApiFootball(opts).then(function (data) {
524d38f307f53655a024d48528a4f73
      saveCachedData(data);
524d38f307f53655a024d48528a4f73
      return data;
524d38f307f53655a024d48528a4f73
    }).catch(function (apiErr) {
524d38f307f53655a024d48528a4f73
      return fetchTheSportsDb(opts).then(function (data) {
524d38f307f53655a024d48528a4f73
        saveCachedData(data);
524d38f307f53655a024d48528a4f73
        return data;
524d38f307f53655a024d48528a4f73
      }).catch(function (dbErr) {
524d38f307f53655a024d48528a4f73
        var cached = getCachedData();
524d38f307f53655a024d48528a4f73
        if (cached && cached.matches && cached.matches.length) {
524d38f307f53655a024d48528a4f73
          var out = Object.assign({}, cached, {
524d38f307f53655a024d48528a4f73
            source: SOURCES.CACHE,
524d38f307f53655a024d48528a4f73
            lastUpdated: cached.lastUpdated || cached.cachedAt,
524d38f307f53655a024d48528a4f73
            usage: getApiUsage(),
524d38f307f53655a024d48528a4f73
            offline: true,
524d38f307f53655a024d48528a4f73
            note: 'Offline fallback to last good cache'
524d38f307f53655a024d48528a4f73
          });
524d38f307f53655a024d48528a4f73
          attachManualForms(out.matches || []);
524d38f307f53655a024d48528a4f73
          return out;
524d38f307f53655a024d48528a4f73
        }
524d38f307f53655a024d48528a4f73
        // Final fallback: manual-only dataset from existing app matches if provided.
524d38f307f53655a024d48528a4f73
        if (opts.fallbackMatches && opts.fallbackMatches.length) {
524d38f307f53655a024d48528a4f73
          var manualMatches = opts.fallbackMatches.map(function (m) {
524d38f307f53655a024d48528a4f73
            return {
524d38f307f53655a024d48528a4f73
              id: m.id,
524d38f307f53655a024d48528a4f73
              homeName: m.home && m.home.name,
524d38f307f53655a024d48528a4f73
              awayName: m.away && m.away.name,
524d38f307f53655a024d48528a4f73
              homeScore: null,
524d38f307f53655a024d48528a4f73
              awayScore: null,
524d38f307f53655a024d48528a4f73
              status: m.status || 'UPCOMING',
524d38f307f53655a024d48528a4f73
              minute: null,
524d38f307f53655a024d48528a4f73
              leagueName: m.league || '',
524d38f307f53655a024d48528a4f73
              leagueId: m.leagueId || '',
524d38f307f53655a024d48528a4f73
              sport: m.sport || '',
524d38f307f53655a024d48528a4f73
              country: '',
524d38f307f53655a024d48528a4f73
              homeForm: [],
524d38f307f53655a024d48528a4f73
              awayForm: [],
524d38f307f53655a024d48528a4f73
              injuries: [],
524d38f307f53655a024d48528a4f73
              lineups: null,
524d38f307f53655a024d48528a4f73
              source: 'MANUAL'
524d38f307f53655a024d48528a4f73
            };
524d38f307f53655a024d48528a4f73
          });
524d38f307f53655a024d48528a4f73
          attachManualForms(manualMatches);
524d38f307f53655a024d48528a4f73
          return {
524d38f307f53655a024d48528a4f73
            source: SOURCES.MANUAL,
524d38f307f53655a024d48528a4f73
            lastUpdated: new Date().toISOString(),
524d38f307f53655a024d48528a4f73
            matches: manualMatches,
524d38f307f53655a024d48528a4f73
            usage: getApiUsage(),
524d38f307f53655a024d48528a4f73
            note: 'Manual data only'
524d38f307f53655a024d48528a4f73
          };
524d38f307f53655a024d48528a4f73
        }
524d38f307f53655a024d48528a4f73
        return {
524d38f307f53655a024d48528a4f73
          source: SOURCES.NONE,
524d38f307f53655a024d48528a4f73
          lastUpdated: null,
524d38f307f53655a024d48528a4f73
          matches: [],
524d38f307f53655a024d48528a4f73
          usage: getApiUsage(),
524d38f307f53655a024d48528a4f73
          note: 'No live, cached or manual data available'
524d38f307f53655a024d48528a4f73
        };
524d38f307f53655a024d48528a4f73
      });
524d38f307f53655a024d48528a4f73
    });
524d38f307f53655a024d48528a4f73
  }
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  global.ValueEdgeLiveData = {
524d38f307f53655a024d48528a4f73
    API_KEY_DEFAULT: API_KEY_DEFAULT,
524d38f307f53655a024d48528a4f73
    SOURCES: SOURCES,
524d38f307f53655a024d48528a4f73
    fetchLiveData: fetchLiveData,
524d38f307f53655a024d48528a4f73
    fetchLiveOdds: fetchLiveOdds,
524d38f307f53655a024d48528a4f73
    getOddsCallsRemaining: getOddsCallsRemaining,
524d38f307f53655a024d48528a4f73
    getCachedData: getCachedData,
524d38f307f53655a024d48528a4f73
    saveCachedData: saveCachedData,
524d38f307f53655a024d48528a4f73
    clearCache: clearCache,
524d38f307f53655a024d48528a4f73
    getLastUpdated: getLastUpdated,
524d38f307f53655a024d48528a4f73
    getApiKey: getApiKey,
524d38f307f53655a024d48528a4f73
    setApiKey: setApiKey,
524d38f307f53655a024d48528a4f73
    getAutoRefresh: getAutoRefresh,
524d38f307f53655a024d48528a4f73
    setAutoRefresh: setAutoRefresh,
524d38f307f53655a024d48528a4f73
    getRefreshInterval: getRefreshInterval,
524d38f307f53655a024d48528a4f73
    setRefreshInterval: setRefreshInterval,
524d38f307f53655a024d48528a4f73
    ensureSmartPickRefreshDefaults: ensureSmartPickRefreshDefaults,
524d38f307f53655a024d48528a4f73
    getApiUsage: getApiUsage,
524d38f307f53655a024d48528a4f73
    saveManualForm: saveManualForm,
524d38f307f53655a024d48528a4f73
    getManualForms: getManualForms,
524d38f307f53655a024d48528a4f73
    normalizeTeam: normalizeTeam,
524d38f307f53655a024d48528a4f73
    formSummary: formSummary
524d38f307f53655a024d48528a4f73
  };
524d38f307f53655a024d48528a4f73

524d38f307f53655a024d48528a4f73
  // Manual forms can be queried directly by the model when no live form exists.
524d38f307f53655a024d48528a4f73
  global.ValueEdgeLiveData.getManualFormForTeam = getManualFormForTeam;
524d38f307f53655a024d48528a4f73
})(typeof window !== 'undefined' ? window : globalThis);
524d38f307f53655a024d48528a4f73
