/*
 * ValueEdge team logo map.
 *
 * Soccer logos use API-Sports' public football team image CDN. Rugby/cricket
 * fallbacks use Wikipedia's stable Special:FilePath image redirects; live API
 * badge URLs from API-Football or TheSportsDB take precedence in index.html.
 * Image URLs are stable (no cache-busting query strings), so normal browser
 * HTTP caching prevents repeat downloads between refreshes.
 */
(function (global) {
  'use strict';

  var apiFootball = 'https://media.api-sports.io/football/teams/';
  var wikipediaFile = 'https://en.wikipedia.org/wiki/Special:FilePath/';
  var mapping = Object.create(null);
  var aliases = Object.create(null);

  function normalize(value) {
    return String(value || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
  }

  function add(names, url) {
    var list = Array.isArray(names) ? names : [names];
    var canonical = normalize(list[0]);
    if (!canonical || !url) return;
    mapping[canonical] = url;
    list.forEach(function (name) { aliases[normalize(name)] = canonical; });
  }

  function addFootball(id, names) {
    add(names, apiFootball + id + '.png');
  }

  function addWiki(file, names) {
    add(names, wikipediaFile + encodeURIComponent(file).replace(/%2F/gi, '/'));
  }

  // Premier League and other major football clubs (API-Football team IDs).
  addFootball(42, ['Arsenal', 'ARS']);
  addFootball(50, ['Manchester City', 'Man City', 'MCI']);
  addFootball(40, ['Liverpool', 'LIV']);
  addFootball(49, ['Chelsea', 'CHE']);
  addFootball(33, ['Manchester United', 'Man Utd', 'Man United', 'Man U', 'MUN']);
  addFootball(47, ['Tottenham Hotspur', 'Tottenham', 'Spurs', 'TOT']);
  addFootball(34, ['Newcastle United', 'Newcastle', 'NEW']);
  addFootball(66, ['Aston Villa', 'AVL']);
  addFootball(48, ['West Ham United', 'West Ham', 'WHU']);
  addFootball(51, ['Brighton and Hove Albion', 'Brighton', 'BHA']);
  addFootball(45, ['Everton', 'EVE']);
  addFootball(46, ['Leicester City', 'Leicester', 'LEI']);
  addFootball(52, ['Crystal Palace', 'Palace', 'CRY']);
  addFootball(39, ['Wolverhampton Wanderers', 'Wolves', 'WOL']);
  addFootball(55, ['Brentford', 'BRE']);
  addFootball(36, ['Fulham', 'FUL']);
  addFootball(41, ['Southampton', 'SOU']);
  addFootball(44, ['Burnley', 'BUR']);
  addFootball(1359, ['Nottingham Forest', 'Nottm Forest', 'NFO']);

  addFootball(541, ['Real Madrid', 'RMA']);
  addFootball(529, ['Barcelona', 'FC Barcelona', 'Barca', 'BAR']);
  addFootball(530, ['Atletico Madrid', 'Atletico', 'ATM']);
  addFootball(536, ['Sevilla', 'Sevilla FC', 'SEV']);
  addFootball(532, ['Valencia', 'Valencia CF', 'VAL']);
  addFootball(157, ['Bayern Munich', 'Bayern Munchen', 'Bayern', 'BAY']);
  addFootball(165, ['Borussia Dortmund', 'Dortmund', 'BVB']);
  addFootball(168, ['Bayer Leverkusen', 'Leverkusen', 'B04']);
  addFootball(85, ['Paris Saint-Germain', 'Paris SG', 'PSG']);
  addFootball(81, ['Olympique Marseille', 'Marseille', 'OM']);
  addFootball(496, ['Juventus', 'Juve', 'JUV']);
  addFootball(505, ['Inter Milan', 'Internazionale', 'Inter', 'INT']);
  addFootball(489, ['AC Milan', 'Milan', 'ACM']);
  addFootball(492, ['Napoli', 'SSC Napoli']);
  addFootball(497, ['AS Roma', 'Roma']);
  addFootball(194, ['Ajax', 'AFC Ajax']);
  addFootball(197, ['PSV Eindhoven', 'PSV']);
  addFootball(211, ['Benfica', 'SL Benfica']);
  addFootball(212, ['Porto', 'FC Porto']);
  addFootball(247, ['Celtic', 'Celtic FC']);
  addFootball(257, ['Rangers', 'Rangers FC']);
  addFootball(1616, ['Los Angeles FC', 'LAFC']);
  addFootball(2397, ['Inter Miami', 'Inter Miami CF']);
  addFootball(551, ['Al Ahly', 'Al Ahly SC']);

  // South African PSL. Direct team artwork paths are used where available.
  addWiki('Kaizer_Chiefs_logo.svg', ['Kaizer Chiefs', 'Kaizer Chiefs FC', 'Chiefs', 'Kaiser Chiefs', 'CHI']);
  addWiki('Orlando_Pirates_FC_logo.svg', ['Orlando Pirates', 'Orlando Pirates FC', 'Pirates', 'PIR']);
  addFootball(2699, ['Mamelodi Sundowns', 'Sundowns', 'Mamelodi Sundowns FC', 'MSU']);
  addWiki('Stellenbosch_FC_logo.png', ['Stellenbosch', 'Stellenbosch FC']);
  addWiki('SuperSport_United_FC_logo.svg', ['SuperSport United', 'SuperSport']);
  addWiki('Cape_Town_City_FC_logo.svg', ['Cape Town City', 'Cape Town City FC']);
  addWiki('Sekhukhune_United_FC_logo.svg', ['Sekhukhune United']);
  addWiki('AmaZulu_FC_logo.svg', ['AmaZulu', 'AmaZulu FC']);

  // United Rugby Championship / rugby sides. Use API logos when supplied by feed.
  addWiki('Stormers_logo.svg', ['Stormers', 'DHL Stormers']);
  addWiki('Munster_Rugby_logo.svg', ['Munster', 'Munster Rugby']);
  add('Leinster Rugby', 'https://cdn.leinsterrugby.ie/sites/default/files/favicons/favicon.svg');
  aliases[normalize('Leinster')] = normalize('Leinster Rugby');
  addWiki('Ulster_Rugby_logo.svg', ['Ulster', 'Ulster Rugby']);
  addWiki('Connacht_Rugby_logo.svg', ['Connacht', 'Connacht Rugby']);
  addWiki('Glasgow_Warriors_logo.svg', ['Glasgow Warriors', 'Glasgow']);
  addWiki('Edinburgh_Rugby_logo.svg', ['Edinburgh Rugby', 'Edinburgh']);
  addWiki('Scarlets_logo.svg', ['Scarlets']);
  addWiki('Ospreys_logo.svg', ['Ospreys']);
  addWiki('Cardiff_Rugby_logo.svg', ['Cardiff Rugby', 'Cardiff']);
  addWiki('Dragons_RFC_logo.svg', ['Dragons RFC', 'Dragons']);
  addWiki('Benetton_Rugby_logo.svg', ['Benetton Rugby', 'Benetton']);
  add(['Bulls', 'Vodacom Bulls', 'Blue Bulls'], 'https://bullsrugby.co.za/wp-content/uploads/2025/02/Vodacom-Bulls-Logo-for-WPMU.png');
  add(['Sharks', 'Hollywoodbets Sharks', 'The Sharks'], 'https://sharksrugby.co.za/cdn/shop/files/logo-shark-badge.svg');
  addWiki('Lions_Rugby_logo.svg', ['Lions', 'Emirates Lions', 'Golden Lions']);
  addWiki('Saracens_logo.svg', ['Saracens']);
  addWiki('Harlequins_Rugby_Club_logo.svg', ['Harlequins', 'Quins']);
  addWiki('France_national_rugby_union_team_logo.svg', ['France Rugby', 'France national rugby union team']);
  addWiki('Ireland_rugby_union_team_logo.svg', ['Ireland Rugby', 'Ireland national rugby union team']);

  // IPL and other cricket teams. Stable Wikipedia file paths; feed-provided
  // strTeamBadge URLs override these where available.
  addWiki('Mumbai_Indians_Logo.svg', ['Mumbai Indians', 'MI']);
  addWiki('Chennai_Super_Kings_Logo.svg', ['Chennai Super Kings', 'CSK']);
  addWiki('Royal_Challengers_Bengaluru_Logo.svg', ['Royal Challengers Bengaluru', 'Royal Challengers Bangalore', 'RCB']);
  addWiki('Sunrisers_Hyderabad_Logo.svg', ['Sunrisers Hyderabad', 'SRH']);
  addWiki('Kolkata_Knight_Riders_Logo.svg', ['Kolkata Knight Riders', 'KKR']);
  addWiki('Rajasthan_Royals_Logo.svg', ['Rajasthan Royals', 'RR']);
  addWiki('Punjab_Kings_Logo.svg', ['Punjab Kings', 'Kings XI Punjab', 'PBKS', 'KXIP']);
  addWiki('Gujarat_Titans_Logo.svg', ['Gujarat Titans', 'GT']);
  addWiki('Lucknow_Super_Giants_Logo.svg', ['Lucknow Super Giants', 'LSG']);
  addWiki('Delhi_Capitals_Logo.svg', ['Delhi Capitals', 'Delhi Daredevils', 'DC']);
  addWiki('Sunrisers_Eastern_Cape_Logo.svg', ['Sunrisers Eastern Cape', 'SEC']);
  addWiki('Pretoria_Capitals_Logo.svg', ['Pretoria Capitals']);
  addWiki('Joburg_Super_Kings_Logo.svg', ['Joburg Super Kings', 'JSK']);
  addWiki('Durban_Super_Giants_Logo.svg', ['Durban Super Giants', 'DSG']);
  addWiki('Sydney_Sixers_Logo.svg', ['Sydney Sixers', 'Sixers']);
  addWiki('Perth_Scorchers_Logo.svg', ['Perth Scorchers', 'Scorchers']);
  addWiki('India_national_cricket_team_logo.svg', ['India Cricket', 'India national cricket team']);
  addWiki('Pakistan_national_cricket_team_logo.svg', ['Pakistan Cricket', 'Pakistan national cricket team']);

  var fallbackColors = {
    sydneysixers: '#d81b60',
    perthscorchers: '#ef7622',
    sunriserscape: '#ed6a1c',
    sunriserseasterncape: '#ed6a1c',
    pretoriacapitals: '#1976d2',
    mumbaiindians: '#1261a0',
    chennaisuperkings: '#d8a900'
  };
  var fallbackTextColors = { chennaisuperkings: '#19212b' };
  var cricketTeams = Object.create(null);
  ['sydneysixers', 'perthscorchers', 'sunriserseasterncape', 'pretoriacapitals', 'mumbaiindians', 'chennaisuperkings', 'royalchallengersbengaluru', 'sunrisershyderabad', 'kolkataknightriders', 'rajasthanroyals', 'punjabkings', 'gujarattitans', 'lucknowsupergiants', 'delhicapitals', 'india', 'pakistan'].forEach(function (name) { cricketTeams[name] = true; });
  var rugbyTeams = Object.create(null);
  ['stormers', 'munster', 'leinster', 'ulster', 'connacht', 'glasgowwarriors', 'edinburghrugby', 'scarlets', 'ospreys', 'cardiffrugby', 'dragonsrfc', 'benettonrugby', 'bulls', 'sharks', 'lions', 'saracens', 'harlequins', 'francerugby', 'irelandrugby'].forEach(function (name) { rugbyTeams[name] = true; });

  function getLogoUrl(teamName) {
    var key = normalize(teamName);
    var canonical = aliases[key] || key;
    return mapping[canonical] || '';
  }

  function initialsFor(teamName, shortName) {
    var short = String(shortName || '').trim();
    if (short) return short.slice(0, 3).toUpperCase();
    var words = String(teamName || '').replace(/&/g, ' and ').match(/[A-Za-z0-9]+/g) || [];
    words = words.filter(function (word) { return !/^(fc|afc|cf|sc|club|the)$/i.test(word); });
    if (!words.length) return 'TM';
    if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
    return words.slice(0, 3).map(function (word) { return word.charAt(0); }).join('').toUpperCase();
  }

  function getFallbackBadge(teamName, shortName) {
    var rawKey = normalize(teamName);
    var shortKey = normalize(shortName);
    var key = aliases[rawKey] || aliases[shortKey] || rawKey || shortKey;
    var hash = 2166136261;
    for (var i = 0; i < key.length; i++) {
      hash ^= key.charCodeAt(i);
      hash = Math.imul(hash, 16777619) >>> 0;
    }
    var hue = hash % 360;
    var color = fallbackColors[key] || ('hsl(' + hue + ', 66%, 38%)');
    var emoji = cricketTeams[key] ? '🏏' : (rugbyTeams[key] ? '🏉' : '⚽');
    return {
      initials: initialsFor(teamName, shortName),
      color: color,
      textColor: fallbackTextColors[key] || '#ffffff',
      emoji: emoji
    };
  }

  global.ValueEdgeLogos = {
    mapping: mapping,
    aliases: aliases,
    getLogoUrl: getLogoUrl,
    getFallbackBadge: getFallbackBadge,
    normalize: normalize
  };
})(typeof window !== 'undefined' ? window : globalThis);
