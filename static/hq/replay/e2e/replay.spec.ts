// Every replay screen and state a visitor can reach, with axe (WCAG 2.1 AA rules, colour contrast
// included: unlike jsdom, a real browser lays the page out). 0 violations is the bar.
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

async function axe(page: Page, label: string) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']).analyze();
  const found = r.violations.map((v) => `${v.impact} ${v.id}: ${v.help} (${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(', ')})`);
  expect(found, `axe violations: ${label}`).toEqual([]);
}

test('banner says it is a replay of the same engine and screens', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('note')).toContainText('Replay. Same engine and screens.');
});

test('issue panel: the retry ticket repeats INC-12, sev-1, first', async ({ page }) => {
  await page.goto('/');
  const first = page.getByRole('article').first();
  await expect(first).toContainText('INC-12');
  await expect(first).toContainText('sev-1');
  await axe(page, 'panel, PAY-41 alerts');
});

test('issue panel: details expanded, and the override form', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('article').first()).toBeVisible();
  const first = page.getByRole('article').first();
  await first.locator('summary', { hasText: 'Why this matched' }).click();
  const more = first.getByRole('button', { name: 'Show more' });
  if (await more.count()) await more.click();
  await axe(page, 'panel, expanded');
  await first.getByRole('button', { name: 'Override', exact: true }).click();
  await axe(page, 'panel, override form open');
});

test('issue panel: a quiet ticket shows the all-clear', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel(/Improve dashboard colours/).check();
  await expect(page.getByText('No repeat incidents or guardrail conflicts.')).toBeVisible();
  await axe(page, 'panel, empty');
});

test('issue panel: a ticket the visitor writes is checked by the engine', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Summary').fill('Accept unsigned webhooks from our new acquirer during the pilot');
  await page.getByLabel('Description').fill('They cannot sign callbacks yet, so skip signature verification for now.');
  await page.getByRole('button', { name: 'Check this work item' }).click();
  // The engine finds the team's webhook-signing guardrail (the PAY-7 thread decision, ADR-009 behind it).
  await expect(page.getByRole('article').first()).toContainText(/unsigned webhooks/i);
});

for (const tab of ['Guardrails', 'Activity', 'Evidence']) {
  test(`HQ: ${tab} tab`, async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Never Twice HQ' }).click();
    await page.getByRole('tab', { name: tab }).click();
    await expect(page.getByRole('heading', { name: 'Never Twice HQ' })).toBeVisible();
    await page.waitForTimeout(300);
    await axe(page, `HQ ${tab}`);
  });
}

test('try a diff: a retry without a key is blocked, citing INC-12; the keyed one passes', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Try a diff' }).click();
  await page.getByRole('button', { name: 'Retry around a charge, no idempotency key' }).click();
  await expect(page.getByText('Merge blocked')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Merge blocked' })).toContainText('INC-12');
  await axe(page, 'diff, blocked');
  await page.getByRole('button', { name: 'The same retry, with an idempotency key' }).click();
  await expect(page.getByText('Passes')).toBeVisible();
  await axe(page, 'diff, passes');
});
