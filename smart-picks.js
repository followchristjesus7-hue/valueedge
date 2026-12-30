function calcSmartValue(bet) {
  const odds = Number(bet?.odds);
  const probability = Number(bet?.prob);
  if (!Number.isFinite(odds) || odds <= 1 || !Number.isFinite(probability) || probability < 0 || probability > 1) {
    return { edge: 0, value: Number.NEGATIVE_INFINITY };
  }
  const edge = probability - (1 / odds);
  return { edge, value: (probability * odds - 1) * 100 };
}

function getSmartFormString(match, side) {
  const name = match?.[side]?.name || '';
  const team = typeof getTeam === 'function' ? getTeam(name) : null;
  if (team?.form?.length) return team.form.slice(-5).join(' ');
  const liveForm = match?.liveData?.[side + 'Form'];
  if (Array.isArray(liveForm) && liveForm.length) {
    return liveForm.slice(-5).map(item => item.result || '').filter(Boolean).join(' ');
  }
  return '';
}

function getReason(match) {
  const homeForm = getSmartFormString(match, 'home');
  const awayForm = getSmartFormString(match, 'away');
  return `Live odds compared with recent form: ${homeForm} vs ${awayForm}`;
}

function escapeSmartPickText(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// ---------------- v3020: odds-ranked, no form model ----------------
function smartFixtureId(match) {
  const s = String(match?.id || '').trim();
  const hit = s.match(/(\d+)/);
  return hit ? hit[1] : s;
}

function smartStatusShort(match) {
  return String(match?.statusShort || match?.liveData?.statusShort || match?.liveData?.status || match?.status || 'NS').trim().toUpperCase();
}

function isUpcomingNotStartedSmartMatch(match) {
  if (!match) return false;
  const short = smartStatusShort(match);
  const liveCodes = ['LIVE', '1H', '2H', 'HT', 'ET', 'P', 'BT', 'SUSPENDED', 'IN_PLAY', 'PAUSED'];
  const finishedCodes = ['FT', 'AET', 'PEN', 'FT_PEN', 'FINISHED', 'ENDED', 'POSTPONED', 'CANCELLED'];
  const upcomingCodes = ['NS', 'TBD', 'SCHEDULED', 'TIMED', 'UPCOMING'];
  if (liveCodes.includes(short) || short.includes('LIVE')) return false;
  if (finishedCodes.includes(short)) return false;
  const st = String(match.status || match.liveData?.status || '').toLowerCase();
  if (st === 'live' || st === 'finished' || st === 'ft' || st === 'started') return false;
  if (short && !upcomingCodes.includes(short)) return false;
  const rawKickoff = match.kickoff || match.liveData?.kickoff || '';
  const ts = Date.parse(rawKickoff);
  return !Number.isFinite(ts) || ts > Date.now();
}

// v3021: Slip Builder caches per-match odds by fixture.id. Smart Picks reads that
// cache directly (no form data required) so any Slip Builder odds fetch can re-run picks.
function getSlipCachedOddsForSmartMatch(match) {
  try {
    if (typeof localStorage === 'undefined' || !localStorage) return null;
    const fid = smartFixtureId(match);
    const raw = localStorage.getItem('valueedge_odds_cache_' + fid);
    if (!raw) return null;
    const cached = JSON.parse(raw);
    if (!cached || !Array.isArray(cached.markets)) return null;
    const mw = cached.markets.find(m =>
      String(m?.key || '').toLowerCase() === '1x2' || /match winner|1x2/i.test(String(m?.label || ''))
    );
    const outcomes = Array.isArray(mw?.outcomes) ? mw.outcomes : [];
    const findOdd = re => {
      const hit = outcomes.find(o => re.test(String(o?.label || '').trim()));
      const odd = Number(hit?.odds);
      return Number.isFinite(odd) && odd > 1 ? odd : null;
    };
    const homeOdd = findOdd(/^(home|1|h)$/i);
    const drawOdd = findOdd(/^(draw|x|d)$/i);
    const awayOdd = findOdd(/^(away|2|a)$/i);
    if (homeOdd == null || drawOdd == null || awayOdd == null) return null;
    const margin = Math.max(0, (1 / homeOdd) + (1 / drawOdd) + (1 / awayOdd) - 1);
    const favIsHome = homeOdd <= awayOdd;
    return {
      homeOdd,
      drawOdd,
      awayOdd,
      margin,
      favouriteOdd: favIsHome ? homeOdd : awayOdd,
      favouriteSide: favIsHome ? 'home' : 'away',
      bookmakerId: cached.bookmakerId || null,
      bookmakerName: cached.bookmaker || '',
      source: 'SLIP_ODDS_CACHE'
    };
  } catch (_) {
    return null;
  }
}

function getBulkOddsForSmartMatch(match) {
  const slipOdds = getSlipCachedOddsForSmartMatch(match);
  if (slipOdds) return slipOdds;
  const direct = match?.bulkOdds;
  if (direct && Number(direct.homeOdd) > 1 && Number(direct.drawOdd) > 1 && Number(direct.awayOdd) > 1) return direct;
  const cache = window.ValueEdgeBulkOdds?.byFixtureId || {};
  const odds = cache[smartFixtureId(match)] || cache[String(match?.id || '')] || null;
  return odds && Number(odds.homeOdd) > 1 && Number(odds.drawOdd) > 1 && Number(odds.awayOdd) > 1 ? odds : null;
}

function buildSmartPicks(options = {}) {
  options = options || {};
  try {
    const apiStatus = window.ValueEdgeLiveData?.getApiStatus?.() || 'OFFLINE';
    const all = apiStatus === 'LIVE' ? getAllMatches() : [];
    const picks = [];
    all.forEach(match => {
      // v3020: never include started/finished matches; no form/prediction calls required.
      if (!isUpcomingNotStartedSmartMatch(match)) return;
      const odds = getBulkOddsForSmartMatch(match);
      if (!odds) return;
      const homeOdd = Number(odds.homeOdd);
      const drawOdd = Number(odds.drawOdd);
      const awayOdd = Number(odds.awayOdd);
      const favouriteOdd = Math.min(homeOdd, awayOdd);
      const favouriteSide = homeOdd <= awayOdd ? 'home' : 'away';
      const margin = Number.isFinite(Number(odds.margin))
        ? Number(odds.margin)
        : Math.max(0, (1 / homeOdd) + (1 / drawOdd) + (1 / awayOdd) - 1);
      const favPick = favouriteSide === 'home'
        ? (match.home?.name + ' (1)')
        : (match.away?.name + ' (2)');
      const hasForm = !!(getSmartFormString(match, 'home') && getSmartFormString(match, 'away'));
      picks.push({
        match,
        bet: { market: '1X2 Match Winner', pick: favPick, odds: favouriteOdd, source: 'BULK_ODDS' },
        oddsRanked: true,
        favouriteOdd,
        favouriteSide,
        margin,
        hasForm,
        bookmakerName: String(odds.bookmakerName || ''),
        value: Number.NEGATIVE_INFINITY,
        reason: (hasForm
          ? 'Odds-ranked with form data available — lowest favourite 1X2 price and tightest market margin among upcoming fixtures (NS/TBD).'
          : 'Odds-ranked, no form model — lowest favourite 1X2 price and tightest market margin among upcoming fixtures (NS/TBD).')
          + (odds.bookmakerName ? ' Bookmaker: ' + odds.bookmakerName + '.' : '')
      });
    });

    // Lowest favourite odds first, then tightest 1X2 market margin, then soonest kickoff.
    const kickoffOf = m => {
      const ts = Date.parse(m?.kickoff || m?.liveData?.kickoff || '');
      return Number.isFinite(ts) ? ts : Number.POSITIVE_INFINITY;
    };
    picks.sort((a, b) =>
      a.favouriteOdd - b.favouriteOdd ||
      a.margin - b.margin ||
      kickoffOf(a.match) - kickoffOf(b.match)
    );
    const topPicks = picks.slice(0, 10);
    const section = document.getElementById('smart-picks-section');
    const box = document.getElementById('smart-picks-list');
    const count = document.getElementById('smartPicksCount');
    if (count) count.textContent = `(${topPicks.length})`;
    const modeLabel = document.getElementById('smartPicksModeLabel');
    const anyNoForm = topPicks.some(entry => !entry.hasForm);
    if (modeLabel) {
      modeLabel.hidden = !topPicks.length || !anyNoForm;
      modeLabel.textContent = 'Odds-ranked, no form model';
    }
    window.smartPicksResults = topPicks;
    if (!options.skipBannerUpdate) window.updateBanner?.(topPicks);
    if (!section || !box) return topPicks;

    if (!topPicks.length) {
      box.innerHTML = apiStatus === 'LIVE'
        ? '<div class="smart-pick-empty">No cached 1X2 odds for upcoming matches yet. Tap “Fetch Today\'s Odds (1 request)” or fetch odds in Slip Builder to load 1X2 odds into Smart Picks.</div>'
        : '<div class="smart-pick-empty offline-empty">OFFLINE - Connect API key to see live picks.</div>';
      return topPicks;
    }

    box.innerHTML = topPicks.map((entry, index) => {
      const { match, bet } = entry;
      const favouriteOdd = entry.favouriteOdd;
      const badge = favouriteOdd <= 1.6 ? { label: 'STRONG', cls: 'strong' } : favouriteOdd <= 2.2 ? { label: 'GOOD', cls: 'good' } : { label: 'LEAN', cls: 'lean' };
      const homeForm = getSmartFormString(match, 'home');
      const awayForm = getSmartFormString(match, 'away');
      const league = typeof getLeague === 'function' ? getLeague(match.leagueId) : null;
      const leagueName = league?.league_name || '';
      const time = match.time || match.liveData?.kickoff || '';
      const venue = match.venue || '';
      const meta = [time, venue, leagueName].filter(Boolean).map(escapeSmartPickText).join(' · ');
      const modelLabel = entry.hasForm ? 'Odds-ranked · form available' : 'Odds-ranked, no form model';

      return `<article class="smart-pick-card" data-smart-pick="${index + 1}">
        <div class="smart-pick-top">
          <div>
            <div class="smart-pick-match">${escapeSmartPickText(match.home.name)} vs ${escapeSmartPickText(match.away.name)}</div>
            <div class="smart-pick-meta">${meta}</div>
          </div>
          <span class="smart-pick-badge ${badge.cls}">${badge.label}</span>
        </div>
        <div class="smart-pick-selection"><span>${escapeSmartPickText(bet.market)}</span> · ${escapeSmartPickText(bet.pick)} <span class="smart-pick-model-note">${escapeSmartPickText(modelLabel)}</span></div>
        <div class="smart-pick-stats">
          <div class="smart-pick-stat"><span class="smart-pick-stat-label">Favourite odds</span><span class="smart-pick-stat-value">${favouriteOdd.toFixed(2)}</span></div>
          <div class="smart-pick-stat"><span class="smart-pick-stat-label">Market margin</span><span class="smart-pick-stat-value muted">${(entry.margin * 100).toFixed(1)}%</span></div>
          <div class="smart-pick-stat"><span class="smart-pick-stat-label">Implied chance</span><span class="smart-pick-stat-value">${Math.round((1 / favouriteOdd) * 100)}%</span></div>
        </div>
        <div class="smart-pick-reason"><strong>Reason:</strong> ${escapeSmartPickText(entry.reason)}</div>
        ${(homeForm && awayForm) ? `<div class="smart-pick-form">
          <span><strong>${escapeSmartPickText(match.home.name)}</strong> form: [${escapeSmartPickText(homeForm)}]</span>
          <span><strong>${escapeSmartPickText(match.away.name)}</strong> form: [${escapeSmartPickText(awayForm)}]</span>
        </div>` : ''}
      </article>`;
    }).join('');

    return topPicks;
  } catch (error) {
    console.error('Smart picks error', error);
    window.smartPicksResults = [];
    if (!options.skipBannerUpdate) window.updateBanner?.([]);
    return [];
  }
}

window.buildSmartPicks = buildSmartPicks;
