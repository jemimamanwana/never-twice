// Turns the seed dataset (scripts/seed) into extractor inputs, so tests run on exactly the
// content the demo site holds.
import { doc, p, text } from '../../scripts/seed/adf';
import { issues, type SeedIssue } from '../../scripts/seed/issues';
import { pages } from '../../scripts/seed/pages';
import { PERSONAS, makeWho, type PersonaId } from '../../scripts/seed/personas';
import type { ConfluencePageInput } from '../../src/ingest/confluence';
import type { JiraCommentInput, JiraIssueInput } from '../../src/ingest/jira';

export const SITE = 'https://kopano.atlassian.net';
export const ACCOUNTS: Record<PersonaId, string> = {
  thandi: 'acc-thandi', kagiso: 'acc-kagiso', lerato: 'acc-lerato', neo: 'acc-neo', amara: 'acc-amara',
};
const BOT = { accountId: 'acc-seed', displayName: 'Seed Bot' };

export function seedPages(mapped = false): ConfluencePageInput[] {
  return pages(makeWho(mapped ? ACCOUNTS : {})).map((pg, i) => ({
    id: String(1000 + i), title: pg.title, url: `${SITE}/wiki/spaces/KPENG/pages/${1000 + i}`,
    spaceKey: 'KPENG', adf: pg.body as any, authorId: BOT.accountId, authorName: BOT.displayName,
    createdAt: '2026-12-06T10:00:00.000Z',
  }));
}

export const pageByTitle = (prefix: string, mapped = false) => {
  const pg = seedPages(mapped).find((x) => x.title.startsWith(prefix));
  if (!pg) throw new Error(`no seed page ${prefix}`);
  return pg;
};

export function seedIssue(s: SeedIssue, n: number, mapped = false): { issue: JiraIssueInput; comments: JiraCommentInput[] } {
  const who = makeWho(mapped ? ACCOUNTS : {});
  const key = `PAY-${n + 1}`;
  return {
    issue: {
      key, url: `${SITE}/browse/${key}`, summary: s.summary, description: doc(p(s.description)) as any,
      projectKey: 'PAY', components: [s.component], labels: ['precedent-seed', `seed-${s.id}`, ...(s.labels ?? [])],
      statusCategory: { todo: 'new', progress: 'indeterminate', done: 'done' }[s.status],
      created: '2026-12-06T10:00:00.000Z', resolved: s.status === 'done' ? '2026-12-06T11:00:00.000Z' : null,
      assignee: s.assignee ? { accountId: ACCOUNTS[s.assignee], displayName: PERSONAS[s.assignee].name } : null,
    },
    // Same shape the seed script posts: "<persona>: <text>", authored by the token user.
    comments: (s.comments ?? []).map((c, i) => ({
      id: `${n + 1}0${i}`, author: BOT, body: doc(p([who(c.by), text(`: ${c.text}`)])) as any,
      created: `2026-12-06T10:0${i}:00.000Z`,
    })),
  };
}

export const issueBySeedId = (id: string, mapped = false) => {
  const n = issues.findIndex((s) => s.id === id);
  if (n < 0) throw new Error(`no seed issue ${id}`);
  return seedIssue(issues[n], n, mapped);
};

export const allSeedIssues = (mapped = false) => issues.map((s, n) => seedIssue(s, n, mapped));
