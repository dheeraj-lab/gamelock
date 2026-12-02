const fs = require('fs');
const path = require('path');

function loadStriverDpCurriculum() {
  const candidates = [
    path.join(__dirname, '..', 'data', 'striver_dp_curriculum.json'),
    path.join(process.resourcesPath || '', 'data', 'striver_dp_curriculum.json')
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      return JSON.parse(fs.readFileSync(p, 'utf8'));
    }
  }
  throw new Error('striver_dp_curriculum.json not found');
}

function selectDailyFiveProblems(curriculum, leetCodeSolvedSlugs, recentIronGateSolvedDates = {}, todayDateIso = '') {
  const allProblems = [...curriculum.problems].sort((a, b) => a.order - b.order);
  const solvedSet = new Set(Array.from(leetCodeSolvedSlugs || []).map(s => s.toLowerCase()));

  const unsolvedDp = allProblems.filter(p => !solvedSet.has(p.titleSlug.toLowerCase()));
  const solvedDp = allProblems.filter(p => solvedSet.has(p.titleSlug.toLowerCase()));

  let revisionTarget = 0;
  if (solvedDp.length >= 6) {
    revisionTarget = 2;
  } else if (solvedDp.length >= 2) {
    revisionTarget = 1;
  }
  if (unsolvedDp.length < 5 - revisionTarget) {
    revisionTarget = Math.min(solvedDp.length, 5 - unsolvedDp.length);
  }

  const newTarget = Math.min(unsolvedDp.length, 5 - revisionTarget);
  const chosenNew = unsolvedDp.slice(0, newTarget).map(p => ({
    ...p,
    isRevision: false
  }));

  const relatedWanted = new Set();
  const activeCategories = new Set();
  for (const np of chosenNew) {
    activeCategories.add(np.category);
    for (const rel of np.relatedSlugs || []) {
      relatedWanted.add(rel.toLowerCase());
    }
  }

  const daysBetween = (d1, d2) => {
    if (!d1 || !d2) return 999;
    const ms = Math.abs(new Date(d2).getTime() - new Date(d1).getTime());
    return Math.floor(ms / (86400 * 1000));
  };

  const scoredRevisionPool = solvedDp
    .filter(p => !chosenNew.some(n => n.titleSlug === p.titleSlug))
    .map(p => {
      const slug = p.titleSlug.toLowerCase();
      const lastDate = recentIronGateSolvedDates[slug] || recentIronGateSolvedDates[p.titleSlug] || '';
      const ageDays = daysBetween(lastDate, todayDateIso);

      let score = 0;
      if (relatedWanted.has(slug)) score += 50;
      if (activeCategories.has(p.category)) score += 25;
      if (ageDays >= 3) score += 30;
      else if (ageDays === 0) score -= 100;
      score += Math.min(ageDays, 20);

      return { problem: p, score };
    })
    .sort((a, b) => b.score - a.score);

  const chosenRevision = scoredRevisionPool
    .slice(0, 5 - chosenNew.length)
    .map(item => ({
      ...item.problem,
      isRevision: true
    }));

  const combined = [...chosenNew, ...chosenRevision];

  if (combined.length < 5) {
    for (const p of allProblems) {
      if (combined.length >= 5) break;
      if (!combined.some(c => c.titleSlug === p.titleSlug)) {
        combined.push({ ...p, isRevision: solvedSet.has(p.titleSlug.toLowerCase()) });
      }
    }
  }

  return combined.slice(0, 5);
}

function prepareRandomizedViva(problem) {
  if (!problem || !problem.viva) return null;
  const indexed = problem.viva.options.map((text, idx) => ({
    text,
    isCorrect: idx === problem.viva.correctIndex
  }));
  for (let i = indexed.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [indexed[i], indexed[j]] = [indexed[j], indexed[i]];
  }
  return {
    question: problem.viva.question,
    options: indexed.map(x => x.text),
    correctIndex: indexed.findIndex(x => x.isCorrect)
  };
}

module.exports = {
  loadStriverDpCurriculum,
  selectDailyFiveProblems,
  prepareRandomizedViva
};
