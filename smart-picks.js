function calcSmartValue(bet){
  const bookieProb = 1 / bet.odds;
  const edge = bet.prob - bookieProb;
  const value = (bet.prob * bet.odds - 1) * 100;
  return { edge, value };
}
function getReason(match, bet){
  const home = getTeam(match.home.name);
  const away = getTeam(match.away.name);
  if(bet.market.includes('1X2') && bet.pick.includes(match.home.name)) return `${match.home.name} form ${formString(match.home.name)} • ${home.style} • Home boost +${Math.round(home.homeBoost*100)}%`;
  if(bet.market.includes('1X2') && bet.pick.includes(match.away.name)) return `${match.away.name} form ${formString(match.away.name)} • ${away.style}`;
  if(bet.market.includes('Over')) return `League avg ${match.leagueId ? '2.1-2.8 goals' : ''} • ${match.home.name} scores ${home.goalsFor}/game, ${match.away.name} ${away.goalsFor}/game`;
  if(bet.market.includes('BTTS')) return `${match.home.name} scores ${home.goalsFor}/game, concedes ${home.goalsAgainst} • ${match.away.name} scores ${away.goalsFor}/game`;
  if(bet.market.includes('Double')) return `Safer pick: covers 2 outcomes • ${match.home.name} form ${formString(match.home.name)}`;
  if(bet.market.includes('Handicap')) return `${match.home.name} avg win margin high • ${home.style}`;
  return `${match.home.name} ${formString(match.home.name)} vs ${match.away.name} ${formString(match.away.name)}`;
}
function buildSmartPicks(){
  try{
    const all = getAllMatches();
    let picks = [];
    all.forEach(m => {
      (m.bets||[]).forEach(b => {
        const s = calcSmartValue(b);
        if(s.value > 3) picks.push({ match: m, bet: b, ...s, reason: getReason(m,b) });
      });
    });
    picks.sort((a,b)=> b.value - a.value);
    picks = picks.slice(0,3);
    const box = document.getElementById('smart-picks-box');
    if(!box || !picks.length) return;
    box.innerHTML = '<div style="background:#0f1a12;border:1px solid #22c55e;border-radius:14px;padding:14px;margin:12px 0"><div style="font-weight:800;font-size:16px;color:#22c55e">🧠 SMART PICKS - Top 3 Value Today</div>' + picks.map((p,i)=>{
      const badge = p.value > 12 ? '🟢 STRONG VALUE' : p.value > 6 ? '🟡 GOOD VALUE' : '⚪ LEAN';
      return `<div style="background:#0a0d10;border-radius:10px;padding:12px;margin-top:10px"><div style="font-size:12px;color:#94a3b8">${p.match.home.name} vs ${p.match.away.name} • ${p.match.time||''}</div><div style="font-weight:700;margin:4px 0">${i+1}. ${p.bet.pick}</div><div style="font-size:13px;color:#cbd5e1">${p.bet.market} • Odds ${p.bet.odds.toFixed(2)} • True Prob ${Math.round(p.bet.prob*100)}% • Value +${p.value.toFixed(1)}%</div><div style="font-size:13px;color:#22c55e;margin-top:6px"><b>${badge}</b> - ${p.reason}</div><div style="font-size:12px;color:#94a3b8;margin-top:4px">Form: ${p.match.home.name} [${formString(p.match.home.name)}] • ${p.match.away.name} [${formString(p.match.away.name)}] • Venue: ${p.match.venue||''}</div></div>`;
    }).join('') + '<div style="font-size:11px;color:#64748b;margin-top:8px">Based on team form + home advantage + head-to-head. Not a guarantee - bet responsibly.</div></div>';
  }catch(e){ console.log('smart picks error', e); }
}
document.addEventListener('DOMContentLoaded', ()=> setTimeout(buildSmartPicks, 800));
// Auto-insert box at top if not in HTML
setTimeout(()=>{
  if(!document.getElementById('smart-picks-box')){
    const d=document.createElement('div');
    d.id='smart-picks-box';
    const main=document.querySelector('main')||document.body;
    main.prepend(d);
    buildSmartPicks();
  }
}, 1000);
