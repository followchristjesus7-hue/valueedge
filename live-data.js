/*
 * ValueEdge live-data layer (browser only, no backend).
 *
 * Data sources (free tiers):
 *  - API-Football (free key): https://www.api-football.com/ (v3.football.api-sports.io)
 *  - TheSportsDB (free): https://www.thesportsdb.com/api/v1/json/3/...
 *  - localStorage cache / manual form fallback
 *
 * Public API (window.ValueEdgeLiveData):
 *  fetchLiveData(options) -> Promise<normalized data>
 *  getCachedData(), clearCache(), getLastUpdated()
 *  setApiKey(key), getApiKey()
 *  getAutoRefresh(), setAutoRefresh(bool)
 *  getApiUsage()
 *  saveManualForm(teamName, formArray), getManualForms()
 */

(function (global) {
  'use strict';

  var API_KEY_DEFAULT = 'YOUR_API_KEY';
  var STORAGE = {
    apiKey: 'valueedge_api_football_key_v1',
    autoRefresh: 'valueedge_auto_refresh_v1',
    refreshInterval: 'valueedge_refresh_interval',
    smartPickRefreshDefaults: 'valueedge_smart_pick_refresh_defaults_v1',
    cache: 'valueedge_live_cache_v1',
    manualForms: 'valueedge_manual_forms_v1',
    usage: 'valueedge_api_usage_v1'
  };

  var SOURCES = {
    API_FOOTBALL: 'API-FOOTBALL',
    THESPORTSDB: 'THESPORTSDB',
    CACHE: 'CACHE',
    MANUAL: 'MANUAL',
    NONE: 'NONE'
  };

  var SPORT_DB_LEAGUES = [
    { league: 'English Premier League', sport: 'soccer', country: 'England' },
    { league: 'La Liga', sport: 'soccer', country: 'Spain' },
    { league: 'Serie A', sport: 'soccer', country: 'Italy' },
    { league: 'Bundesliga', sport: 'soccer', country: 'Germany' },
    { league: 'Ligue 1', sport: 'soccer', country: 'France' },
    { league: 'Champions League', sport: 'soccer', country: 'Europe' },
    { league: 'Premiership Rugby', sport: 'rugby', country: 'England' },
    { league: 'United Rugby Championship', sport: 'rugby', country: 'International' },
    { league: 'Indian Premier League', sport: 'cricket', country: 'India' },
    { league: 'Big Bash League', sport: 'cricket', country: 'Australia' }
  ];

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
      return fallback;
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
    var key = read(STORAGE.apiKey, API_KEY_DEFAULT);
    return key && key !== API_KEY_DEFAULT ? String(key).trim() : API_KEY_DEFAULT;
  }

  function setApiKey(key) {
    var clean = String(key || '').trim();
    if (!clean) clean = API_KEY_DEFAULT;
    write(STORAGE.apiKey, clean);
    return getApiKey();
  }

  function getAutoRefresh() { return !!read(STORAGE.autoRefresh, true); }
  function setAutoRefresh(value) { write(STORAGE.autoRefresh, !!value); return !!value; }

  function ensureSmartPickRefreshDefaults() {
    if (read(STORAGE.smartPickRefreshDefaults, false)) return;
    setAutoRefresh(true);
    setRefreshInterval(5);
    write(STORAGE.smartPickRefreshDefaults, true);
  }

  function getRefreshInterval() {
    var stored = read(STORAGE.refreshInterval, 5);
    var mins = parseInt(stored, 10);
    if (!isFinite(mins) || mins < 1 || mins > 120) return 5;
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

  function getCachedData() { return read(STORAGE.cache, null); }
  function saveCachedData(data) {
    var payload = Object.assign({}, data, {
      cachedAt: new Date().toISOString(),
      source: data && data.source ? data.source : SOURCES.CACHE
    });
    write(STORAGE.cache, payload);
    return payload;
  }
  function clearCache() {
    try { if (global.localStorage) global.localStorage.removeItem(STORAGE.cache); } catch (e) {}
  }
  function getLastUpdated() {
    var cached = getCachedData();
    return cached && cached.lastUpdated ? cached.lastUpdated : (cached && cached.cachedAt ? cached.cachedAt : null);
  }

  function getManualFormForTeam(teamName) {
    var entry = getManualForms()[normalizeTeam(teamName)];
    return entry || null;
  }

  function getManualForms() { return read(STORAGE.manualForms, {}); }
  function saveManualForm(teamName, form) {
    if (!teamName) return null;
    var forms = getManualForms();
    forms[normalizeTeam(teamName)] = {
      team: teamName,
      form: normalizeForm(form),
      updatedAt: new Date().toISOString()
    };
    write(STORAGE.manualForms, forms);
    return forms[normalizeTeam(teamName)];
  }

  // ---------------- helpers ----------------
  function normalizeTeam(name) {
    return String(name || '')
      .toLowerCase()
      .replace(/fc|club|cf|sc/i, '')
      .replace(/[^a-z0-9]/g, '')
      .trim();
  }

  function parseScore(text) {
    var m = String(text || '').match(/(\d+)\s*[-–:]\s*(\d+)/);
    if (!m) return null;
    return { gf: parseInt(m[1], 10), ga: parseInt(m[2], 10) };
  }

  function normalizeForm(form) {
    if (!form) return [];
    if (typeof form === 'string') {
      return String(form).split(',').map(parseScore).filter(Boolean).slice(0, 5);
    }
    if (Array.isArray(form)) {
      return form.map(function (item) {
        if (typeof item === 'string') return parseScore(item);
        if (item && typeof item === 'object') {
          var gf = item.gf !== undefined ? item.gf : item.for;
          var ga = item.ga !== undefined ? item.ga : item.against;
          if (gf !== undefined && ga !== undefined) return { gf: Number(gf), ga: Number(ga) };
        }
        return null;
      }).filter(Boolean).slice(0, 5);
    }
    return [];
  }

  function formResult(entry) {
    if (!entry) return '?';
    return entry.gf > entry.ga ? 'W' : (entry.gf === entry.ga ? 'D' : 'L');
  }

  function formSummary(form) {
    var arr = normalizeForm(form);
    return {
      form: arr,
      results: arr.map(formResult),
      gfAvg: arr.length ? arr.reduce(function (s, m) { return s + m.gf; }, 0) / arr.length : null,
      gaAvg: arr.length ? arr.reduce(function (s, m) { return s + m.ga; }, 0) / arr.length : null
    };
  }

  function safeFetch(url, options) {
    if (!global.fetch) return Promise.reject(new Error('fetch unavailable'));
    return global.fetch(url, options || {});
  }

  function fetchJson(url, options, timeoutMs) {
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var opts = Object.assign({}, options || {});
    if (controller) opts.signal = controller.signal;

    return new Promise(function (resolve, reject) {
      var timer = null;
      if (controller && timeoutMs) {
        timer = setTimeout(function () { controller.abort(); }, timeoutMs);
      }
      safeFetch(url, opts).then(function (res) {
        if (timer) clearTimeout(timer);
        if (!res.ok) return reject(new Error('HTTP ' + res.status));
        return res.json().then(resolve).catch(reject);
      }).catch(function (err) {
        if (timer) clearTimeout(timer);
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
      kickoff: fixture.fixture && fixture.fixture.date ? fixture.fixture.date : null,
      homeForm: [],
      awayForm: [],
      injuries: [],
      lineups: null,
      source: 'LIVE'
    };
  }

  function normalizeTheSportsDbEvent(event, leagueMeta) {
    return {
      id: 'tsdb-' + (event.idEvent || event.id),
      homeName: event.strHomeTeam || 'Home',
      awayName: event.strAwayTeam || 'Away',
      homeLogoUrl: event.strHomeTeamBadge || event.strHomeTeamLogo || '',
      awayLogoUrl: event.strAwayTeamBadge || event.strAwayTeamLogo || '',
      homeScore: event.intHomeScore !== null && event.intHomeScore !== undefined ? Number(event.intHomeScore) : null,
      awayScore: event.intAwayScore !== null && event.intAwayScore !== undefined ? Number(event.intAwayScore) : null,
      status: event.strStatus === 'Live' || /live/i.test(event.strStatus || '') ? 'LIVE' : (/\d/.test(String(event.intHomeScore)) ? 'FINISHED' : 'UPCOMING'),
      minute: null,
      leagueName: leagueMeta.league || event.strLeague || 'League',
      leagueId: 'tsdb-' + String(leagueMeta.league || event.strLeague || '').replace(/\s+/g, '-').toLowerCase(),
      sport: leagueMeta.sport || 'soccer',
      country: leagueMeta.country || '',
      kickoff: event.dateEvent && event.strTime ? (event.dateEvent + 'T' + event.strTime) : event.dateEvent,
      homeForm: [],
      awayForm: [],
      injuries: [],
      lineups: null,
      source: 'LIVE'
    };
  }

  function attachManualForms(matches) {
    var forms = getManualForms();
    matches.forEach(function (m) {
      var hf = forms[normalizeTeam(m.homeName)];
      var af = forms[normalizeTeam(m.awayName)];
      if (hf) {
        m.homeForm = hf.form.slice();
        m.formSource = 'MANUAL';
      }
      if (af) {
        m.awayForm = af.form.slice();
        m.formSource = 'MANUAL';
      }
    });
    return matches;
  }

  // ---------------- API-Football fetch ----------------
  function fetchApiFootball(options) {
    var key = getApiKey();
    if (!key || key === API_KEY_DEFAULT) return Promise.reject(new Error('No API-Football key configured'));

    var season = options.season || new Date().getFullYear();
    var leagues = options.apiFootballLeagues || API_FOOTBALL_LEAGUES;
    var calls = 0;
    var headers = { 'x-apisports-key': key };

    // Fixtures for all focus leagues (count against free tier).
    var fixtureRequests = leagues.map(function (lg) {
      calls += 1;
      var url = 'https://v3.football.api-sports.io/fixtures?league=' + lg.id + '&season=' + season;
      return fetchJson(url, { headers: headers }, 8000).then(function (json) {
        incrementApiUsage(1);
        var fixtures = (json && json.response) || [];
        return fixtures.map(function (f) { return normalizeApiFootballFixture(f, lg); });
      }).catch(function () { return []; });
    });

    return Promise.all(fixtureRequests).then(function (arrays) {
      var matches = [].concat.apply([], arrays);
      if (!matches.length) throw new Error('No API-Football fixtures returned');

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
        attachManualForms(matches);
        return {
          source: SOURCES.API_FOOTBALL,
          lastUpdated: new Date().toISOString(),
          matches: matches,
          usage: getApiUsage(),
          note: calls + ' API calls attempted'
        };
      });
    });
  }

  // ---------------- TheSportsDB fetch (free public test key) ----------------
  function fetchTheSportsDb(options) {
    var leagues = options.sportsDbLeagues || SPORT_DB_LEAGUES;
    var requests = leagues.map(function (lg) {
      // The former public key "3" was retired by TheSportsDB; "123" is their
      // published test key. Team records include strTeamBadge where available.
      var teamsUrl = 'https://www.thesportsdb.com/api/v1/json/123/search_all_teams.php?l=' + encodeURIComponent(lg.league);
      var eventsUrl = 'https://www.thesportsdb.com/api/v1/json/123/eventsseason.php?l=' + encodeURIComponent(lg.league);

      return Promise.all([
        fetchJson(teamsUrl, null, 9000).catch(function () { return { teams: null }; }),
        fetchJson(eventsUrl, null, 9000).catch(function () { return { events: null }; })
      ]).then(function (results) {
        var teams = (results[0] && results[0].teams) || [];
        var events = (results[1] && results[1].events) || [];

        if (!events.length) return [];

        // Attach real team badge URLs to event rows using the free team lookup.
        var teamsByName = Object.create(null);
        teams.forEach(function (team) {
          if (team.strTeam) teamsByName[normalizeTeam(team.strTeam)] = team;
        });
        return events.slice(0, 20).map(function (event) {
          var normalized = normalizeTheSportsDbEvent(event, lg);
          var home = teamsByName[normalizeTeam(normalized.homeName)];
          var away = teamsByName[normalizeTeam(normalized.awayName)];
          if (home && home.strTeamBadge) normalized.homeLogoUrl = home.strTeamBadge;
          if (away && away.strTeamBadge) normalized.awayLogoUrl = away.strTeamBadge;
          return normalized;
        });
      }).catch(function () { return []; });
    });

    return Promise.all(requests).then(function (arrays) {
      var matches = [].concat.apply([], arrays);
      if (!matches.length) throw new Error('No TheSportsDB fixtures returned');
      attachManualForms(matches);
      return {
        source: SOURCES.THESPORTSDB,
        lastUpdated: new Date().toISOString(),
        matches: matches,
        usage: getApiUsage(),
        note: 'TheSportsDB free public test key'
      };
    });
  }

  // ---------------- public fetch ----------------
  function fetchLiveData(options) {
    var opts = options || {};

    // Manual-only refresh: re-apply saved manual forms to cached/app fallback data
    // without spending API calls or waiting on external services.
    if (opts.manualOnly) {
      var base = getCachedData();
      var manualMatches = base && Array.isArray(base.matches) && base.matches.length
        ? base.matches.map(function (m) { return Object.assign({}, m); })
        : [];
      if (opts.fallbackMatches && opts.fallbackMatches.length) {
        manualMatches = opts.fallbackMatches.map(function (m) {
          return {
            id: m.id,
            homeName: m.home && m.home.name,
            awayName: m.away && m.away.name,
            homeScore: null,
            awayScore: null,
            status: m.status || 'UPCOMING',
            minute: null,
            leagueName: m.league || '',
            leagueId: m.leagueId || '',
            sport: m.sport || '',
            country: '',
            homeForm: [],
            awayForm: [],
            injuries: [],
            lineups: null,
            source: 'MANUAL'
          };
        });
      }
      attachManualForms(manualMatches);
      return Promise.resolve({
        source: manualMatches.length ? SOURCES.MANUAL : SOURCES.NONE,
        lastUpdated: new Date().toISOString(),
        matches: manualMatches,
        usage: getApiUsage(),
        note: 'Manual form data applied'
      });
    }

    return fetchApiFootball(opts).then(function (data) {
      saveCachedData(data);
      return data;
    }).catch(function (apiErr) {
      return fetchTheSportsDb(opts).then(function (data) {
        saveCachedData(data);
        return data;
      }).catch(function (dbErr) {
        var cached = getCachedData();
        if (cached && cached.matches && cached.matches.length) {
          var out = Object.assign({}, cached, {
            source: SOURCES.CACHE,
            lastUpdated: cached.lastUpdated || cached.cachedAt,
            usage: getApiUsage(),
            offline: true,
            note: 'Offline fallback to last good cache'
          });
          attachManualForms(out.matches || []);
          return out;
        }
        // Final fallback: manual-only dataset from existing app matches if provided.
        if (opts.fallbackMatches && opts.fallbackMatches.length) {
          var manualMatches = opts.fallbackMatches.map(function (m) {
            return {
              id: m.id,
              homeName: m.home && m.home.name,
              awayName: m.away && m.away.name,
              homeScore: null,
              awayScore: null,
              status: m.status || 'UPCOMING',
              minute: null,
              leagueName: m.league || '',
              leagueId: m.leagueId || '',
              sport: m.sport || '',
              country: '',
              homeForm: [],
              awayForm: [],
              injuries: [],
              lineups: null,
              source: 'MANUAL'
            };
          });
          attachManualForms(manualMatches);
          return {
            source: SOURCES.MANUAL,
            lastUpdated: new Date().toISOString(),
            matches: manualMatches,
            usage: getApiUsage(),
            note: 'Manual data only'
          };
        }
        return {
          source: SOURCES.NONE,
          lastUpdated: null,
          matches: [],
          usage: getApiUsage(),
          note: 'No live, cached or manual data available'
        };
      });
    });
  }

  global.ValueEdgeLiveData = {
    API_KEY_DEFAULT: API_KEY_DEFAULT,
    SOURCES: SOURCES,
    fetchLiveData: fetchLiveData,
    getCachedData: getCachedData,
    saveCachedData: saveCachedData,
    clearCache: clearCache,
    getLastUpdated: getLastUpdated,
    getApiKey: getApiKey,
    setApiKey: setApiKey,
    getAutoRefresh: getAutoRefresh,
    setAutoRefresh: setAutoRefresh,
    getRefreshInterval: getRefreshInterval,
    setRefreshInterval: setRefreshInterval,
    ensureSmartPickRefreshDefaults: ensureSmartPickRefreshDefaults,
    getApiUsage: getApiUsage,
    saveManualForm: saveManualForm,
    getManualForms: getManualForms,
    normalizeTeam: normalizeTeam,
    formSummary: formSummary
  };

  // Manual forms can be queried directly by the model when no live form exists.
  global.ValueEdgeLiveData.getManualFormForTeam = getManualFormForTeam;
})(typeof window !== 'undefined' ? window : globalThis);
