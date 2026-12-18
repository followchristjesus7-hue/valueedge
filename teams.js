// Last-five team results used only to calculate probabilities for live API odds.
const TEAM_STATS = {
  "Kaizer Chiefs": { form: ["W", "D", "W", "L", "W"] },
  "Orlando Pirates": { form: ["W", "W", "D", "W", "L"] },
  "Mamelodi Sundowns": { form: ["W", "W", "W", "D", "W"] },
  "Stellenbosch FC": { form: ["L", "D", "W", "L", "D"] },
  "Arsenal": { form: ["W", "W", "D", "W", "W"] },
  "Liverpool": { form: ["W", "D", "W", "W", "L"] },
  "Man City": { form: ["W", "W", "W", "D", "W"] },
  "Stormers": { form: ["W", "W", "L", "W", "W"] },
  "Bulls": { form: ["W", "L", "W", "W", "D"] },
  "Sharks": { form: ["L", "W", "W", "L", "W"] },
  "Lions": { form: ["W", "L", "L", "W", "L"] },
  "Mumbai Indians": { form: ["W", "W", "L", "W", "W"] },
  "Chennai Super Kings": { form: ["W", "L", "W", "W", "L"] },
  "Chelsea": { form: ["D", "W", "L", "W", "D"] },
  "Man United": { form: ["L", "W", "D", "L", "W"] },
  "Real Madrid": { form: ["W", "W", "W", "D", "W"] },
  "Barcelona": { form: ["W", "D", "W", "W", "W"] }
};

function normalizeTeamFormName(name) {
  return String(name || '').toLowerCase().replace(/\b(fc|afc|cf|sc|club|the)\b/g, '').replace(/[^a-z0-9]/g, '');
}

function getTeam(name) {
  const key = normalizeTeamFormName(name);
  const canonical = Object.keys(TEAM_STATS).find(team => normalizeTeamFormName(team) === key);
  return canonical ? TEAM_STATS[canonical] : null;
}

function formString(name) {
  const team = getTeam(name);
  return team ? team.form.join(' ') : '';
}
