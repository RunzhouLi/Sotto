import { expect, type Page } from '@playwright/test';

export async function openCourseDetails(page: Page, target: string) {
  const card = page.getByRole('listitem').filter({
    has: page.getByRole('heading', { level: 2, name: target }),
  });
  const summary = card.getByText('Classes and course settings', { exact: true });
  await expect(summary).toBeVisible();
  await summary.click();
  await expect(card.getByRole('heading', { name: 'Class history', exact: true })).toBeVisible();
  return card;
}
