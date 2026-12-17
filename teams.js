const TEAM_STATS = {
  "Kaizer Chiefs": { form: ["W","D","W","L","W"], goalsFor: 1.6, goalsAgainst: 1.1, homeBoost: 0.12, style: "Strong at FNB, scores early" },
  "Orlando Pirates": { form: ["W","W","D","W","L"], goalsFor: 1.7, goalsAgainst: 1.0, homeBoost: 0.10, style: "Fast counter, good away" },
  "Mamelodi Sundowns": { form: ["W","W","W","D","W"], goalsFor: 2.1, goalsAgainst: 0.7, homeBoost: 0.15, style: "Dominates possession, best defence in PSL" },
  "Stellenbosch FC": { form: ["L","D","W","L","D"], goalsFor: 1.1, goalsAgainst: 1.4, homeBoost: 0.05, style: "Struggles vs top 3" },
  "Arsenal": { form: ["W","W","D","W","W"], goalsFor: 2.2, goalsAgainst: 0.9, homeBoost: 0.14, style: "High press, strong at Emirates" },
  "Liverpool": { form: ["W","D","W","W","L"], goalsFor: 2.0, goalsAgainst: 1.2, homeBoost: 0.10, style: "High scoring, leaks on counter" },
  "Man City": { form: ["W","W","W","D","W"], goalsFor: 2.4, goalsAgainst: 0.9, homeBoost: 0.13, style: "Controls game, lots of shots" },
  "Stormers": { form: ["W","W","L","W","W"], goalsFor: 28, goalsAgainst: 19, homeBoost: 0.12, style: "Strong at home in Cape Town" },
  "Bulls": { form: ["W","L","W","W","D"], goalsFor: 30, goalsAgainst: 22, homeBoost: 0.11, style: "Physical pack, high points" },
  "Sharks": { form: ["L","W","W","L","W"], goalsFor: 24, goalsAgainst: 23, homeBoost: 0.08, style: "Inconsistent away" },
  "Lions": { form: ["W","L","L","W","L"], goalsFor: 22, goalsAgainst: 25, homeBoost: 0.06, style: "Young squad, leaky defence" }
};
function getTeam(name){ return TEAM_STATS[name] || { form: ["?","?","?","?","?"], goalsFor: 1.4, goalsAgainst: 1.4, homeBoost: 0.08, style: "No recent form data" }; }
function formString(name){ return getTeam(name).form.join(' '); }
