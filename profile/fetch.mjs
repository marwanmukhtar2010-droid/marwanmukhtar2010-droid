import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

const QUERY = `
query ($login: String!, $from: DateTime!, $to: DateTime!) {
  user(login: $login) {
    followers { totalCount }
    repositories(ownerAffiliations: OWNER, isFork: false, first: 100) {
      totalCount
      nodes {
        name
        stargazerCount
        primaryLanguage { name }
        languages(first: 12, orderBy: { field: SIZE, direction: DESC }) {
          edges { size node { name } }
        }
      }
    }
    contributionsCollection(from: $from, to: $to) {
      totalCommitContributions
      totalPullRequestContributions
      totalIssueContributions
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount } }
      }
    }
  }
}`;

function computeStreaks(days) {
  let longest = { days: 0, start: null, end: null };
  let runDays = 0;
  let runStart = null;
  for (const d of days) {
    if (d.count > 0) {
      if (runDays === 0) runStart = d.date;
      runDays += 1;
      if (runDays > longest.days) longest = { days: runDays, start: runStart, end: d.date };
    } else {
      runDays = 0;
      runStart = null;
    }
  }

  let current = { days: 0, start: null, end: null };
  let i = days.length - 1;
  // A single trailing zero (today, not over yet) does not break the streak.
  if (i >= 0 && days[i].count === 0) i -= 1;
  let count = 0;
  let end = null;
  let start = null;
  while (i >= 0 && days[i].count > 0) {
    if (end === null) end = days[i].date;
    start = days[i].date;
    count += 1;
    i -= 1;
  }
  if (count > 0) current = { days: count, start, end };
  return { current, longest };
}

async function main() {
  const cfg = JSON.parse(await readFile(path.join(HERE, 'config.json'), 'utf8'));
  const token = process.env.GITHUB_TOKEN;
  if (!token) {
    console.log('No GITHUB_TOKEN set — skipping the fetch. Cards will use sample data.');
    return;
  }

  const now = new Date();
  const from = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000);
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      authorization: `bearer ${token}`,
      'content-type': 'application/json',
      'user-agent': `${cfg.username}-profile-cards`,
    },
    body: JSON.stringify({
      query: QUERY,
      variables: { login: cfg.username, from: from.toISOString(), to: now.toISOString() },
    }),
  });

  if (!res.ok) {
    throw new Error(`GitHub GraphQL HTTP ${res.status}: ${await res.text()}`);
  }
  const json = await res.json();
  if (json.errors?.length) throw new Error(`GitHub GraphQL errors: ${JSON.stringify(json.errors)}`);
  const user = json.data?.user;
  if (!user) throw new Error('GitHub GraphQL response missing data.user');

  const repos = user.repositories.nodes.map((r) => ({
    name: r.name,
    stars: r.stargazerCount,
    language: r.primaryLanguage?.name ?? null,
  }));
  const stars = repos.reduce((sum, r) => sum + r.stars, 0);

  const langSizes = new Map();
  for (const r of user.repositories.nodes) {
    for (const e of r.languages.edges) {
      langSizes.set(e.node.name, (langSizes.get(e.node.name) || 0) + e.size);
    }
  }
  const languages = [...langSizes.entries()]
    .map(([name, size]) => ({ name, size }))
    .sort((a, b) => b.size - a.size);

  const cc = user.contributionsCollection;
  const weeks = cc.contributionCalendar.weeks.map((w) =>
    w.contributionDays.map((d) => ({ date: d.date, count: d.contributionCount })),
  );
  const flatDays = weeks.flat();

  const data = {
    fetchedAt: now.toISOString(),
    login: cfg.username,
    followers: user.followers.totalCount,
    repoCount: user.repositories.totalCount,
    stars,
    commits: cc.totalCommitContributions,
    pullRequests: cc.totalPullRequestContributions,
    issues: cc.totalIssueContributions,
    totalContributions: cc.contributionCalendar.totalContributions,
    languages,
    repos,
    calendar: { weeks },
    streaks: computeStreaks(flatDays),
  };

  await mkdir(path.join(HERE, 'data'), { recursive: true });
  await writeFile(path.join(HERE, 'data', 'github.json'), JSON.stringify(data, null, 2) + '\n', 'utf8');
  console.log(`Wrote profile/data/github.json (${data.totalContributions} contributions)`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
