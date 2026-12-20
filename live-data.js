/*
 * ValueEdge live-data layer (browser only, no backend).
 *
 * Live sources:
 *  - API-Football fixtures, scores, forms, lineups, and injuries
 *  - The Odds API bookmaker prices
 *  - Empty OFFLINE result if the live source is unavailable
 *
 * Public API (window.ValueEdgeLiveData):
 *  fetchLiveData(options) -> Promise<normalized data or empty OFFLINE result>
 *  fetchLiveOdds(options) -> Promise<live odds or empty OFFLINE result>
 *  getApiKey(), setApiKey(key), getApiStatus()
 *  getAutoRefresh(), setAutoRefresh(bool), getApiUsage()
 */

(function (global) {
  'use strict';

  // User: replace [YOUR_KEY] with your key from the-odds-api.com - Free plan 500 calls/month.
  const ODDS_API_KEY = "YOUR_ODDS_API_KEY";
  var API_KEY_DEFAULT = ''; // no fake key; input must be empty until user saves a real one
  var API_KEY_STORAGE = 'apiFootballKey';
  var LEGACY_API_KEY_STORAGE = 'valueedge_api_football_key_v1';
  var ODDS_CACHE_TTL_MS = 60 * 60 * 1000;
  var ODDS_API_SPORTS = [
    { key: 'soccer_epl', sport: 'soccer' },
    { key: 'cricket_ipl', sport: 'cricket' },
    { key: 'rugby_league_nrl', sport: 'rugby' }
  ];
  var STORAGE = {
    apiKey: API_KEY_STORAGE,
    autoRefresh: 'valueedge_auto_refresh_v2',
    refreshInterval: 'valueedge_refresh_interval',
    smartPickRefreshDefaults: 'valueedge_smart_pick_refresh_defaults_v2',
    apiFootballHealth: 'valueedge_api_football_health_v1',
    lastFetchSuccess: 'lastFetchSuccess',
    lastFetchTime: 'lastFetchTime',
    fixturesCache: 'valueedge_fixtures_cache_v1',
    oddsCache: 'valueedge_odds_api_cache_v1',
    oddsLastCallAt: 'valueedge_odds_api_last_call_v1',
    oddsRemaining: 'valueedge_odds_api_remaining_v1',
    usage: 'valueedge_api_usage_v1'
  };

  var SOURCES = {
    API_FOOTBALL: 'API-FOOTBALL',
    ODDS_API: 'ODDS_API',
    OFFLINE: 'OFFLINE'
  };

  // API-Football league IDs for the v1 focus set (PSL + EPL + UCL + common big leagues).
  var API_FOOTBALL_LEAGUES = [
    { id: 218, name: 'PSL', country: 'South Africa' },
    { id: 39, name: 'Premier League', country: 'England' },
    { id: 140, name: 'La Liga', country: 'Spain' },
    { id: 135, name: 'Serie A', country: 'Italy' },
    { id: 78, name: 'Bundesliga', country: 'Germany' },
    { id: 61, name: 'Ligue 1', country: 'France' },
    { id: 2, name: 'Champions League', country: 'Europe' }
  ];

  // ---------------- storage helpers ----------------
  function read(key, fallback) {
    try {
      var raw = global.localStorage && global.localStorage.getItem(key);
      return raw !== null && raw !== undefined ? JSON.parse(raw) : fallback;
    } catch (e) {
      try {
        var raw2 = global.localStorage && global.localStorage.getItem(key);
        return raw2 !== null && raw2 !== undefined ? raw2 : fallback;
      } catch (_) {
        return fallback;
      }
    }
  }

  function write(key, value) {
    try {
      if (global.localStorage) global.localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      return false;
    }
  }

  function todayKey() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function getApiKey() {
    // Primary: requested key name (raw string). Also migrate legacy JSON-stored key.
    try {
      var raw = global.localStorage && global.localStorage.getItem(API_KEY_STORAGE);
      if (raw !== null && raw !== undefined) {
        var clean = String(raw).trim();
        if (clean && clean !== 'YOUR_API_KEY' && clean !== 'PASTE_KEY' && clean.indexOf('••') === -1) return clean;
      }
    } catch (_) {}
    try {
      var legacy = read(LEGACY_API_KEY_STORAGE, '');
      if (legacy && typeof legacy === 'string') {
        var clean2 = String(legacy).trim();
        if (clean2 && clean2 !== 'YOUR_API_KEY' && clean2 !== API_KEY_DEFAULT) {
          try { global.localStorage.setItem(API_KEY_STORAGE, clean2); } catch (_) {}
          return clean2;
        }
      }
    } catch (_) {}
    return API_KEY_DEFAULT;
  }

  function setApiKey(key) {
    var clean = String(key || '').trim();
    // Remove fake/placeholder values.
    if (clean === 'YOUR_API_KEY' || clean === 'PASTE_KEY' || clean.indexOf('••') !== -1) clean = '';
    try {
      if (!clean) {
        global.localStorage && global.localStorage.removeItem(API_KEY_STORAGE);
      } else {
        // REQUIRED: save must use localStorage.setItem('apiFootballKey', key.trim()).
        global.localStorage && global.localStorage.setItem(API_KEY_STORAGE, clean);
      }
    } catch (e) {
      // Re-throw so caller can show real error reason.
      throw e;
    }
    if (!clean) {
      write(STORAGE.apiFootballHealth, { success: false, at: 0, invalid: false, message: '' });
    } else {
      var prev = read(STORAGE.apiFootballHealth, null);
      if (!prev || prev.key !== clean) {
        write(STORAGE.apiFootballHealth, { success: false, at: 0, invalid: false, message: '', key: clean, validated: false });
      }
    }
    return getApiKey();
  }

  function getApiKeyError() {
    var key = getApiKey();
    if (!key) return '';
    var health = read(STORAGE.apiFootballHealth, null);
    if (health && health.key === key && health.invalid) {
      return health.message || 'Invalid key - check and try again';
    }
    return '';
  }

  function validateApiKey(key) {
    var clean = String(key || '').trim();
    if (!clean) {
      write(STORAGE.apiFootballHealth, { success: false, at: 0, invalid: false, message: '' });
      return Promise.resolve({ ok: false, offline: true, message: 'No API key' });
    }
    var headers = { 'x-apisports-key': clean };
    var url = 'https://v3.football.api-sports.io/status';
    console.log('[ValueEdge] validateApiKey() calling /status');

    // Validate key via /status (20s timeout).
    return fetchJson(url, { headers: headers }, 20000).then(function (json) {
      var errors = json && json.errors;
      var hasErrors = !!(errors && (Array.isArray(errors) ? errors.length : (typeof errors === 'object' ? Object.keys(errors).length : String(errors).trim())));
      var account = json && json.response && (json.response.account || json.response.subscription || json.response.requests) ? json.response : null;
      if (hasErrors || !account) {
        var msg = 'Invalid key - check and try again';
        if (errors && typeof errors === 'object' && !Array.isArray(errors)) {
          var vals = Object.keys(errors).map(function (k) { return errors[k]; }).filter(Boolean);
          if (vals.length) msg = 'Invalid key - ' + String(vals[0]);
        } else if (typeof errors === 'string' && errors.trim()) {
          msg = 'Invalid key - ' + errors.trim();
        } else if (Array.isArray(errors) && errors.length) {
          msg = 'Invalid key - ' + String(errors[0]);
        }
        write(STORAGE.apiFootballHealth, { success: false, at: Date.now(), invalid: true, message: msg, key: clean, validated: false });
        return { ok: false, invalid: true, message: msg };
      }
      // store usage if present
      try {
        var req = account.requests || {};
        if (req.current !== undefined || req.limit_day !== undefined) {
          var usage = { date: todayKey(), used: req.current != null ? Number(req.current) : null, limit: req.limit_day != null ? Number(req.limit_day) : null, remaining: req.limit_day != null && req.current != null ? (Number(req.limit_day) - Number(req.current)) : null };
          write(STORAGE.usage, usage);
        }
      } catch (_) {}
      // Status validated. Mark LIVE source-of-truth; fixtures are fetched separately in background.
      recordApiFootballHealth(true, { statusValidated: true, message: '' });
      return { ok: true, message: 'Connected' };
    }).catch(function (err) {
      var msg = (err && err.message) ? String(err.message) : 'Validation failed';
      console.error('[ValueEdge] API key validation failed:', err);
      var lower = msg.toLowerCase();
      var timedOut = err && (err.name === 'AbortError' || lower.indexOf('timeout') >= 0 || lower.indexOf('timed out') >= 0 || lower.indexOf('aborted') >= 0);
      if (timedOut) {
        write(STORAGE.apiFootballHealth, { success: false, at: 0, invalid: false, message: 'API timed out - check internet', key: clean, validated: false });
        return { ok: false, invalid: false, network: true, timeout: true, message: 'API timed out - check internet' };
      }
      var authInvalid = lower.indexOf('401') >= 0 || lower.indexOf('403') >= 0 || lower.indexOf('invalid key') >= 0 || lower.indexOf('token') >= 0;

      // If clearly an auth error, mark invalid with exact reason.
      if (authInvalid) {
        var invalidMsg = 'Invalid key - check and try again';
        write(STORAGE.apiFootballHealth, { success: false, at: Date.now(), invalid: true, message: invalidMsg, key: clean, validated: false });
        return { ok: false, invalid: true, message: invalidMsg };
      }

      // CORS/network/opaque failure: do NOT mark a valid key as invalid.
      // Fallback: attempt a no-cors request to confirm reachability; then trust-save the key
      // and let the real data fetch determine live status.
      if (typeof fetch === 'function') {
        return fetch(url, { method: 'GET', mode: 'no-cors', headers: headers }).then(function () {
          console.warn('[ValueEdge] /status blocked by CORS; key saved locally, will verify on live fetch.');
          write(STORAGE.apiFootballHealth, { success: false, at: 0, invalid: false, message: 'Saved. Verifying on live fetch (CORS blocked status check).', key: clean, validated: false, corsBypass: true });
          return { ok: true, message: 'Saved (status check blocked by CORS; will verify on live fetch)', corsBypass: true };
        }).catch(function (corsErr) {
          console.error('[ValueEdge] API key validation network/CORS fallback failed:', corsErr);
          // Still do not mark invalid for CORS/network; keep key saved and let user refresh.
          write(STORAGE.apiFootballHealth, { success: false, at: 0, invalid: false, message: 'Saved. Could not validate due to browser/network; try Refresh Now.', key: clean, validated: false, corsBypass: true });
          return { ok: true, message: 'Saved (could not validate due to network/CORS; try Refresh Now)', corsBypass: true };
        });
      }

      write(STORAGE.apiFootballHealth, { success: false, at: 0, invalid: false, message: msg, key: clean, validated: false });
      return { ok: false, invalid: false, network: true, message: msg };
    });
  }

  function getTodayDate() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function recordApiFootballHealth(success, opts) {
    var prev = read(STORAGE.apiFootballHealth, null) || {};
    var state = {
      success: !!success,
      at: Date.now(),
      invalid: !!(opts && opts.invalid),
      message: (opts && opts.message) || '',
      key: getApiKey(),
      corsBypass: !!(opts && opts.corsBypass),
      noMatchesToday: !!(opts && opts.noMatchesToday),
      statusValidated: !!(opts && opts.statusValidated)
    };
    // Preserve invalid auth state for same key when a later fetch fails generically.
    if (!state.success && !opts && prev && prev.key === getApiKey()) {
      if (prev.invalid) {
        state.invalid = true;
        state.message = prev.message || 'Invalid key - check and try again';
      }
      if (prev.corsBypass && !state.invalid) {
        state.corsBypass = true;
        state.message = state.message || prev.message || '';
        state.noMatchesToday = !!prev.noMatchesToday;
      }
      if (prev.statusValidated && !state.invalid) state.statusValidated = true;
    }
    if (!state.success && opts && !opts.invalid && prev && prev.key === getApiKey() && prev.statusValidated) {
      // Non-auth fixture/network failure should not erase a successful /status validation.
      state.statusValidated = true;
    }
    if (state.success) { state.invalid = false; state.message = state.message || ''; state.corsBypass = false; state.statusValidated = true; }

    // Single source-of-truth flags for all pages.
    try {
      global.localStorage && global.localStorage.setItem(STORAGE.lastFetchSuccess, state.success ? 'true' : 'false');
      global.localStorage && global.localStorage.setItem(STORAGE.lastFetchTime, String(state.at || Date.now()));
    } catch (_) {}

    write(STORAGE.apiFootballHealth, state);
    return state;
  }

  function getApiStatus() {
    return getLiveStatus();
  }

  function getLiveStatus() {
    var key = getApiKey();
    if (!key) return 'OFFLINE';
    var health = read(STORAGE.apiFootballHealth, null);
    if (health && health.key === key && health.invalid) return 'OFFLINE';

    // Read canonical localStorage flags (single source of truth).
    var lastFetchSuccess = false;
    var lastFetchTime = 0;
    try {
      lastFetchSuccess = global.localStorage && global.localStorage.getItem(STORAGE.lastFetchSuccess) === 'true';
      lastFetchTime = Number(global.localStorage && global.localStorage.getItem(STORAGE.lastFetchTime) || 0);
    } catch (_) {
      lastFetchSuccess = !!(health && health.success);
      lastFetchTime = Number((health && health.at) || 0);
    }

    // Fallback to health record if flags are missing.
    if (!lastFetchTime && health && health.at) {
      lastFetchTime = Number(health.at) || 0;
      lastFetchSuccess = !!health.success;
    }

    // CORS-bypass trust save: key saved but browser couldn't validate status endpoint.
    if (health && health.key === key && health.corsBypass && !health.invalid) return 'LIVE';
    // Status validated but fixtures not fetched yet / failed non-auth: keep LIVE from status.
    if (health && health.key === key && health.statusValidated && !health.invalid) {
      var ageValidated = lastFetchTime ? (Date.now() - lastFetchTime) : Infinity;
      if (ageValidated >= 0 && ageValidated <= 24 * 60 * 60 * 1000) return 'LIVE';
    }

    var age = lastFetchTime ? (Date.now() - lastFetchTime) : Infinity;
    return (lastFetchSuccess && age >= 0 && age <= 60 * 60 * 1000) ? 'LIVE' : 'OFFLINE';
  }

  function getAutoRefresh() {
    // v2 default is OFF. Reset old sticky ON state once.
    try {
      if (!global.localStorage.getItem('valueedge_auto_refresh_v2_migrated')) {
        global.localStorage.setItem(STORAGE.autoRefresh, JSON.stringify(false));
        global.localStorage.setItem('valueedge_auto_refresh_v2_migrated', '1');
      }
    } catch (_) {}
    return !!read(STORAGE.autoRefresh, false);
  }
  function setAutoRefresh(value) { write(STORAGE.autoRefresh, !!value); return !!value; }

  function ensureSmartPickRefreshDefaults() {
    // Manual-only refresh policy (v2): default OFF, 60 min interval. No auto refresh on page load.
    if (read(STORAGE.smartPickRefreshDefaults, false)) return;
    setAutoRefresh(false);
    setRefreshInterval(60);
    write(STORAGE.smartPickRefreshDefaults, true);
  }

  function getRefreshInterval() {
    var stored = read(STORAGE.refreshInterval, 60);
    var mins = parseInt(stored, 10);
    if (!isFinite(mins) || mins < 1 || mins > 120) return 60;
    return mins;
  }
  function setRefreshInterval(minutes) {
    var mins = parseInt(minutes, 10);
    if (!isFinite(mins) || mins < 1 || mins > 120) mins = 5;
    write(STORAGE.refreshInterval, mins);
    return mins;
  }

  function getApiUsage() {
    var usage = read(STORAGE.usage, null);
    var date = todayKey();
    if (!usage || usage.date !== date) {
      usage = { date: date, used: 0, limit: 100 };
      write(STORAGE.usage, usage);
    }
    return usage;
  }

  function incrementApiUsage(count) {
    var usage = getApiUsage();
    usage.used += (count || 1);
    usage.date = todayKey();
    write(STORAGE.usage, usage);
    return usage;
  }

  function getLastUpdated() {
    var health = read(STORAGE.apiFootballHealth, null);
    return health && health.success && health.at ? new Date(Number(health.at)).toISOString() : null;
  }

  // ---------------- helpers ----------------
  function normalizeTeam(name) {
    return String(name || '')
      .toLowerCase()
      .replace(/fc|club|cf|sc/i, '')
      .replace(/[^a-z0-9]/g, '')
      .trim();
  }

  function safeFetch(url, options) {
    if (!global.fetch) return Promise.reject(new Error('fetch unavailable'));
    return global.fetch(url, options || {});
  }

  function fetchJson(url, options, timeoutMs) {
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var opts = Object.assign({}, options || {});
    if (controller) opts.signal = controller.signal;
    var timeout = typeof timeoutMs === 'number' ? timeoutMs : 5000;
    console.log('[ValueEdge] fetch:', url);

    return new Promise(function (resolve, reject) {
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        try { controller && controller.abort(); } catch (_) {}
        console.error('[ValueEdge] fetch timeout:', url);
        var timeoutErr = new Error('Timed out - check internet, tap again');
        timeoutErr.name = 'AbortError';
        reject(timeoutErr);
      }, timeout);

      safeFetch(url, opts).then(function (res) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        console.log('[ValueEdge] HTTP status:', res.status, 'for', url);
        if (!res.ok) {
          var err = new Error('HTTP ' + res.status);
          err.status = res.status;
          return reject(err);
        }
        return res.json().then(resolve).catch(reject);
      }).catch(function (err) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (err && err.name === 'AbortError') {
          console.error('[ValueEdge] fetch timeout:', url);
          var timeoutErr = new Error('Timed out - check internet, tap again');
          timeoutErr.name = 'AbortError';
          return reject(timeoutErr);
        }
        console.error('[ValueEdge] fetch error:', url, err);
        reject(err);
      });
    });
  }

  // ---------------- normalization ----------------
  function normalizeApiFootballFixture(fixture, leagueMeta) {
    var teams = fixture.teams || {};
    var goals = fixture.goals || {};
    var score = fixture.score || {};
    var status = (fixture.status || {}).short || (fixture.status || {}).long || 'NS';
    var isLive = /live|1h|2h|ht|et|p/i.test(String(fixture.status && fixture.status.long || '')) ||
      ['1H', '2H', 'HT', 'ET', 'P', 'LIVE'].indexOf(status) !== -1;
    var isFinished = /ft|aet|pen/i.test(String(status)) || (fixture.status && fixture.status.long === 'Finished');

    return {
      id: 'api-fb-' + (fixture.fixture && fixture.fixture.id),
      homeName: (teams.home && teams.home.name) || 'Home',
      awayName: (teams.away && teams.away.name) || 'Away',
      homeLogoUrl: (teams.home && teams.home.logo) || '',
      awayLogoUrl: (teams.away && teams.away.logo) || '',
      homeScore: goals.home !== null && goals.home !== undefined ? goals.home : (score.fulltime && score.fulltime.home),
      awayScore: goals.away !== null && goals.away !== undefined ? goals.away : (score.fulltime && score.fulltime.away),
      status: isLive ? 'LIVE' : (isFinished ? 'FINISHED' : 'UPCOMING'),
      minute: (fixture.status && fixture.status.elapsed) || null,
      leagueName: (leagueMeta && leagueMeta.name) || (fixture.league && fixture.league.name) || 'League',
      leagueId: (leagueMeta && ('api-fb-' + leagueMeta.id)) || 'api-fb-league',
      sport: 'soccer',
      country: (leagueMeta && leagueMeta.country) || (fixture.league && fixture.league.country) || '',
      venue: (fixture.fixture && fixture.fixture.venue && fixture.fixture.venue.name) || '',
      kickoff: fixture.fixture && fixture.fixture.date ? fixture.fixture.date : null,
      homeForm: [],
      awayForm: [],
      injuries: [],
      lineups: null,
      source: 'LIVE'
    };
  }

  // ---------------- API-Football fetch ----------------
  function fetchApiFootball(options) {
    var key = getApiKey();
    if (!key || key === API_KEY_DEFAULT) return Promise.reject(new Error('No API-Football key configured'));

    options = options || {};
    var date = options.date || getTodayDate();
    var headers = { 'x-apisports-key': key };
    var calls = 0;
    var validKeyResponse = false;
    var authError = null;
    var hadNetworkError = false;
    var lastHttpStatus = null;

    // Primary endpoint (correct, date-based): today's fixtures including not-started/live/finished.
    // Use exact requested endpoint format.
    var url = 'https://v3.football.api-sports.io/fixtures?date=' + encodeURIComponent(date);
    calls += 1;

    return fetchJson(url, { headers: headers }, 20000).then(function (json) {
      incrementApiUsage(1);
      var errors = json && json.errors;
      var hasErrors = !!(errors && (Array.isArray(errors) ? errors.length : (typeof errors === 'object' ? Object.keys(errors).length : String(errors).trim())));
      if (hasErrors) {
        var msg = '';
        if (typeof errors === 'string') msg = errors;
        else if (Array.isArray(errors)) msg = String(errors[0] || 'API error');
        else if (errors && typeof errors === 'object') {
          var vals = Object.keys(errors).map(function (k) { return errors[k]; }).filter(Boolean);
          msg = vals.length ? String(vals[0]) : 'API error';
        }
        var lower = String(msg || '').toLowerCase();
        if (lower.indexOf('key') >= 0 || lower.indexOf('token') >= 0 || lower.indexOf('subscription') >= 0 || lower.indexOf('auth') >= 0) {
          throw new Error(msg || 'Invalid key - check and try again');
        }
        console.error('[ValueEdge] API-Football fixtures error:', msg, json);
        // Non-auth API error: treat as no valid data.
        throw new Error(msg || 'Fixtures fetch failed');
      }

      validKeyResponse = true;
      var fixtures = (json && json.response) || [];
      var rawCount = Array.isArray(fixtures) ? fixtures.length : 0;
      console.log('[ValueEdge] fixtures count=', rawCount, 'date=', date);
      var mappedList = fixtures.map(function (f) { return normalizeApiFootballFixture(f, f.league || null); });
      var mappedCount = mappedList.length;
      var seen = Object.create(null);
      var matches = [];
      mappedList.forEach(function (m) {
        var id = String(m && m.id || '');
        if (!id || seen[id]) return;
        seen[id] = true;
        matches.push(m);
      });

      if (!matches.length) {
        if (authError) throw new Error(authError);
        if (!validKeyResponse && hadNetworkError) {
          var err = new Error(lastHttpStatus ? ('Fixtures fetch failed (HTTP ' + lastHttpStatus + ')') : 'Fixtures fetch failed');
          if (lastHttpStatus) err.status = lastHttpStatus;
          throw err;
        }
        // Key/endpoint worked but no games today: this is NOT an error.
        console.info('[ValueEdge] No matches today for', date);
        return {
          source: SOURCES.API_FOOTBALL,
          lastUpdated: new Date().toISOString(),
          matches: [],
          usage: getApiUsage(),
          note: 'No matches today',
          noMatchesToday: true,
          rawCount: rawCount,
          mappedCount: mappedCount
        };
      }

      // Form/injuries/lineups for a small subset to protect the 100/day limit.
      var sample = matches.slice(0, Math.min(options.detailLimit || 4, matches.length));
      var detailRequests = [];

      sample.forEach(function (m) {
        var fixtureId = String(m.id).replace('api-fb-', '');

        // Injuries endpoint
        calls += 1;
        detailRequests.push(
          fetchJson('https://v3.football.api-sports.io/fixtures/injuries?fixture=' + fixtureId, { headers: headers }, 7000)
            .then(function (json) {
              incrementApiUsage(1);
              var injuries = (json && json.response) || [];
              m.injuries = injuries.map(function (i) {
                return {
                  team: (i.team && i.team.name) || '',
                  player: (i.player && i.player.name) || 'Unknown player',
                  position: (i.player && i.player.position) || '',
                  status: (i.player && i.player.reason) || (i.player && i.player.status) || 'Out'
                };
              });
            }).catch(function () {})
        );

        // Lineups endpoint
        calls += 1;
        detailRequests.push(
          fetchJson('https://v3.football.api-sports.io/fixtures/lineups?fixture=' + fixtureId, { headers: headers }, 7000)
            .then(function (json) {
              incrementApiUsage(1);
              var lineups = (json && json.response) || [];
              if (lineups.length) {
                var home = lineups.find(function (l) { return l.team && normalizeTeam(l.team.name) === normalizeTeam(m.homeName); });
                var away = lineups.find(function (l) { return l.team && normalizeTeam(l.team.name) === normalizeTeam(m.awayName); });
                m.lineups = {
                  home: { confirmed: !!(home && home.players && home.players.length), players: (home && home.players) || [] },
                  away: { confirmed: !!(away && away.players && away.players.length), players: (away && away.players) || [] }
                };
              }
            }).catch(function () {})
        );

        // Last-5 form for each team via team statistics endpoint (uses season stats as a form proxy).
        [m.homeName, m.awayName].forEach(function (teamName) {
          calls += 1;
          detailRequests.push(
            fetchJson('https://v3.football.api-sports.io/teams?search=' + encodeURIComponent(teamName), { headers: headers }, 7000)
              .then(function (json) {
                incrementApiUsage(1);
                var team = (json && json.response && json.response[0]) || null;
                if (!team) return;
                var teamId = team.team.id;
                return fetchJson('https://v3.football.api-sports.io/fixtures?team=' + teamId + '&last=5', { headers: headers }, 7000)
                  .then(function (statsJson) {
                    incrementApiUsage(1);
                    var vargames = (statsJson && statsJson.response) || [];
                    var form = vargames.slice(0, 5).map(function (g) {
                      var isHome = g.teams && g.teams.home && normalizeTeam(g.teams.home.name) === normalizeTeam(teamName);
                      var gf = g.goals && g.goals.home !== null && g.goals.home !== undefined ? g.goals.home : 0;
                      var ga = g.goals && g.goals.away !== null && g.goals.away !== undefined ? g.goals.away : 0;
                      if (!isHome) { var t = gf; gf = ga; ga = t; }
                      return { gf: gf, ga: ga };
                    });
                    if (normalizeTeam(teamName) === normalizeTeam(m.homeName)) m.homeForm = form;
                    else m.awayForm = form;
                  }).catch(function () {});
              }).catch(function () {})
          );
        });
      });

      return Promise.all(detailRequests).then(function () {
        return {
          source: SOURCES.API_FOOTBALL,
          lastUpdated: new Date().toISOString(),
          matches: matches,
          usage: getApiUsage(),
          note: calls + ' API calls attempted',
          noMatchesToday: false,
          rawCount: rawCount,
          mappedCount: mappedCount
        };
      });
    });
  }

  // ---------------- The Odds API (free plan) ----------------
  function fetchOddsApiJson(url) {
    if (!global.fetch) return Promise.reject(new Error('fetch unavailable'));
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var opts = controller ? { signal: controller.signal } : {};
    return new Promise(function (resolve, reject) {
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        try { controller && controller.abort(); } catch (_) {}
        var timeoutErr = new Error('Timed out - check internet, tap again');
        timeoutErr.name = 'AbortError';
        reject(timeoutErr);
      }, 5000);
      global.fetch(url, opts).then(function (response) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        var remainingHeader = response.headers && response.headers.get ? response.headers.get('x-requests-remaining') : null;
        var remaining = remainingHeader !== null && remainingHeader !== '' ? parseInt(remainingHeader, 10) : null;
        if (!response.ok) {
          var httpError = new Error('The Odds API HTTP ' + response.status);
          httpError.status = response.status;
          httpError.remaining = isFinite(remaining) ? remaining : null;
          reject(httpError);
          return;
        }
        response.json().then(function (data) {
          resolve({ data: data, remaining: isFinite(remaining) ? remaining : null });
        }).catch(reject);
      }).catch(function (error) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (error && error.name === 'AbortError') {
          var timeoutErr = new Error('Timed out - check internet, tap again');
          timeoutErr.name = 'AbortError';
          reject(timeoutErr);
          return;
        }
        reject(error);
      });
    });
  }

  function normalizeOddsApiEvent(event, sportConfig) {
    var markets = { h2h: [], totals: [] };
    var seen = Object.create(null);
    (event.bookmakers || []).forEach(function (bookmaker) {
      (bookmaker.markets || []).forEach(function (market) {
        var key = String(market.key || '').toLowerCase();
        if (!markets[key]) return;
        (market.outcomes || []).forEach(function (outcome) {
          var item = {
            name: outcome.name || '',
            price: Number(outcome.price),
            point: outcome.point !== undefined ? Number(outcome.point) : null
          };
          if (!Number.isFinite(item.price)) return;
          var itemKey = key + '|' + normalizeTeam(item.name) + '|' + item.point;
          if (!seen[itemKey] || item.price > seen[itemKey].price) {
            seen[itemKey] = item;
          }
        });
      });
    });
    Object.keys(seen).forEach(function (itemKey) {
      var marketKey = itemKey.split('|')[0];
      markets[marketKey].push(seen[itemKey]);
    });
    return {
      id: 'odds-api-' + String(event.id || ''),
      homeName: event.home_team || '',
      awayName: event.away_team || '',
      leagueName: event.sport_title || sportConfig.key,
      sportKey: event.sport_key || sportConfig.key,
      sport: sportConfig.sport,
      commenceTime: event.commence_time || null,
      odds: markets,
      source: SOURCES.ODDS_API
    };
  }

  function getOddsCallsRemaining() {
    var value = read(STORAGE.oddsRemaining, null);
    var number = value === null || value === '' ? null : parseInt(value, 10);
    return isFinite(number) ? number : null;
  }

  function oddsOfflineResult(reason) {
    return {
      source: SOURCES.OFFLINE,
      offline: true,
      matches: [],
      fetchedAt: null,
      remaining: getOddsCallsRemaining(),
      note: reason || 'No live odds are currently available'
    };
  }

  function fetchLiveOdds(options) {
    var opts = options || {};
    var now = Date.now();
    var requestedSport = String(opts.sport || 'soccer').toLowerCase();
    var sportConfig = ODDS_API_SPORTS.find(function (item) { return item.sport === requestedSport; }) || ODDS_API_SPORTS[0];
    var oddsCacheKey = STORAGE.oddsCache + '_' + sportConfig.key;
    var oddsLastCallKey = STORAGE.oddsLastCallAt + '_' + sportConfig.key;
    var cache = read(oddsCacheKey, null);
    var lastCallAt = parseInt(read(oddsLastCallKey, 0), 10) || 0;

    if (!opts.force && lastCallAt && (now - lastCallAt) < ODDS_CACHE_TTL_MS) {
      if (cache && Array.isArray(cache.matches) && cache.matches.length) {
        return Promise.resolve(Object.assign({}, cache, {
          source: SOURCES.ODDS_API,
          fromCache: true,
          remaining: cache.remaining !== undefined && cache.remaining !== null ? cache.remaining : getOddsCallsRemaining()
        }));
      }
      return Promise.resolve(oddsOfflineResult('No recent live odds are cached; waiting for the next API request'));
    }

    write(oddsLastCallKey, now);
    var remaining = getOddsCallsRemaining();
    var url = 'https://api.the-odds-api.com/v4/sports/' + encodeURIComponent(sportConfig.key)
      + '/odds/?apiKey=' + encodeURIComponent(ODDS_API_KEY)
      + '&regions=uk&markets=h2h,totals&oddsFormat=decimal';

    // Query only the selected sport per refresh to conserve the free monthly quota.
    return fetchOddsApiJson(url).then(function (result) {
      if (result.remaining !== null) {
        remaining = result.remaining;
        write(STORAGE.oddsRemaining, remaining);
        if (remaining <= 0) {
          var quotaError = new Error('The Odds API monthly quota is exhausted');
          quotaError.remaining = remaining;
          throw quotaError;
        }
      }
      var events = Array.isArray(result.data) ? result.data : [];
      var matches = events.map(function (event) { return normalizeOddsApiEvent(event, sportConfig); });
      if (!matches.length) {
        try { global.localStorage && global.localStorage.removeItem(oddsCacheKey); } catch (_) {}
        return oddsOfflineResult('No live odds events were returned');
      }
      var payload = {
        source: SOURCES.ODDS_API,
        offline: false,
        matches: matches,
        fetchedAt: new Date().toISOString(),
        remaining: remaining,
        calls: 1
      };
      // Cache only non-empty odds results.
      write(oddsCacheKey, payload);
      return payload;
    }).catch(function (error) {
      if (error && error.remaining !== undefined && error.remaining !== null) {
        remaining = error.remaining;
        write(STORAGE.oddsRemaining, remaining);
      }
      try { global.localStorage && global.localStorage.removeItem(oddsCacheKey); } catch (_) {}
      return oddsOfflineResult(error && error.message ? error.message : 'The Odds API request failed');
    });
  }

  // ---------------- public live fetch ----------------
  function getFixturesCache() {
    return read(STORAGE.fixturesCache, null);
  }

  function isFixturesCacheFresh(cache, date) {
    if (!cache || cache.date !== date) return false;
    var ts = Date.parse(cache.lastUpdated || cache.fetchedAt || '');
    if (!ts) return false;
    return (Date.now() - ts) <= (60 * 60 * 1000);
  }

  function offlineResult(msg, debug) {
  return {
    source: SOURCES.OFFLINE,
    lastUpdated: new Date().toISOString(),
    matches: [],
    usage: getApiUsage(),
    note: msg || 'Offline',
    noMatchesToday: false,
    cached: false,
    rawCount: debug && debug.rawCount != null ? debug.rawCount : 0,
    mappedCount: debug && debug.mappedCount != null ? debug.mappedCount : 0,
    error: msg || 'Offline'
  };
}
function fetchLiveData(options) {
    var opts = options || {};
    var now = new Date().toISOString();
    var key = getApiKey();
    var today = getTodayDate();

    if (!key) {
      recordApiFootballHealth(false, { message: 'No API-Football key configured' });
      return Promise.resolve(offlineResult('No API-Football key configured'));
    }

    var cache = getFixturesCache();
    if (!opts.force && isFixturesCacheFresh(cache, today) && Array.isArray(cache.matches) && cache.matches.length > 0) {
      console.log('[ValueEdge] Using cached fixtures (60 min cache):', cache.lastUpdated);
      recordApiFootballHealth(true, { noMatchesToday: false, message: '' });
      return Promise.resolve({
        source: SOURCES.API_FOOTBALL,
        lastUpdated: cache.lastUpdated || now,
        matches: cache.matches,
        usage: getApiUsage(),
        note: cache.note || 'Cached fixtures',
        noMatchesToday: false,
        cached: true,
        rawCount: Array.isArray(cache.matches) ? cache.matches.length : 0,
        mappedCount: Array.isArray(cache.matches) ? cache.matches.length : 0,
        error: null
      });
    }

    return fetchApiFootball(opts).then(function (apiFootballData) {
      var matches = Array.isArray(apiFootballData && apiFootballData.matches) ? apiFootballData.matches : [];
      var noMatchesToday = !!(apiFootballData && apiFootballData.noMatchesToday) || matches.length === 0;
      var payload = {
        source: SOURCES.API_FOOTBALL,
        lastUpdated: apiFootballData && apiFootballData.lastUpdated ? apiFootballData.lastUpdated : now,
        matches: matches,
        usage: apiFootballData && apiFootballData.usage ? apiFootballData.usage : getApiUsage(),
        note: (apiFootballData && apiFootballData.note) || (noMatchesToday ? 'No matches today' : 'Live data from API-Football'),
        noMatchesToday: noMatchesToday,
        cached: false,
        rawCount: (apiFootballData && apiFootballData.rawCount != null) ? apiFootballData.rawCount : matches.length,
        mappedCount: (apiFootballData && apiFootballData.mappedCount != null) ? apiFootballData.mappedCount : matches.length,
        error: null
      };

      // Never cache empty or error results. Only cache when fixtures length > 0.
      try {
        if (matches.length > 0) {
          write(STORAGE.fixturesCache, {
            date: today,
            lastUpdated: payload.lastUpdated,
            fetchedAt: new Date().toISOString(),
            matches: payload.matches,
            note: payload.note,
            noMatchesToday: false
          });
        } else {
          try { global.localStorage && global.localStorage.removeItem(STORAGE.fixturesCache); } catch (_) {}
          console.log('[ValueEdge] Empty fixtures result - cache cleared so next Refresh retries');
        }
      } catch (e) { console.warn('[ValueEdge] Could not update fixtures cache:', e); }

      recordApiFootballHealth(true, { noMatchesToday: noMatchesToday, message: noMatchesToday ? 'No matches today' : '' });
      return payload;
    }).catch(function (err) {
      console.warn('[ValueEdge] Live fetch failed; staying OFFLINE (no demo fallback)', err);
      var msg = (err && err.message) || 'Live fetch failed';
      var lower = String(msg).toLowerCase();
      var invalid = lower.indexOf('invalid key') >= 0 || lower.indexOf('token') >= 0 || lower.indexOf('subscription') >= 0;
      // Never cache empty/error results: clear cache so next Refresh retries.
      try { global.localStorage && global.localStorage.removeItem(STORAGE.fixturesCache); } catch (_) {}
      recordApiFootballHealth(false, invalid ? { invalid: true, message: msg } : { message: msg });
      return offlineResult(msg, { rawCount: 0, mappedCount: 0 });
    });
  }

  global.ValueEdgeLiveData = {
    API_KEY_DEFAULT: API_KEY_DEFAULT,
    SOURCES: SOURCES,
    fetchLiveData: fetchLiveData,
    fetchLiveOdds: fetchLiveOdds,
    getOddsCallsRemaining: getOddsCallsRemaining,
    getLastUpdated: getLastUpdated,
    getApiKey: getApiKey,
    getApiKeyError: getApiKeyError,
    validateApiKey: validateApiKey,
    getApiStatus: getApiStatus,
    getLiveStatus: getLiveStatus,
    setApiKey: setApiKey,
    getAutoRefresh: getAutoRefresh,
    setAutoRefresh: setAutoRefresh,
    getRefreshInterval: getRefreshInterval,
    setRefreshInterval: setRefreshInterval,
    ensureSmartPickRefreshDefaults: ensureSmartPickRefreshDefaults,
    getApiUsage: getApiUsage,
    normalizeTeam: normalizeTeam
  };
})(typeof window !== 'undefined' ? window : globalThis);

window.refreshLiveData = function(opts){ return window.ValueEdgeLiveData.fetchLiveData(opts||{}); };
