export interface Team {
  id: string;
  originalName: string;
  displayName: string;
  escudo: string;
}

export interface MatchRecord {
  id: string;
  num: number;
  round: number;
  home: string;
  away: string;
  date: string | null;
  time: string | null;
  homeScore: number | null;
  awayScore: number | null;
  homeYellow: number;
  homeRed: number;
  awayYellow: number;
  awayRed: number;
}

export type ScoreEntry = { home: string; away: string };
export type Scores = Record<string, ScoreEntry>; // key = match id

export interface StandingRow {
  teamId: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDifference: number;
  points: number;
  // Real cards from the CBF data only: simulated games add none.
  yellowCards: number;
  redCards: number;
}

export function initialScoresFromMatches(matches: MatchRecord[]): Scores {
  const scores: Scores = {};
  for (const m of matches) {
    scores[m.id] = {
      home: m.homeScore === null ? '' : String(m.homeScore),
      away: m.awayScore === null ? '' : String(m.awayScore),
    };
  }
  return scores;
}

export function computeStandings(
  teams: Record<string, Team>,
  matches: MatchRecord[],
  scores: Scores,
): StandingRow[] {
  const stats: Record<string, StandingRow> = {};
  for (const id of Object.keys(teams)) {
    stats[id] = {
      teamId: id, played: 0, won: 0, drawn: 0, lost: 0,
      goalsFor: 0, goalsAgainst: 0, goalDifference: 0, points: 0,
      yellowCards: 0, redCards: 0,
    };
  }

  // Cards come from the real matches, whatever score the user has typed in.
  for (const m of matches) {
    const home = stats[m.home];
    const away = stats[m.away];
    if (!home || !away) continue;
    home.yellowCards += m.homeYellow;
    home.redCards += m.homeRed;
    away.yellowCards += m.awayYellow;
    away.redCards += m.awayRed;
  }

  for (const m of matches) {
    const score = parsedScore(scores[m.id]);
    if (!score) continue;
    const { h, a } = score;

    const home = stats[m.home];
    const away = stats[m.away];
    if (!home || !away) continue;

    home.played++; away.played++;
    home.goalsFor += h; home.goalsAgainst += a;
    away.goalsFor += a; away.goalsAgainst += h;
    home.goalDifference += h - a;
    away.goalDifference += a - h;

    if (h > a) {
      home.won++; home.points += 3;
      away.lost++;
    } else if (a > h) {
      away.won++; away.points += 3;
      home.lost++;
    } else {
      home.drawn++; home.points++;
      away.drawn++; away.points++;
    }
  }

  return sortStandings(Object.values(stats), teams, matches, scores);
}

function parsedScore(s: ScoreEntry | undefined): { h: number; a: number } | null {
  if (!s || s.home === '' || s.away === '') return null;
  const h = parseInt(s.home, 10);
  const a = parseInt(s.away, 10);
  return isNaN(h) || isNaN(a) ? null : { h, a };
}

// Points team A took from the games against team B (real or simulated), and
// A's goal difference in those games. The mirror is B's.
function headToHead(
  teamA: string,
  teamB: string,
  matches: MatchRecord[],
  scores: Scores,
): { a: number; b: number; goalDifference: number } {
  let a = 0;
  let b = 0;
  let goalDifference = 0;
  for (const m of matches) {
    const aIsHome = m.home === teamA && m.away === teamB;
    if (!aIsHome && !(m.home === teamB && m.away === teamA)) continue;
    const score = parsedScore(scores[m.id]);
    if (!score) continue;
    const goalsA = aIsHome ? score.h : score.a;
    const goalsB = aIsHome ? score.a : score.h;
    goalDifference += goalsA - goalsB;
    if (goalsA > goalsB) a += 3;
    else if (goalsB > goalsA) b += 3;
    else { a++; b++; }
  }
  return { a, b, goalDifference };
}

// Série A tiebreakers, in the regulation's order:
//   pontos → 1º vitórias → 2º saldo → 3º gols pró → 4º confronto direto
//   (points in the two games, then goal difference in them; only when exactly
//   two clubs are still level, never for three or more) → 5º menos vermelhos
//   → 6º menos amarelos → 7º sorteio.
// The draw can't be simulated, so alphabetical order stands in for it to keep
// the table stable between renders.
function sortStandings(
  rows: StandingRow[],
  teams: Record<string, Team>,
  matches: MatchRecord[],
  scores: Scores,
): StandingRow[] {
  const byCriteria1to3 = (a: StandingRow, b: StandingRow) =>
    b.points - a.points ||
    b.won - a.won ||
    b.goalDifference - a.goalDifference ||
    b.goalsFor - a.goalsFor;

  const byCards = (a: StandingRow, b: StandingRow) =>
    a.redCards - b.redCards ||
    a.yellowCards - b.yellowCards ||
    (teams[a.teamId]?.displayName ?? a.teamId).localeCompare(
      teams[b.teamId]?.displayName ?? b.teamId,
      'pt-BR',
    );

  const sorted = [...rows].sort(byCriteria1to3);
  const result: StandingRow[] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i + 1;
    while (j < sorted.length && byCriteria1to3(sorted[i], sorted[j]) === 0) j++;
    const group = sorted.slice(i, j);

    if (group.length === 2) {
      const [x, y] = group;
      const h2h = headToHead(x.teamId, y.teamId, matches, scores);
      // Positive when x should rank above y.
      const xOverY = h2h.a - h2h.b || h2h.goalDifference;
      group.sort((a, b) => (a === x ? -xOverY : xOverY) || byCards(a, b));
    } else {
      group.sort(byCards);
    }

    result.push(...group);
    i = j;
  }
  return result;
}

export function scoresAreModified(current: Scores, initial: Scores): boolean {
  for (const key of Object.keys(initial)) {
    const c = current[key] ?? { home: '', away: '' };
    const i = initial[key];
    if (c.home !== i.home || c.away !== i.away) return true;
  }
  return false;
}

export function matchIsModified(current: ScoreEntry | undefined, initial: ScoreEntry): boolean {
  const c = current ?? { home: '', away: '' };
  return c.home !== initial.home || c.away !== initial.away;
}
