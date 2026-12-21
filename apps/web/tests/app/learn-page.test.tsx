import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import LearnPage from '@/app/(dashboard)/learn/page';

const db = vi.hoisted(() => ({ courses: vi.fn(), series: vi.fn() }));
vi.mock('@/lib/auth', () => ({ auth: async () => ({ user: { id: 'owner' } }) }));
vi.mock('@/lib/prisma', () => ({
  prisma: { course: { findMany: db.courses }, $queryRaw: db.series },
}));
vi.mock('@/lib/activity/heatmap', () => ({ getActivityData: async () => ({}) }));
vi.mock('@/components/learn/activity/ActivityHeatmap', () => ({ ActivityHeatmap: () => null }));
vi.mock('@/components/learn/StartNextClass', () => ({
  StartNextClass: ({ activeClassId }: { activeClassId: string }) => (
    <button>Continue {activeClassId}</button>
  ),
}));
vi.mock('@/components/learn/CourseNotesPanel', () => ({
  CourseNotesPanel: (props: { profileId: string; activeClassId: string }) => (
    <div>
      Notes {props.profileId} {props.activeClassId}
    </div>
  ),
}));
vi.mock('@/components/learn/SourcedClassEntry', () => ({ SourcedClassEntry: () => null }));
vi.mock('@/components/learn/PedagogySelector', () => ({ PedagogySelector: () => null }));
vi.mock('@/components/learn/vocabulary/VocabularySupportSettings', () => ({
  VocabularySupportSettings: () => null,
}));
vi.mock('@/components/learn/CourseClassHistory', () => ({
  CourseClassHistory: () => <div>Class history</div>,
}));

afterEach(cleanup);

it('keeps the active class visible and folds history and settings into its language pair', async () => {
  db.courses.mockResolvedValue([
    {
      id: 'de',
      nativeLang: 'en',
      targetLang: 'de',
      currentLevel: 'B2',
      activeClassId: 'current',
      classes: [
        { id: 'current', status: 'AVAILABLE', lesson: { level: 'B2' } },
        { id: 'past', status: 'PASSED', lesson: { level: 'B1' } },
      ],
    },
  ]);
  db.series.mockResolvedValue([]);
  render(await LearnPage());
  expect(screen.getByRole('heading', { name: /English.*German.*B2/ })).toBeVisible();
  expect(screen.getByText('1 / 2 passed')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Continue current' })).toBeVisible();
  expect(screen.getByText('Class history')).not.toBeVisible();
  fireEvent.click(screen.getByText('Classes and course settings'));
  expect(screen.getByText('Class history')).toBeVisible();
  expect(screen.getByText('Notes owner current')).toBeVisible();
  expect(screen.getByRole('link', { name: /Retake/ })).toHaveAttribute(
    'href',
    '/learn/placement?native=en&target=de'
  );
});

it('orders numbered material lessons within each course and links the newest attempt', async () => {
  db.courses.mockResolvedValue(
    ['de', 'fr'].map((id) => ({
      id,
      nativeLang: 'en',
      targetLang: id,
      currentLevel: 'B2',
      classes: [],
    }))
  );
  const base = { courseId: 'de', completed: false, name: 'Interview #2 · Intro.txt' };
  db.series.mockResolvedValue([
    { ...base, id: 'second' },
    { ...base, id: 'old' },
    { ...base, id: 'last', name: 'Interview #10 · Closing.txt', completed: true },
    { ...base, id: 'first', name: 'Interview #1 · Opening.txt' },
    { ...base, id: 'other', courseId: 'fr' },
    { ...base, id: 'notes', name: 'Notes.txt' },
  ]);
  render(await LearnPage());
  expect(db.series).toHaveBeenCalledWith(expect.anything(), 'owner');
  expect(screen.getAllByText('Interview')).toHaveLength(2);
  expect(screen.getByText(/1\/3 complete/)).toBeVisible();
  expect(
    screen
      .getAllByRole('link', { name: /Open →|Review →/ })
      .map((link) => link.getAttribute('href'))
  ).toEqual([
    '/learn/practice?course=de&session=first',
    '/learn/practice?course=de&session=second',
    '/learn/practice?course=de&session=last',
    '/learn/practice?course=fr&session=other',
  ]);
});
