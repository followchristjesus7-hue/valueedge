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

function buildSmartPicks(options = {}) {
  options = options || {};
  try {
    const apiStatus = window.ValueEdgeLiveData?.getApiStatus?.() || 'OFFLINE';
    const all = apiStatus === 'LIVE' ? getAllMatches() : [];
    const picks = [];
    all.forEach(match => {
      (match.bets || []).forEach(bet => {
        if (bet.source !== 'ODDS_API' || !Number.isFinite(Number(bet.prob))) return;
        const value = calcSmartValue(bet);
        if (value.value > 0) picks.push({ match, bet, ...value, reason: getReason(match) });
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
      box.innerHTML = apiStatus === 'LIVE'
        ? '<div class="smart-pick-empty">No live odds and verified team form are currently available for a value pick.</div>'
        : '<div class="smart-pick-empty offline-empty">OFFLINE - Connect API key to see live picks.</div>';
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
      const time = match.time || match.liveData?.kickoff || '';
      const venue = match.venue || '';
      const meta = [time, venue, leagueName].filter(Boolean).map(escapeSmartPickText).join(' · ');

      return `<article class="smart-pick-card" data-smart-pick="${index + 1}">
        <div class="smart-pick-top">
          <div>
            <div class="smart-pick-match">${escapeSmartPickText(match.home.name)} vs ${escapeSmartPickText(match.away.name)}</div>
            <div class="smart-pick-meta">${meta}</div>
          </div>
          <span class="smart-pick-badge ${badge.cls}">${badge.label}</span>
        </div>
        <div class="smart-pick-selection"><span>${escapeSmartPickText(bet.market || '')}</span> · ${escapeSmartPickText(bet.pick || '')}</div>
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
