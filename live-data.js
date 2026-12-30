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
  var BULK_ODDS_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // v3020: cache bulk 1X2 odds for 6 hours
  var BULK_ODDS_MAX_PAGES = 3;
  var DEFAULT_BOOKMAKER_ID = 8;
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
    usage: 'valueedge_api_usage_v1',
    bulkOddsCache: 'valueedge_api_football_bulk_odds_v1',
    bookmakerId: 'valueedge_bulk_odds_bookmaker_v1'
  };
  var DAILY_REQUEST_LIMIT = 100;
  var DAILY_REQUEST_STOP_AT = 90;
  var MANUAL_REFRESH_MIN_BYPASS_MS = 15 * 60 * 1000;
  var _refreshRequestCount = 0;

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


  var PROVIDERS_STORAGE = 'valueedge_api_providers';
  var PROVIDER_DEFAULTS = {
    'api-football': { label: 'API-Football', baseUrl: 'https://v3.football.api-sports.io' },
    // No hardcoded Football-Data host: user must set/saved baseUrl (e.g. proxy).
    'football-data': { label: 'Football-Data.org', baseUrl: '' },
    'thesportsdb': { label: 'TheSportsDB', baseUrl: 'https://www.thesportsdb.com/api/v1/json' },
    'custom': { label: 'Custom', baseUrl: '' }
  };
  function uid() { return 'prov_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2,8); }
  function providerDefaultBaseUrl(type) { return (PROVIDER_DEFAULTS[type] && PROVIDER_DEFAULTS[type].baseUrl) || ''; }
  function providerDefaultLabel(type) { return (PROVIDER_DEFAULTS[type] && PROVIDER_DEFAULTS[type].label) || 'Provider'; }
  function normalizeBaseUrl(url) {
    return String(url || '').trim().replace(/\/+$/, '');
  }
  function hostFromUrl(url) {
    try { return new URL(String(url || '')).host || String(url || ''); } catch (_) { return String(url || ''); }
  }
  function normalizeProvider(p, idx) {
    var type = String((p && p.type) || 'api-football').toLowerCase();
    if (!PROVIDER_DEFAULTS[type]) type = 'custom';
    var baseUrl = normalizeBaseUrl((p && p.baseUrl) || '');
    if (!baseUrl) baseUrl = normalizeBaseUrl(providerDefaultBaseUrl(type));
    var key = String((p && p.key) || '').trim();
    if (key === 'YOUR_API_KEY' || key === 'PASTE_KEY' || key.indexOf('••') !== -1) key = '';
    var status = String((p && p.status) || 'not_tested');
    var allowed = { not_tested:1, working:1, limit_reached:1, failed:1, format_not_supported:1 };
    if (!allowed[status]) status = 'not_tested';
    return {
      id: String((p && p.id) || uid()),
      label: String((p && p.label) || providerDefaultLabel(type) || ('API ' + ((idx||0)+1))).trim() || providerDefaultLabel(type),
      type: type,
      key: key,
      baseUrl: baseUrl,
      priority: Number.isFinite(Number(p && p.priority)) ? Number(p.priority) : ((idx||0) + 1),
      enabled: (p && p.enabled) === false ? false : true,
      status: status,
      statusMessage: String((p && p.statusMessage) || (status === 'working' ? 'Working' : (status === 'limit_reached' ? 'Limit reached' : (status === 'failed' ? 'Failed' : (status === 'format_not_supported' ? 'Key works but format not supported yet' : 'Not tested'))))),
      lastUsedAt: p && p.lastUsedAt ? String(p.lastUsedAt) : null,
      lastTestedAt: p && p.lastTestedAt ? String(p.lastTestedAt) : null
    };
  }
  function getRawSavedApiKey() {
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
        if (clean2 && clean2 !== 'YOUR_API_KEY' && clean2 !== API_KEY_DEFAULT) return clean2;
      }
    } catch (_) {}
    return '';
  }
  function migrateProvidersIfNeeded() {
    var existing = read(PROVIDERS_STORAGE, null);
    if (Array.isArray(existing)) {
      var cleaned = existing.map(function(p, i){ return normalizeProvider(p, i); }).sort(function(a,b){ return (a.priority||0)-(b.priority||0); });
      // If empty list but old key exists, migrate.
      if (!cleaned.length) {
        var oldKey = getRawSavedApiKey();
        if (oldKey) {
          cleaned = [normalizeProvider({ id: uid(), label: 'API-Football', type: 'api-football', key: oldKey, baseUrl: providerDefaultBaseUrl('api-football'), priority: 1, enabled: true, status: 'not_tested', statusMessage: 'Not tested' }, 0)];
        }
      }
      write(PROVIDERS_STORAGE, cleaned);
      return cleaned;
    }
    var oldKey2 = getRawSavedApiKey();
    var migrated = oldKey2 ? [normalizeProvider({ id: uid(), label: 'API-Football', type: 'api-football', key: oldKey2, baseUrl: providerDefaultBaseUrl('api-football'), priority: 1, enabled: true, status: 'not_tested', statusMessage: 'Not tested' }, 0)] : [];
    write(PROVIDERS_STORAGE, migrated);
    return migrated;
  }
  function getProviders() {
    var list = migrateProvidersIfNeeded();
    return Array.isArray(list) ? list.slice().sort(function(a,b){ return (a.priority||0)-(b.priority||0) || String(a.label||'').localeCompare(String(b.label||'')); }) : [];
  }
  function saveProviders(list) {
    var cleaned = (Array.isArray(list) ? list : []).map(function(p,i){ return normalizeProvider(p,i); }).sort(function(a,b){ return (a.priority||0)-(b.priority||0); });
    write(PROVIDERS_STORAGE, cleaned);
    syncPrimaryApiKeyFromProviders(cleaned);
    return cleaned;
  }
  function updateProvider(id, patch) {
    var list = getProviders();
    var next = list.map(function(p){ return p.id === id ? Object.assign({}, p, patch || {}) : p; });
    return saveProviders(next);
  }
  function syncPrimaryApiKeyFromProviders(list) {
    var providers = (Array.isArray(list) ? list : getProviders()).filter(function(p){ return p && p.enabled && p.key; });
    providers.sort(function(a,b){
      var aa = a.type === 'api-football' ? 0 : 1;
      var bb = b.type === 'api-football' ? 0 : 1;
      return aa-bb || (a.priority||0)-(b.priority||0);
    });
    var primary = providers[0] || null;
    try {
      if (primary && primary.key) global.localStorage && global.localStorage.setItem(API_KEY_STORAGE, primary.key);
      else global.localStorage && global.localStorage.removeItem(API_KEY_STORAGE);
      global.localStorage && global.localStorage.removeItem(LEGACY_API_KEY_STORAGE);
    } catch (_) {}
  }
  function getPrimaryProvider() {
    var providers = getProviders().filter(function(p){ return p && p.enabled && p.key; });
    providers.sort(function(a,b){ return (a.priority||0)-(b.priority||0); });
    return providers[0] || null;
  }
  function todayKey() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function getApiKey() {
    var primary = getPrimaryProvider();
    if (primary && primary.key) return primary.key;
    return getRawSavedApiKey() || API_KEY_DEFAULT;
  }

  function setApiKey(key) {
    // Backward-compat only: write into first provider (or create one). Never drops others.
    var clean = String(key || '').trim();
    if (clean === 'YOUR_API_KEY' || clean === 'PASTE_KEY' || clean.indexOf('••') !== -1) clean = '';
    var providers = getProviders();
    if (!providers.length) {
      if (clean) saveProviders([normalizeProvider({ label:'API-Football', type:'api-football', key:clean, baseUrl:providerDefaultBaseUrl('api-football'), priority:1, enabled:true, status:'not_tested', statusMessage:'Not tested' }, 0)]);
      else saveProviders([]);
    } else {
      var idx = providers.findIndex(function(p){ return p.type === 'api-football'; });
      if (idx < 0) idx = 0;
      providers[idx] = Object.assign({}, providers[idx], { key: clean, enabled: clean ? true : providers[idx].enabled });
      if (!clean) { providers[idx].status = 'not_tested'; providers[idx].statusMessage = 'Not tested'; }
      saveProviders(providers);
    }
    if (!clean) write(STORAGE.apiFootballHealth, { success: false, at: 0, invalid: false, message: '' });
    else {
      var prev = read(STORAGE.apiFootballHealth, null);
      if (!prev || prev.key !== clean) write(STORAGE.apiFootballHealth, { success: false, at: 0, invalid: false, message: '', key: clean, validated: false });
    }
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

  function isLimitErrorMessage(msg, status) {
    var m = String(msg || '').toLowerCase();
    return status === 429 || m.indexOf('limit') >= 0 || m.indexOf('quota') >= 0 || m.indexOf('rate limit') >= 0 || m.indexOf('too many requests') >= 0 || m.indexOf('requests limit') >= 0;
  }
  function isAuthErrorMessage(msg, status) {
    var m = String(msg || '').toLowerCase();
    return status === 401 || status === 403 || m.indexOf('invalid key') >= 0 || m.indexOf('token') >= 0 || m.indexOf('unauthorized') >= 0 || m.indexOf('forbidden') >= 0 || m.indexOf('subscription') >= 0;
  }

  function markProviderStatus(id, status, message) {
    var patch = { status: status, statusMessage: message || '', lastUsedAt: new Date().toISOString() };
    if (status === 'working' || status === 'limit_reached' || status === 'failed' || status === 'format_not_supported') patch.lastTestedAt = new Date().toISOString();
    return updateProvider(id, patch);
  }

  function normalizeFootballDataMatches(json) {
    var matches = (json && json.matches) || [];
    if (!Array.isArray(matches)) return null;
    return matches.map(function(m) {
      var home = m.homeTeam || {};
      var away = m.awayTeam || {};
      var score = (m.score && m.score.fullTime) || {};
      var status = String(m.status || 'SCHEDULED').toUpperCase();
      var isLive = status === 'IN_PLAY' || status === 'PAUSED' || status === 'LIVE';
      var isFinished = status === 'FINISHED' || status === 'AWARDED';
      var comp = m.competition || {};
      var compCode = comp.code || comp.tla || comp.id || '';
      return {
        id: 'fd-' + (m.id || (home.id||'') + '-' + (away.id||'') + '-' + (m.utcDate||'')),
        homeName: home.name || home.shortName || home.tla || 'Home',
        awayName: away.name || away.shortName || away.tla || 'Away',
        homeLogoUrl: home.crest || '',
        awayLogoUrl: away.crest || '',
        homeScore: score.home != null ? score.home : null,
        awayScore: score.away != null ? score.away : null,
        status: isLive ? 'LIVE' : (isFinished ? 'FINISHED' : 'UPCOMING'),
        minute: m.minute || null,
        leagueName: comp.name || compCode || 'League',
        leagueId: compCode ? ('fd-' + compCode) : (comp.id ? ('fd-' + comp.id) : 'fd-league'),
        leagueCode: compCode || '',
        sport: 'soccer',
        country: (m.area && m.area.name) || (comp.area && comp.area.name) || '',
        venue: m.venue || '',
        kickoff: m.utcDate || null,
        utcDate: m.utcDate || null,
        homeForm: [], awayForm: [], injuries: [], lineups: null,
        source: 'LIVE'
      };
    });
  }

  function normalizeTheSportsDbMatches(json) {
    var events = (json && (json.events || json.results || json.event)) || [];
    if (!Array.isArray(events)) return null;
    return events.map(function(e) {
      var status = String(e.strStatus || e.strProgress || '').toLowerCase();
      var isFinished = /match finished|ft|finished|aet|pen/.test(status);
      var isLive = /live|1h|2h|ht|in play/.test(status);
      return {
        id: 'tsdb-' + (e.idEvent || (e.strHomeTeam||'') + '-' + (e.strAwayTeam||'') + '-' + (e.dateEvent||'')),
        homeName: e.strHomeTeam || 'Home',
        awayName: e.strAwayTeam || 'Away',
        homeLogoUrl: e.strHomeTeamBadge || '',
        awayLogoUrl: e.strAwayTeamBadge || '',
        homeScore: e.intHomeScore !== null && e.intHomeScore !== undefined && e.intHomeScore !== '' ? Number(e.intHomeScore) : null,
        awayScore: e.intAwayScore !== null && e.intAwayScore !== undefined && e.intAwayScore !== '' ? Number(e.intAwayScore) : null,
        status: isLive ? 'LIVE' : (isFinished ? 'FINISHED' : 'UPCOMING'),
        minute: null,
        leagueName: e.strLeague || 'League',
        leagueId: e.idLeague ? ('tsdb-' + e.idLeague) : 'tsdb-league',
        sport: 'soccer',
        country: e.strCountry || '',
        venue: e.strVenue || '',
        kickoff: e.strTimestamp ? e.strTimestamp : ((e.dateEvent || '') + (e.strTime ? ('T' + e.strTime) : '')),
        homeForm: [], awayForm: [], injuries: [], lineups: null,
        source: 'LIVE'
      };
    }).filter(function(m){ return m.homeName && m.awayName; });
  }

  function datePlusDays(dateStr, days) {
    var d = new Date(String(dateStr) + 'T00:00:00Z');
    if (isNaN(d.getTime())) d = new Date();
    d.setUTCDate(d.getUTCDate() + (Number(days) || 0));
    return d.toISOString().slice(0, 10);
  }

  function providerFixturesRequest(provider, date) {
    var base = normalizeBaseUrl(provider.baseUrl || providerDefaultBaseUrl(provider.type) || '');
    if (provider.type === 'api-football') {
      return { url: base + '/fixtures?date=' + encodeURIComponent(date), dateFrom: date, dateTo: date };
    }
    if (provider.type === 'football-data') {
      var to = datePlusDays(date, 2); // TODAY .. TODAY+2days
      return { url: base + '/matches?dateFrom=' + encodeURIComponent(date) + '&dateTo=' + encodeURIComponent(to), dateFrom: date, dateTo: to };
    }
    if (provider.type === 'thesportsdb') {
      var key = String(provider.key || '').trim();
      var b = base;
      if (!/\/json\/[^\/]+$/.test(b)) b = b + '/' + encodeURIComponent(key);
      return { url: b + '/eventsday.php?d=' + encodeURIComponent(date) + '&s=Soccer', dateFrom: date, dateTo: date };
    }
    return { url: base + (base.indexOf('?') >= 0 ? '&' : (base.indexOf('/fixtures') >= 0 ? '?' : '/fixtures?')) + 'date=' + encodeURIComponent(date), dateFrom: date, dateTo: date };
  }

  function providerFixturesUrl(provider, date) {
    return providerFixturesRequest(provider, date).url;
  }

  function providerTestUrl(provider, date) {
    var p = normalizeProvider(provider, 0);
    var base = normalizeBaseUrl(p.baseUrl || providerDefaultBaseUrl(p.type) || '');
    if (p.type === 'football-data') {
      // Required: test endpoint is saved baseUrl + /competitions/PL/matches?status=SCHEDULED
      return base + '/competitions/PL/matches?status=SCHEDULED';
    }
    return providerFixturesUrl(p, date);
  }

  function providerHeaders(provider) {
    var key = String(provider.key || '').trim();
    if (provider.type === 'api-football') return { 'x-apisports-key': key };
    if (provider.type === 'football-data') return { 'X-Auth-Token': key };
    return {}; // TheSportsDB uses key in URL
  }

  function normalizeProviderFixtures(provider, json) {
    if (provider.type === 'api-football' || provider.type === 'custom') {
      var fixtures = (json && json.response) || [];
      if (!Array.isArray(fixtures)) {
        // custom might return football-data style
        if (json && Array.isArray(json.matches)) return normalizeFootballDataMatches(json);
        if (json && Array.isArray(json.events)) return normalizeTheSportsDbMatches(json);
        return { error: 'format_not_supported' };
      }
      // Custom providers must actually return a recognized shape; a missing "response"
      // key means an unsupported format (not merely "no matches today").
      if (provider.type === 'custom' && !(json && Object.prototype.hasOwnProperty.call(json, 'response'))) {
        return { error: 'format_not_supported' };
      }
      return { matches: fixtures.map(function(f){ return normalizeApiFootballFixture(f, f.league || null); }), rawCount: fixtures.length };
    }
    if (provider.type === 'football-data') {
      if (!json || !Array.isArray(json.matches)) return { error: 'format_not_supported' };
      var mapped = normalizeFootballDataMatches(json) || [];
      return { matches: mapped, rawCount: json.matches.length };
    }
    if (provider.type === 'thesportsdb') {
      var events = (json && (json.events || json.results)) || null;
      if (!Array.isArray(events)) {
        // sometimes null means no events
        if (json && (json.events === null || json.results === null)) return { matches: [], rawCount: 0 };
        return { error: 'format_not_supported' };
      }
      var mapped2 = normalizeTheSportsDbMatches(json) || [];
      return { matches: mapped2, rawCount: events.length };
    }
    return { error: 'format_not_supported' };
  }

  async function testProviderInner(provider) {
    var p = normalizeProvider(provider, 0);
    if (!p.key) {
      return { ok: false, status: 'failed', message: 'Missing API key', requestsThisRefresh: 0 };
    }
    if (p.type === 'api-football' && !canMakeApiRequest()) {
      return { ok: false, status: 'limit_reached', message: budgetGuardError().message, budgetBlocked: true, requestsThisRefresh: 0 };
    }
    var date = getTodayDate();
    var url = providerTestUrl(p, date);
    var headers = providerHeaders(p);
    var host = hostFromUrl(url);
    try {
      var json = await fetchJson(url, { headers: headers }, 20000);
      // detect provider-specific error bodies
      if (p.type === 'api-football' || p.type === 'custom') {
        var errors = json && json.errors;
        var hasErrors = !!(errors && (Array.isArray(errors) ? errors.length : (typeof errors === 'object' ? Object.keys(errors).length : String(errors).trim())));
        if (hasErrors) {
          var msg = typeof errors === 'string' ? errors : (Array.isArray(errors) ? String(errors[0]) : String(Object.values(errors)[0] || 'API error'));
          if (isLimitErrorMessage(msg)) return { ok: false, status: 'limit_reached', message: 'Limit reached from ' + host };
          if (isAuthErrorMessage(msg)) return { ok: false, status: 'failed', message: 'Invalid key - check and try again (' + host + ')' };
          if (p.type === 'custom') return { ok: false, status: 'format_not_supported', message: 'Key works but format not supported yet' };
          return { ok: false, status: 'failed', message: msg + ' from ' + host };
        }
        var normalized = normalizeProviderFixtures(p, json);
        if (normalized && normalized.error === 'format_not_supported') return { ok: false, status: 'format_not_supported', message: 'Key works but format not supported yet' };
        return { ok: true, status: 'working', message: 'Working (' + host + ')' };
      }
      if (p.type === 'football-data') {
        if (json && (json.errorCode || json.error || json.message) && !Array.isArray(json.matches)) {
          var fdMsg = String(json.message || json.error || json.errorCode || 'Error');
          var fdStatus = json.errorCode || json.status || null;
          if (isLimitErrorMessage(fdMsg, fdStatus)) return { ok: false, status: 'limit_reached', message: 'Limit reached from ' + host };
          if (isAuthErrorMessage(fdMsg, fdStatus)) return { ok: false, status: 'failed', message: 'Failed ' + (fdStatus || '') + ' from ' + host + ' (invalid key/auth)' };
          return { ok: false, status: 'failed', message: 'Failed ' + (fdStatus ? (fdStatus + ' ') : '') + 'from ' + host + ': ' + fdMsg };
        }
        var nfd = normalizeProviderFixtures(p, json);
        if (nfd && nfd.error === 'format_not_supported') return { ok: false, status: 'format_not_supported', message: 'Key works but format not supported yet' };
        return { ok: true, status: 'working', message: 'Working (' + host + ')' };
      }
      if (p.type === 'thesportsdb') {
        var nts = normalizeProviderFixtures(p, json);
        if (nts && nts.error === 'format_not_supported') return { ok: false, status: 'format_not_supported', message: 'Key works but format not supported yet' };
        return { ok: true, status: 'working', message: 'Working (' + host + ')' };
      }
      var n = normalizeProviderFixtures(p, json);
      if (n && n.error === 'format_not_supported') return { ok: false, status: 'format_not_supported', message: 'Key works but format not supported yet' };
      return { ok: true, status: 'working', message: 'Working (' + host + ')' };
    } catch (err) {
      var status = err && err.status;
      var msg2 = (err && err.message) ? String(err.message) : 'Request failed';
      if (isLimitErrorMessage(msg2, status)) return { ok: false, status: 'limit_reached', message: 'Limit reached ' + (status ? ('(' + status + ') ') : '') + 'from ' + host };
      if (isAuthErrorMessage(msg2, status)) return { ok: false, status: 'failed', message: 'Failed ' + (status ? (status + ' ') : '') + 'from ' + host + ' (invalid key/auth)' };
      if (status) return { ok: false, status: 'failed', message: 'Failed ' + status + ' from ' + host };
      // Network/CORS/abort errors have no HTTP status; include the host tried instead of generic "NetworkError".
      return { ok: false, status: 'failed', message: 'Failed (network/CORS) from ' + host + (msg2 ? (': ' + msg2) : '') };
    }
  }

  async function testProvider(provider) {
    // Test button counts as a request (1 request) toward the daily free-plan budget.
    startRefreshRequestCounter(1);
    var p = normalizeProvider(provider, 0);
    if (p.type === 'api-football' && !canMakeApiRequest()) {
      return { ok: false, status: 'limit_reached', message: budgetGuardError().message, budgetBlocked: true, requestsThisRefresh: 0 };
    }
    var res = await testProviderInner(provider);
    return Object.assign({}, res, { requestsThisRefresh: getRefreshRequestCount() });
  }

  function validateApiKey(key) {
    // Backward compat for old UI: validate by testing the primary/matching provider as API-Football.
    var clean = String(key || '').trim();
    if (!clean) {
      write(STORAGE.apiFootballHealth, { success: false, at: 0, invalid: false, message: '' });
      return Promise.resolve({ ok: false, offline: true, message: 'No API key' });
    }
    var provider = getPrimaryProvider() || normalizeProvider({ type:'api-football', key: clean, baseUrl: providerDefaultBaseUrl('api-football'), label:'API-Football', priority:1, enabled:true }, 0);
    provider.key = clean;
    return testProvider(provider).then(function(result) {
      if (result.status === 'working') {
        recordApiFootballHealth(true, { statusValidated: true, message: '' });
        return { ok: true, message: 'Connected' };
      }
      if (result.status === 'limit_reached') {
        // Key may be valid but quota hit; don't mark invalid.
        write(STORAGE.apiFootballHealth, { success: false, at: Date.now(), invalid: false, message: 'Limit reached', key: clean, validated: false });
        return { ok: false, invalid: false, limitReached: true, message: 'Limit reached' };
      }
      if (result.status === 'format_not_supported') {
        write(STORAGE.apiFootballHealth, { success: false, at: Date.now(), invalid: false, message: 'Key works but format not supported yet', key: clean, validated: false });
        return { ok: false, invalid: false, formatNotSupported: true, message: 'Key works but format not supported yet' };
      }
      var invalid = /invalid key|check and try again|unauthorized|forbidden/i.test(String(result.message || ''));
      write(STORAGE.apiFootballHealth, { success: false, at: Date.now(), invalid: invalid, message: result.message || 'Invalid key - check and try again', key: clean, validated: false });
      return { ok: false, invalid: invalid, message: result.message || 'Invalid key - check and try again' };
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
    if (!isFinite(mins) || mins < 15 || mins > 120) mins = Math.max(15, (isFinite(mins) ? mins : 60));
    if (mins < 15) mins = 15;
    return mins;
  }
  function setRefreshInterval(minutes) {
    var mins = parseInt(minutes, 10);
    if (!isFinite(mins)) mins = 15;
    if (mins < 15) mins = 15;
    if (mins > 120) mins = 120;
    write(STORAGE.refreshInterval, mins);
    return mins;
  }

  function getApiUsage() {
    var usage = read(STORAGE.usage, null);
    var date = todayKey();
    if (!usage || usage.date !== date) {
      usage = { date: date, used: 0, limit: DAILY_REQUEST_LIMIT };
      write(STORAGE.usage, usage);
    }
    usage.limit = DAILY_REQUEST_LIMIT;
    usage.stopAt = DAILY_REQUEST_STOP_AT;
    usage.remainingBudget = Math.max(0, DAILY_REQUEST_STOP_AT - (Number(usage.used) || 0));
    return usage;
  }

  function incrementApiUsage(count) {
    var usage = getApiUsage();
    usage.used += (count || 1);
    usage.date = todayKey();
    write(STORAGE.usage, usage);
    return usage;
  }

  function noteDirectApiFootballRequest(url) {
    _refreshRequestCount = (_refreshRequestCount | 0) + 1;
    incrementApiUsage(1);
    return _refreshRequestCount;
  }

  function canMakeApiRequest() {
    var usage = getApiUsage();
    return (Number(usage.used) || 0) < DAILY_REQUEST_STOP_AT;
  }

  function budgetGuardError() {
    var usage = getApiUsage();
    var err = new Error('Daily API budget guard: ' + (usage.used || 0) + '/' + DAILY_REQUEST_LIMIT + ' used (stopped at ' + DAILY_REQUEST_STOP_AT + '). No more requests today.');
    err.budgetGuard = true;
    err.status = 'budget';
    return err;
  }

  var _refreshRequestBudget = Infinity;
  function startRefreshRequestCounter(maxRequests) { _refreshRequestCount = 0; _refreshRequestBudget = (Number(maxRequests) > 0 ? Number(maxRequests) : Infinity); }
  function getRefreshRequestCount() { return _refreshRequestCount | 0; }
  function getRefreshRequestBudget() { return _refreshRequestBudget; }
  function noteRefreshRequest(url, providerType) {
    // Count API-Football HTTP requests against the 100/day free-plan guard.
    // (Football-Data/TheSportsDB requests are tracked separately by their own quotas; we still count them here for visibility when routed through this client.)
    _refreshRequestCount = (_refreshRequestCount | 0) + 1;
    return _refreshRequestCount;
  }
  function getFixturesCacheAgeMs() {
    var cache = getFixturesCache();
    var t = cache && cache.fetchedAt ? Date.parse(cache.fetchedAt) : (cache && cache.lastUpdated ? Date.parse(cache.lastUpdated) : NaN);
    if (!isFinite(t)) return null;
    return Math.max(0, Date.now() - t);
  }
  function formatAge(ms) {
    if (ms == null || !isFinite(ms)) return 'unknown';
    var s = Math.floor(ms/1000); if (s < 60) return s + 's';
    var m = Math.floor(s/60); if (m < 60) return m + 'm';
    var h = Math.floor(m/60); return h + 'h ' + (m%60) + 'm';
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

  function isApiFootballRequest(url, options) {
    var p = (options && options.__providerType) || '';
    if (p === 'api-football') return true;
    try {
      var u = String(url || '');
      if (u.indexOf('api-football') >= 0 || u.indexOf('api-sports.io') >= 0) return true;
    } catch (_) {}
    var h = (options && options.headers) || {};
    return !!(h['x-apisports-key'] || h['X-APISPORTS-KEY']);
  }

  function fetchJson(url, options, timeoutMs) {
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var opts = Object.assign({}, options || {});
    if (controller) opts.signal = controller.signal;
    var timeout = typeof timeoutMs === 'number' ? timeoutMs : 5000;
    console.log('[ValueEdge] fetch:', url);

    return new Promise(function (resolve, reject) {
      var countAsApiFootball = isApiFootballRequest(url, options);
      if (countAsApiFootball && !canMakeApiRequest()) {
        return reject(budgetGuardError());
      }
      if (countAsApiFootball && getRefreshRequestCount() >= getRefreshRequestBudget()) {
        var capErr = new Error('Refresh request cap reached (' + getRefreshRequestBudget() + ' max). Skipping extra API call.');
        capErr.status = 'cap';
        return reject(capErr);
      }
      if (countAsApiFootball) {
        noteRefreshRequest(url, 'api-football');
        incrementApiUsage(1); // count every API-Football request
      } else {
        noteRefreshRequest(url, (options && options.__providerType) || null);
      }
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
      statusShort: String(status || 'NS').toUpperCase(),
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
    options = options || {};
    var provider = options.provider || null;
    var key = (provider && provider.key) || getApiKey();
    if (!key || key === API_KEY_DEFAULT) return Promise.reject(new Error('No API-Football key configured'));

    var base = normalizeBaseUrl((provider && provider.baseUrl) || providerDefaultBaseUrl('api-football') || 'https://v3.football.api-sports.io');
    var date = options.date || getTodayDate();
    var dateTo = options.dateTo || datePlusDays(date, 1); // fetch today + tomorrow for upcoming fixtures
    var headers = { 'x-apisports-key': key };
    var debugMeta = { provider: (provider && (provider.label || provider.type)) || 'API-Football', providerType: (provider && provider.type) || 'api-football', dateFrom: date, dateTo: dateTo, httpStatus: null, fixturesFetched: 0 };
    var calls = 0;
    var validKeyResponse = false;
    var authError = null;
    var hadNetworkError = false;
    var lastHttpStatus = null;

    function fetchDay(day) {
      var url = base + '/fixtures?date=' + encodeURIComponent(day);
      calls += 1;
      return fetchJson(url, { headers: headers, __providerType: 'api-football' }, 20000).then(function (json) {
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
            var authErr = new Error(msg || 'Invalid key - check and try again');
            authErr.auth = true;
            throw authErr;
          }
          console.error('[ValueEdge] API-Football fixtures error:', msg, json);
          throw new Error(msg || 'Fixtures fetch failed');
        }
        validKeyResponse = true;
        var fixtures = (json && json.response) || [];
        return Array.isArray(fixtures) ? fixtures : [];
      });
    }

    // Primary endpoint (correct, date-based): today's fixtures. Also fetch tomorrow so upcoming fixtures appear.
    return fetchDay(date).then(function (fixturesToday) {
      return fetchDay(dateTo).then(function (fixturesTomorrow) {
        return fixturesToday.concat(fixturesTomorrow);
      }).catch(function (e) {
        // If tomorrow fails but today succeeded, still return today's fixtures.
        console.warn('[ValueEdge] API-Football tomorrow fixtures fetch failed, using today only:', e && e.message);
        hadNetworkError = true;
        return fixturesToday;
      });
    }).then(function (fixtures) {
      var rawCount = Array.isArray(fixtures) ? fixtures.length : 0;
      console.log('[ValueEdge] fixtures count=', rawCount, 'date=', date, 'to=', dateTo);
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
        console.info('[ValueEdge] No matches today for', date, 'to', dateTo);
        return {
          source: SOURCES.API_FOOTBALL,
          lastUpdated: new Date().toISOString(),
          matches: [],
          usage: getApiUsage(),
          note: 'No matches today',
          noMatchesToday: true,
          rawCount: rawCount,
          mappedCount: mappedCount,
          httpStatus: 200,
          debug: Object.assign({}, debugMeta, { httpStatus: 200, fixturesFetched: rawCount, matchesMapped: mappedCount, dateFrom: date, dateTo: dateTo })
        };
      }

      // Free-plan guard: NO per-match odds/prediction/detail bulk calls during refresh.
      // (Fixtures only: today + tomorrow = max 2 requests.)
      var detailRequests = [];
      return Promise.all(detailRequests).then(function () {
        return {
          source: SOURCES.API_FOOTBALL,
          lastUpdated: new Date().toISOString(),
          matches: matches,
          usage: getApiUsage(),
          note: calls + ' API calls attempted',
          noMatchesToday: false,
          rawCount: rawCount,
          mappedCount: mappedCount,
          httpStatus: 200,
          debug: Object.assign({}, debugMeta, { httpStatus: 200, fixturesFetched: rawCount, matchesMapped: mappedCount })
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

    var oddsCacheAgeMs = lastCallAt ? Math.max(0, now - lastCallAt) : null;
    var oddsFresh60 = !!(lastCallAt && oddsCacheAgeMs != null && oddsCacheAgeMs < ODDS_CACHE_TTL_MS);
    var oddsFresh15 = !!(oddsFresh60 && oddsCacheAgeMs < MANUAL_REFRESH_MIN_BYPASS_MS);
    if ((!opts.force || oddsFresh15 || opts.cacheOnly) && oddsFresh60) {
      if (cache && Array.isArray(cache.matches) && cache.matches.length) {
        return Promise.resolve(Object.assign({}, cache, {
          source: SOURCES.ODDS_API,
          fromCache: true,
          requestsThisRefresh: 0,
          cacheAgeMs: oddsCacheAgeMs,
          note: (opts.force && oddsFresh15) ? ('Odds cache age ' + formatAge(oddsCacheAgeMs) + ' (<15 min) - 0 requests') : cache.note,
          remaining: cache.remaining !== undefined && cache.remaining !== null ? cache.remaining : getOddsCallsRemaining()
        }));
      }
      return Promise.resolve(oddsOfflineResult('No recent live odds are cached; 0 requests made'));
    }
    if (opts.cacheOnly) {
      return Promise.resolve(oddsOfflineResult('Odds from cache only (0 requests)'));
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

  // ---------------- v3020 bulk 1X2 odds (cached 6h, max 3 pages) ----------------
  function getBulkOddsBookmaker() {
    var saved = Number(read(STORAGE.bookmakerId, null));
    if (isFinite(saved) && saved > 0) return Math.floor(saved);
    return DEFAULT_BOOKMAKER_ID;
  }

  function setBulkOddsBookmaker(id) {
    var v = Number(id);
    if (!isFinite(v) || v <= 0) v = DEFAULT_BOOKMAKER_ID;
    v = Math.floor(v);
    if (getBulkOddsBookmaker() !== v) {
      try { global.localStorage && global.localStorage.removeItem(STORAGE.bulkOddsCache); } catch (_) {}
    }
    write(STORAGE.bookmakerId, v);
    return v;
  }

  function getTodayBulkOddsCache() {
    var cache = read(STORAGE.bulkOddsCache, null);
    if (!cache || !cache.byFixtureId || typeof cache.byFixtureId !== 'object') return null;
    return cache;
  }

  function getTodayBulkOddsCacheAgeMs() {
    var cache = getTodayBulkOddsCache();
    var t = cache && cache.fetchedAt ? Date.parse(cache.fetchedAt) : NaN;
    if (!isFinite(t)) return null;
    return Math.max(0, Date.now() - t);
  }

  function bulkBetsHaveMatchWinner(bets) {
    return (bets || []).some(function (bet) { return /match winner|1x2|full time result|match result/i.test(String(bet && bet.name || '')); });
  }

  function bulkBetsHaveGoalsOU(bets) {
    return (bets || []).some(function (bet) {
      if (!/over\/under|total goals|goals over\/under/i.test(String(bet && bet.name || ''))) return false;
      return (bet.values || []).some(function (v) { return /^(over|under)\s+\d+(?:\.\d+)?$/i.test(String(v && (v.value || v.name) || '').trim()); });
    });
  }

  // v3021: group by bookmaker.id first; use ONE bookmaker only (first with Match Winner + Goals O/U).
  // Never merge bets/values from different bookmaker ids into the same market.
  function selectSingleBulkBookmaker(bookmakers, preferredId) {
    var byId = Object.create(null);
    var order = [];
    (Array.isArray(bookmakers) ? bookmakers : []).forEach(function (b, idx) {
      if (!b || !Array.isArray(b.bets) || !b.bets.length) return;
      var key = b.id != null ? String(b.id) : ('name:' + String(b.name || idx));
      if (!byId[key]) { byId[key] = []; order.push(key); }
      byId[key].push(b);
    });
    var groups = order.map(function (key) {
      // Same-id duplicates: pick one entry, never concatenate their bets.
      var bm = byId[key].slice().sort(function (a, b) { return (b.bets || []).length - (a.bets || []).length; })[0];
      return { id: key, bm: bm, bets: bm.bets || [], name: bm.name || '' };
    });
    var hasMw = function (g) { return bulkBetsHaveMatchWinner(g.bets); };
    var hasBoth = function (g) { return hasMw(g) && bulkBetsHaveGoalsOU(g.bets); };
    var pref = preferredId != null ? String(preferredId) : '';
    var chosen = groups.find(hasBoth)
      || (pref ? (groups.find(function (g) { return g.id === pref && hasMw(g); }) || null) : null)
      || groups.find(hasMw)
      || groups[0]
      || null;
    return chosen;
  }

  function normalizeBulkOddsEntry(entry, bookmakerId) {
    var fixtureId = String((entry && entry.fixture && entry.fixture.id) != null ? entry.fixture.id : '');
    var out = { fixtureId: fixtureId, raw: entry || null };
    if (!fixtureId) return out;
    var bookmakers = Array.isArray(entry && entry.bookmakers) ? entry.bookmakers : [];
    var chosen = selectSingleBulkBookmaker(bookmakers, bookmakerId);
    var bm = chosen ? chosen.bm : null;
    if (!bm) return out;
    out.bookmakerId = chosen.id;
    out.bookmakerName = chosen.name;
    var bets = chosen.bets;
    var bet = bets.find(function (b) {
      return /match winner|1x2|full time result|match result/i.test(String(b.name || ''));
    }) || bets.find(function (b) {
      var vals = (b.values || []).map(function (v) { return String(v.value || '').toLowerCase(); });
      return vals.length >= 3 && vals.some(function (v) { return /^home|^1$|^draw|^x$/i.test(v); });
    }) || null;
    if (!bet) return out;
    var homeTeam = String((entry.teams && entry.teams.home && entry.teams.home.name) || '').toLowerCase().trim();
    var awayTeam = String((entry.teams && entry.teams.away && entry.teams.away.name) || '').toLowerCase().trim();
    var values = Array.isArray(bet.values) ? bet.values : [];
    function findOdd(re, extra) {
      var found = values.find(function (v) {
        var label = String(v.value || v.name || '').toLowerCase().trim();
        return re.test(label) || (extra && extra === label);
      });
      var odd = found ? Number(found.odd) : NaN;
      return isFinite(odd) && odd > 1 ? odd : null;
    }
    var homeOdd = findOdd(/^home$|^1$|^h$/i, homeTeam);
    var drawOdd = findOdd(/^draw$|^x$|^d$/i, 'draw');
    var awayOdd = findOdd(/^away$|^2$|^a$/i, awayTeam);
    if (homeOdd == null || drawOdd == null || awayOdd == null) return out;
    var margin = (1 / homeOdd) + (1 / drawOdd) + (1 / awayOdd) - 1;
    var favIsHome = homeOdd <= awayOdd;
    out.homeOdd = homeOdd;
    out.drawOdd = drawOdd;
    out.awayOdd = awayOdd;
    out.margin = Math.max(0, margin);
    out.favouriteOdd = favIsHome ? homeOdd : awayOdd;
    out.favouriteSide = favIsHome ? 'home' : 'away';
    return out;
  }

  function bulkOddsResult(cache, info) {
    var entries = Object.keys(cache.byFixtureId || {}).map(function (k) { return cache.byFixtureId[k]; });
    var oddsFixtures = entries.filter(function (e) { return e && isFinite(e.homeOdd) && isFinite(e.drawOdd) && isFinite(e.awayOdd); }).length;
    var ageMs = info.ageMs != null ? info.ageMs : 0;
    return {
      source: SOURCES.API_FOOTBALL,
      cached: !!info.cached,
      date: cache.date,
      bookmaker: cache.bookmaker,
      fetchedAt: cache.fetchedAt || null,
      pagesFetched: Number(cache.pagesFetched) || 0,
      maxPages: Number(cache.maxPages) || BULK_ODDS_MAX_PAGES,
      hasMorePages: !!cache.hasMorePages,
      byFixtureId: cache.byFixtureId,
      fixtureCount: entries.length,
      oddsFixtures: oddsFixtures,
      requestsThisAction: Number(info.requestsThisAction) || 0,
      cacheAgeMs: ageMs,
      cacheAge: formatAge(ageMs),
      cacheAgeMin: ageMs == null ? null : Math.floor(ageMs / 60000),
      provider: info.provider || (cache.provider || 'API-Football'),
      providerType: info.providerType || 'api-football',
      usage: getApiUsage(),
      error: null
    };
  }

  // GET /odds?date=TODAY&bookmaker=8 (+ page), max 3 pages, cached 6h.
  // Every page counts as 1 API-Football request against the 100/day free-plan guard.
  function fetchTodayBulkOdds(options) {
    options = options || {};
    var meta = getProviderSelectionMeta();
    var apiProviders = meta.enabled.filter(function (p) { return p && p.type === 'api-football' && p.key; });
    var provider = options.provider || apiProviders[0] || null;
    if (!provider || provider.type !== 'api-football' || !provider.key) {
      return Promise.reject(new Error('No enabled API-Football provider with key configured for bulk odds'));
    }
    provider = normalizeProvider(provider, 0);
    var key = provider.key;
    var base = normalizeBaseUrl(provider.baseUrl || providerDefaultBaseUrl('api-football') || 'https://v3.football.api-sports.io');
    var date = options.date || getTodayDate();
    var bookmaker = Number(options.bookmaker || getBulkOddsBookmaker() || DEFAULT_BOOKMAKER_ID);
    var maxPages = Math.min(BULK_ODDS_MAX_PAGES, Math.max(1, Number(options.maxPages) || BULK_ODDS_MAX_PAGES));
    var headers = { 'x-apisports-key': key };

    var cache = getTodayBulkOddsCache();
    var ageMs = getTodayBulkOddsCacheAgeMs();
    var cacheFresh = !!(cache && cache.date === date && ageMs != null && ageMs <= BULK_ODDS_CACHE_TTL_MS && cache.byFixtureId && Object.keys(cache.byFixtureId).length);
    if (cacheFresh && !options.force) {
      console.log('[ValueEdge] Using cached bulk odds (' + formatAge(ageMs) + ' old)');
      return Promise.resolve(bulkOddsResult(cache, { cached: true, ageMs: ageMs, requestsThisAction: 0, provider: provider.label, providerType: provider.type }));
    }
    if (!canMakeApiRequest()) return Promise.reject(budgetGuardError());

    startRefreshRequestCounter(maxPages);
    var byFixtureId = Object.create(null);
    var pagesFetched = 0;
    var hasMorePages = false;

    function fetchPage(page) {
      var url = base + '/odds?date=' + encodeURIComponent(date) + '&bookmaker=' + encodeURIComponent(bookmaker) + '&page=' + page;
      return fetchJson(url, { headers: headers, __providerType: 'api-football' }, 20000).then(function (json) {
        var errors = json && json.errors;
        var hasErrors = !!(errors && (Array.isArray(errors) ? errors.length : (typeof errors === 'object' ? Object.keys(errors).length : String(errors).trim())));
        if (hasErrors) {
          var msg = typeof errors === 'string' ? errors : (Array.isArray(errors) ? String(errors[0] || 'API error') : String(Object.values(errors)[0] || 'API error'));
          throw new Error(msg || 'Bulk odds fetch failed');
        }
        var list = Array.isArray(json && json.response) ? json.response : [];
        list.forEach(function (entry) {
          var norm = normalizeBulkOddsEntry(entry, bookmaker);
          if (norm.fixtureId) byFixtureId[norm.fixtureId] = norm;
        });
        pagesFetched = page;
        var paging = json && json.paging;
        hasMorePages = !!(paging && Number(paging.current) < Number(paging.total) && list.length > 0);
        return list;
      });
    }

    return fetchPage(1).then(function () {
      function nextPage(page) {
        if (!hasMorePages || page > maxPages) return Promise.resolve();
        return fetchPage(page).then(function () {
          return nextPage(page + 1);
        }).catch(function (e) {
          console.warn('[ValueEdge] Bulk odds page ' + page + ' failed, keeping ' + pagesFetched + ' page(s):', e && e.message);
          hasMorePages = false;
        });
      }
      return nextPage(2);
    }).then(function () {
      var payload = {
        date: date,
        bookmaker: bookmaker,
        fetchedAt: new Date().toISOString(),
        pagesFetched: pagesFetched,
        maxPages: maxPages,
        hasMorePages: hasMorePages && pagesFetched >= maxPages,
        byFixtureId: byFixtureId,
        provider: provider.label || provider.type,
        providerType: provider.type
      };
      var result = bulkOddsResult(payload, { cached: false, ageMs: 0, requestsThisAction: getRefreshRequestCount(), provider: provider.label, providerType: provider.type });
      // Never cache empty or error results.
      if (result.oddsFixtures > 0) write(STORAGE.bulkOddsCache, payload);
      return result;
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
  // ---------------- multi-provider fetch (priority + fallback) ----------------
  function fetchProviderFixtures(provider, options) {
    var p = normalizeProvider(provider, 0);
    var date = (options && options.date) || getTodayDate();
    var req = providerFixturesRequest(p, date);
    var url = req.url;
    var headers = providerHeaders(p);
    var baseMeta = { provider: p.label || p.type, providerType: p.type, dateFrom: req.dateFrom, dateTo: req.dateTo, url: url, host: hostFromUrl(url) };
    if (p.type === 'api-football' || p.type === 'custom') {
      // API-Football-shaped responses (custom may follow the same schema).
      return fetchApiFootball(Object.assign({}, options || {}, { provider: p })).then(function (data) {
        return Object.assign({}, data || {}, { httpStatus: 200, debug: Object.assign({}, baseMeta, { httpStatus: 200, fixturesFetched: (data && data.rawCount) || ((data && data.matches) || []).length, provider: p.label || p.type }) });
      }).catch(function (err) {
        try { if (err && !err.host) err.host = hostFromUrl(url); } catch (_) {}
        err.debug = Object.assign({}, baseMeta, { httpStatus: err.status || 'network', fixturesFetched: 0, error: err.message || String(err) });
        throw err;
      });
    }
    return fetchJson(url, { headers: headers }, 20000).then(function (json) {
      var normalized = normalizeProviderFixtures(p, json);
      if (normalized && normalized.error === 'format_not_supported') {
        var e = new Error('Key works but format not supported yet');
        e.formatNotSupported = true;
        e.host = hostFromUrl(url);
        e.debug = Object.assign({}, baseMeta, { httpStatus: 200, fixturesFetched: 0, error: e.message });
        throw e;
      }
      var matches = (normalized && Array.isArray(normalized.matches)) ? normalized.matches : [];
      var rawCount = normalized && normalized.rawCount != null ? normalized.rawCount : matches.length;
      return {
        source: SOURCES.API_FOOTBALL,
        lastUpdated: new Date().toISOString(),
        matches: matches,
        usage: getApiUsage(),
        note: matches.length ? ('Fixtures loaded from ' + (p.label || p.type) + (p.type === 'football-data' ? ' (fixtures only, no odds)' : '')) : 'No matches today',
        noMatchesToday: matches.length === 0,
        rawCount: rawCount,
        mappedCount: matches.length,
        httpStatus: 200,
        debug: Object.assign({}, baseMeta, { httpStatus: 200, fixturesFetched: rawCount, matchesMapped: matches.length })
      };
    }).catch(function (err) {
      try { if (err && !err.host) err.host = hostFromUrl(url); } catch (_) {}
      err.debug = Object.assign({}, baseMeta, { httpStatus: err.status || 'network', fixturesFetched: 0, error: err.message || String(err) });
      throw err;
    });
  }

  function classifyProviderError(err) {
    var status = err && err.status;
    var msg = (err && err.message) ? String(err.message) : 'Request failed';
    var host = err && err.host ? String(err.host) : '';
    if (err && err.formatNotSupported) return { status: 'format_not_supported', message: 'Key works but format not supported yet' };
    if (isLimitErrorMessage(msg, status)) return { status: 'limit_reached', message: 'Limit reached' + (host ? (' from ' + host) : '') };
    if (isAuthErrorMessage(msg, status)) return { status: 'failed', message: (status ? ('Failed ' + status + ' from ' + host) : ('Failed from ' + host)) + ' (invalid key/auth)' };
    if (status) return { status: 'failed', message: 'Failed ' + status + (host ? (' from ' + host) : '') };
    if (host) return { status: 'failed', message: 'Failed (network/CORS) from ' + host + (msg ? (': ' + msg) : '') };
    return { status: 'failed', message: msg };
  }

  function getProviderSelectionMeta() {
    var all = getProviders();
    var enabled = all.filter(function (p) { return p && p.enabled && p.key; });
    enabled.sort(function (a, b) { return (a.priority || 0) - (b.priority || 0); });
    return { all: all, enabled: enabled, savedCount: all.length, enabledCount: enabled.length, selected: enabled[0] || null };
  }

  // Try enabled providers in priority order (any supported type). Stop at the first success.
  // Limit/quota/auth/format failures mark that provider and fall through to the next one.
  function fetchProviderFixturesChain(options) {
    var meta = getProviderSelectionMeta();
    var providers = meta.enabled.slice();
    if (!providers.length) {
      var noProv = new Error(meta.savedCount === 0 ? 'No saved API providers' : 'No enabled API providers with keys configured');
      noProv.noProviders = true;
      noProv.debug = {
        provider: (meta.savedCount === 0 ? 'none' : ((meta.all[0] && (meta.all[0].label || meta.all[0].type)) || 'none')),
        providerType: (meta.savedCount === 0 ? 'none' : ((meta.all[0] && meta.all[0].type) || 'none')),
        fixturesFetched: 0,
        httpStatus: 'none',
        dateFrom: (options && options.date) || getTodayDate(),
        dateTo: (options && options.date) || getTodayDate(),
        savedCount: meta.savedCount,
        enabledCount: meta.enabledCount,
        error: noProv.message
      };
      return Promise.reject(noProv);
    }

    var idx = 0;
    var limitReachedCount = 0;
    var lastDebug = null;

    function tryNext() {
      if (idx >= providers.length) {
        var allLimit = limitReachedCount === providers.length;
        var err = new Error(allLimit ? 'All APIs limit reached' : 'All API providers failed');
        err.allLimitReached = allLimit;
        err.debug = Object.assign({}, lastDebug || {}, {
          provider: (lastDebug && lastDebug.provider) || ((providers[providers.length-1] && (providers[providers.length-1].label || providers[providers.length-1].type)) || 'none'),
          providerType: (lastDebug && lastDebug.providerType) || ((providers[providers.length-1] && providers[providers.length-1].type) || 'none'),
          fixturesFetched: (lastDebug && lastDebug.fixturesFetched) || 0,
          httpStatus: (lastDebug && lastDebug.httpStatus) || 'none',
          savedCount: meta.savedCount,
          enabledCount: meta.enabledCount,
          error: err.message
        });
        return Promise.reject(err);
      }
      var provider = providers[idx++];
      return fetchProviderFixtures(provider, options).then(function (data) {
        markProviderStatus(provider.id, 'working', data && data.noMatchesToday ? 'Working (no matches today)' : 'Working');
        var dbg = Object.assign({}, (data && data.debug) || {}, {
          provider: (provider.label || provider.type),
          providerType: provider.type,
          savedCount: meta.savedCount,
          enabledCount: meta.enabledCount
        });
        if (data) data.debug = dbg;
        return { data: data, provider: provider, debug: dbg };
      }).catch(function (err) {
        var classified = classifyProviderError(err);
        if (classified.status === 'limit_reached') limitReachedCount += 1;
        try { markProviderStatus(provider.id, classified.status, classified.message); } catch (_) {}
        lastDebug = Object.assign({}, err && err.debug || {}, {
          provider: (provider.label || provider.type),
          providerType: provider.type,
          savedCount: meta.savedCount,
          enabledCount: meta.enabledCount,
          httpStatus: (err && err.debug && err.debug.httpStatus) || err.status || 'network',
          fixturesFetched: (err && err.debug && err.debug.fixturesFetched) || 0,
          error: classified.message
        });
        console.warn('[ValueEdge] Provider ' + (provider.label || provider.type) + ' failed:', classified.message, '- trying next enabled provider');
        return tryNext();
      });
    }

    return tryNext();
  }

function fetchLiveData(options) {
    var opts = options || {};
    var now = new Date().toISOString();
    var today = getTodayDate();
    var meta = getProviderSelectionMeta();
    var enabledProviders = meta.enabled;
    startRefreshRequestCounter(opts.maxRequests || 3); // manual refresh max 3 requests total

    if (!enabledProviders.length) {
      var noProvMsg = meta.savedCount === 0 ? 'No saved API providers' : 'No enabled API providers with keys configured';
      recordApiFootballHealth(false, { message: noProvMsg });
      var offNo = offlineResult(noProvMsg);
      offNo.debug = {
        provider: (meta.savedCount === 0 ? 'none' : ((meta.all[0] && (meta.all[0].label || meta.all[0].type)) || 'none')),
        providerType: (meta.savedCount === 0 ? 'none' : ((meta.all[0] && meta.all[0].type) || 'none')),
        fixturesFetched: 0,
        httpStatus: 'none',
        dateFrom: today,
        dateTo: today,
        savedCount: meta.savedCount,
        enabledCount: meta.enabledCount,
        requestsThisRefresh: getRefreshRequestCount(),
        error: noProvMsg
      };
      offNo.provider = offNo.debug.provider;
      offNo.providerType = offNo.debug.providerType;
      return Promise.resolve(offNo);
    }

    if (!canMakeApiRequest()) {
      var budgetMsg = 'Daily API budget guard: ' + (getApiUsage().used || 0) + '/100 used (stopped at 90/day). Fetching stopped.';
      var offB = offlineResult(budgetMsg);
      var pSel = meta.selected || meta.all[0] || null;
      offB.provider = pSel ? (pSel.label || pSel.type) : 'none';
      offB.providerType = pSel ? pSel.type : null;
      offB.debug = {
        provider: offB.provider,
        providerType: offB.providerType,
        fixturesFetched: 0,
        httpStatus: 'budget',
        dateFrom: today,
        dateTo: today,
        savedCount: meta.savedCount,
        enabledCount: meta.enabledCount,
        requestsThisRefresh: 0,
        budgetUsed: (getApiUsage().used || 0),
        budgetLimit: DAILY_REQUEST_LIMIT,
        budgetBlocked: true,
        error: budgetMsg
      };
      offB.error = budgetMsg;
      return Promise.resolve(offB);
    }

    var cache = getFixturesCache();
    var cacheAgeMs = getFixturesCacheAgeMs();
    var cacheFresh60 = isFixturesCacheFresh(cache, today) && Array.isArray(cache.matches) && cache.matches.length > 0;
    var cacheFresh15 = cacheFresh60 && cacheAgeMs != null && cacheAgeMs < MANUAL_REFRESH_MIN_BYPASS_MS;
    var forceAllowed = !!opts.force && !cacheFresh15;
    if ((!opts.force || (opts.force && cacheFresh15)) && cacheFresh60) {
      console.log('[ValueEdge] Using cached fixtures (' + formatAge(cacheAgeMs) + ' old):', cache.lastUpdated);
      recordApiFootballHealth(true, { noMatchesToday: false, message: '' });
      var cachedProvider = (cache && (cache.provider || (cache.debug && cache.debug.provider))) || (meta.selected && (meta.selected.label || meta.selected.type)) || 'cache';
      var cachedProviderType = (cache && (cache.providerType || (cache.debug && cache.debug.providerType))) || (meta.selected && meta.selected.type) || null;
      return Promise.resolve({
        source: SOURCES.API_FOOTBALL,
        lastUpdated: cache.lastUpdated || now,
        matches: cache.matches,
        usage: getApiUsage(),
        note: (opts.force && cacheFresh15)
          ? ('Cache age ' + formatAge(cacheAgeMs) + ' (<15 min) - 0 requests')
          : (cache.note || 'Cached fixtures'),
        noMatchesToday: false,
        cached: true,
        cacheAgeMs: cacheAgeMs,
        rawCount: Array.isArray(cache.matches) ? cache.matches.length : 0,
        mappedCount: Array.isArray(cache.matches) ? cache.matches.length : 0,
        error: null,
        provider: cachedProvider,
        providerType: cachedProviderType,
        debug: Object.assign({}, (cache && cache.debug) || {}, {
          provider: cachedProvider,
          providerType: cachedProviderType,
          fixturesFetched: Array.isArray(cache.matches) ? cache.matches.length : 0,
          httpStatus: (cache && cache.debug && cache.debug.httpStatus) || 'cache',
          dateFrom: (cache && cache.debug && cache.debug.dateFrom) || today,
          dateTo: (cache && cache.debug && cache.debug.dateTo) || today,
          savedCount: meta.savedCount,
          enabledCount: meta.enabledCount,
          cached: true,
          cacheAge: formatAge(cacheAgeMs),
          requestsThisRefresh: 0
        })
      });
    }
    // forceAllowed means manual bypass is allowed (cache older than 15 min or no cache)
    opts.force = forceAllowed;

    return fetchProviderFixturesChain(opts).then(function (result) {
      var apiFootballData = result && result.data;
      var activeProvider = result && result.provider;
      var matches = Array.isArray(apiFootballData && apiFootballData.matches) ? apiFootballData.matches : [];
      var noMatchesToday = !!(apiFootballData && apiFootballData.noMatchesToday) || matches.length === 0;
      var payload = {
        source: SOURCES.API_FOOTBALL,
        lastUpdated: apiFootballData && apiFootballData.lastUpdated ? apiFootballData.lastUpdated : now,
        matches: matches,
        usage: apiFootballData && apiFootballData.usage ? apiFootballData.usage : getApiUsage(),
        note: (apiFootballData && apiFootballData.note) || (noMatchesToday ? 'No matches today' : ('Live data from ' + (activeProvider && activeProvider.label || 'API provider'))),
        noMatchesToday: noMatchesToday,
        cached: false,
        rawCount: (apiFootballData && apiFootballData.rawCount != null) ? apiFootballData.rawCount : matches.length,
        mappedCount: (apiFootballData && apiFootballData.mappedCount != null) ? apiFootballData.mappedCount : matches.length,
        error: null,
        provider: activeProvider ? (activeProvider.label || activeProvider.type) : null,
        providerType: activeProvider ? activeProvider.type : null,
        debug: Object.assign({}, (apiFootballData && apiFootballData.debug) || (result && result.debug) || {}, { requestsThisRefresh: getRefreshRequestCount(), budgetUsed: (getApiUsage().used||0), budgetLimit: DAILY_REQUEST_LIMIT })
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
      if (err && err.allLimitReached) msg = 'All APIs limit reached';
      var lower = String(msg).toLowerCase();
      var invalid = lower.indexOf('invalid key') >= 0 || lower.indexOf('token') >= 0 || lower.indexOf('subscription') >= 0;
      // Never cache empty/error results: clear cache so next Refresh retries.
      try { global.localStorage && global.localStorage.removeItem(STORAGE.fixturesCache); } catch (_) {}
      recordApiFootballHealth(false, invalid ? { invalid: true, message: msg } : { message: msg });
      var metaNow = getProviderSelectionMeta();
      var off = offlineResult(msg, { rawCount: 0, mappedCount: 0 });
      var fallbackProvider = (metaNow.selected && (metaNow.selected.label || metaNow.selected.type)) || (metaNow.savedCount === 0 ? 'none' : ((metaNow.all[0] && (metaNow.all[0].label || metaNow.all[0].type)) || 'none'));
      var fallbackType = (metaNow.selected && metaNow.selected.type) || (metaNow.savedCount === 0 ? 'none' : ((metaNow.all[0] && metaNow.all[0].type) || 'none'));
      off.debug = Object.assign({
        provider: fallbackProvider,
        providerType: fallbackType,
        fixturesFetched: 0,
        httpStatus: (err && err.status) || 'network',
        dateFrom: today,
        dateTo: today,
        savedCount: metaNow.savedCount,
        enabledCount: metaNow.enabledCount,
        error: msg
      }, (err && err.debug) || {});
      if (!off.debug.provider || off.debug.provider === 'none') { off.debug.provider = fallbackProvider; off.debug.providerType = fallbackType; }
      off.debug.savedCount = metaNow.savedCount;
      off.debug.enabledCount = metaNow.enabledCount;
      off.debug.requestsThisRefresh = getRefreshRequestCount();
      off.debug.budgetUsed = (getApiUsage().used || 0);
      off.debug.budgetLimit = DAILY_REQUEST_LIMIT;
      off.debug.error = off.debug.error || msg;
      off.provider = off.debug.provider || null;
      off.providerType = off.debug.providerType || null;
      return off;
    });
  }

  global.ValueEdgeLiveData = {
    API_KEY_DEFAULT: API_KEY_DEFAULT,
    SOURCES: SOURCES,
    fetchLiveData: fetchLiveData,
    fetchLiveOdds: fetchLiveOdds,
    fetchTodayBulkOdds: fetchTodayBulkOdds,
    getTodayBulkOddsCache: getTodayBulkOddsCache,
    getTodayBulkOddsCacheAgeMs: getTodayBulkOddsCacheAgeMs,
    getBulkOddsBookmaker: getBulkOddsBookmaker,
    setBulkOddsBookmaker: setBulkOddsBookmaker,
    formatAge: formatAge,
    getOddsCallsRemaining: getOddsCallsRemaining,
    getLastUpdated: getLastUpdated,
    getApiUsage: getApiUsage,
    getRefreshRequestCount: getRefreshRequestCount,
    getFixturesCacheAgeMs: getFixturesCacheAgeMs,
    canMakeApiRequest: canMakeApiRequest,
    startRefreshRequestCounter: startRefreshRequestCounter,
    noteDirectApiFootballRequest: noteDirectApiFootballRequest,
    getApiKey: getApiKey,
    getApiKeyError: getApiKeyError,
    validateApiKey: validateApiKey,
    getApiStatus: getApiStatus,
    getLiveStatus: getLiveStatus,
    setApiKey: setApiKey,
    getProviders: getProviders,
    saveProviders: saveProviders,
    updateProvider: updateProvider,
    testProvider: testProvider,
    getProviderDefaults: function () {
      return {
        apiFootballBaseUrl: providerDefaultBaseUrl('api-football'),
        footballDataBaseUrl: providerDefaultBaseUrl('football-data'),
        theSportsDbBaseUrl: providerDefaultBaseUrl('thesportsdb'),
        customBaseUrl: providerDefaultBaseUrl('custom')
      };
    },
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
