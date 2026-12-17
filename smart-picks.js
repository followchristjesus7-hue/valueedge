function calcSmartValue(bet) {
  const odds = Number(bet?.odds);
  const probability = Number(bet?.prob);
  if (!Number.isFinite(odds) || odds <= 1 || !Number.isFinite(probability) || probability < 0 || probability > 1) {
    return { edge: 0, value: Number.NEGATIVE_INFINITY };
  }
  const bookieProb = 1 / odds;
  const edge = probability - bookieProb;
  const value = (probability * odds - 1) * 100;
  return { edge, value };
}

function getSmartTeam(name) {
  if (typeof getTeam === 'function') return getTeam(name);
  return { form: [], goalsFor: '—', goalsAgainst: '—', homeBoost: 0, style: 'Recent form unavailable' };
}

function getSmartFormString(match, side) {
  const teamName = match?.[side]?.name || '';
  if (typeof formString === 'function') return formString(teamName);
  const form = match?.liveData?.[side + 'Form'];
  if (!Array.isArray(form) || !form.length) return '— — — — —';
  const results = form.slice(-5).map(item => item.result || (Number(item.gf) > Number(item.ga) ? 'W' : (Number(item.gf) < Number(item.ga) ? 'L' : 'D')));
  return results.join(' ');
}

function getReason(match, bet) {
  const home = getSmartTeam(match.home.name);
  const away = getSmartTeam(match.away.name);
  const homeForm = getSmartFormString(match, 'home');
  const awayForm = getSmartFormString(match, 'away');
  const market = String(bet.market || '').toLowerCase();
  const pick = String(bet.pick || '');
  if (market.includes('1x2') && pick.includes(match.home.name)) {
    return `${match.home.name} form ${homeForm} • ${home.style} • Home boost +${Math.round(home.homeBoost * 100)}%`;
  }
  if (market.includes('1x2') && pick.includes(match.away.name)) {
    return `${match.away.name} form ${awayForm} • ${away.style}`;
  }
  if (market.includes('over')) {
    return `League baseline • ${match.home.name} scores ${home.goalsFor}/game, ${match.away.name} ${away.goalsFor}/game`;
  }
  if (market.includes('btts') || market.includes('both teams')) {
    return `${match.home.name} scores ${home.goalsFor}/game, concedes ${home.goalsAgainst} • ${match.away.name} scores ${away.goalsFor}/game`;
  }
  if (market.includes('double')) {
    return `Safer pick covers two outcomes • ${match.home.name} form ${homeForm}`;
  }
  if (market.includes('handicap')) {
    return `${match.home.name} average margin and team style support this line • ${home.style}`;
  }
  return `${match.home.name} ${homeForm} vs ${match.away.name} ${awayForm}`;
}

function escapeSmartPickText(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function buildSmartPicks(options = {}) {
  options = options || {};
  try {
    const all = getAllMatches();
    const picks = [];
    all.forEach(match => {
      (match.bets || []).forEach(bet => {
        const value = calcSmartValue(bet);
        if (value.value > 0) picks.push({ match, bet, ...value, reason: getReason(match, bet) });
      });
    });

    picks.sort((a, b) => b.value - a.value);
    const topPicks = picks.slice(0, 10);
    const section = document.getElementById('smart-picks-section');
    const box = document.getElementById('smart-picks-list');
    const count = document.getElementById('smartPicksCount');
    if (count) count.textContent = `(${topPicks.length})`;
    window.smartPicksResults = topPicks;
    if (!options.skipBannerUpdate) window.updateBanner?.(topPicks);
    if (!section || !box) return topPicks;

    if (!topPicks.length) {
      box.innerHTML = '<div class="smart-pick-empty">No positive-value picks are available right now. Check back after match data updates.</div>';
      return topPicks;
    }

    box.innerHTML = topPicks.map((entry, index) => {
      const { match, bet } = entry;
      const value = entry.value;
      const badge = value > 12 ? { label: 'STRONG', cls: 'strong' } : value > 6 ? { label: 'GOOD', cls: 'good' } : { label: 'LEAN', cls: 'lean' };
      const homeForm = getSmartFormString(match, 'home');
      const awayForm = getSmartFormString(match, 'away');
      const odds = Number(bet.odds);
      const probability = Number(bet.prob);
      const league = typeof getLeague === 'function' ? getLeague(match.leagueId) : null;
      const leagueName = league?.league_name || '';
      const time = match.time || match.liveData?.kickoff || 'TBD';
      const venue = match.venue || 'TBD';

      return `<article class="smart-pick-card" data-smart-pick="${index + 1}">
        <div class="smart-pick-top">
          <div>
            <div class="smart-pick-match">${escapeSmartPickText(match.home.name)} vs ${escapeSmartPickText(match.away.name)}</div>
            <div class="smart-pick-meta">Time: ${escapeSmartPickText(time)} · Venue: ${escapeSmartPickText(venue)}${leagueName ? ` · ${escapeSmartPickText(leagueName)}` : ''}</div>
          </div>
          <span class="smart-pick-badge ${badge.cls}">${badge.label}</span>
        </div>
        <div class="smart-pick-selection"><span>${escapeSmartPickText(bet.market || 'Market')}</span> · ${escapeSmartPickText(bet.pick || '')}</div>
        <div class="smart-pick-stats">
          <div class="smart-pick-stat"><span class="smart-pick-stat-label">Odds</span><span class="smart-pick-stat-value">${odds.toFixed(2)}</span></div>
          <div class="smart-pick-stat"><span class="smart-pick-stat-label">True probability</span><span class="smart-pick-stat-value">${Math.round(probability * 100)}%</span></div>
          <div class="smart-pick-stat"><span class="smart-pick-stat-label">Value</span><span class="smart-pick-stat-value positive">+${value.toFixed(1)}%</span></div>
        </div>
        <div class="smart-pick-reason"><strong>Reason:</strong> ${escapeSmartPickText(entry.reason)}</div>
        <div class="smart-pick-form">
          <span><strong>${escapeSmartPickText(match.home.name)}</strong> form: [${escapeSmartPickText(homeForm)}]</span>
          <span><strong>${escapeSmartPickText(match.away.name)}</strong> form: [${escapeSmartPickText(awayForm)}]</span>
        </div>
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
