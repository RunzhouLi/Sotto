import Link from 'next/link';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { ActivityHeatmap } from '@/components/learn/activity/ActivityHeatmap';
import { getActivityData } from '@/lib/activity/heatmap';
import { CourseClassHistory } from '@/components/learn/CourseClassHistory';
import { StartNextClass } from '@/components/learn/StartNextClass';
import { SourcedClassEntry } from '@/components/learn/SourcedClassEntry';
import { CefrDisclaimer } from '@/components/learn/CefrDisclaimer';
import { PedagogySelector } from '@/components/learn/PedagogySelector';
import { CourseNotesPanel } from '@/components/learn/CourseNotesPanel';
import { VocabularySupportSettings } from '@/components/learn/vocabulary/VocabularySupportSettings';
import { LANG_LABELS, langLabel } from '@/lib/languages';
import styles from './page.module.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Learn' };

const CEFR_ORDER = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const COURSE_TARGETS = Object.keys(LANG_LABELS).sort((a, b) =>
  langLabel(a).localeCompare(langLabel(b))
);

function isAtOrAboveCurrentLevel(classLevel: string, currentLevel: string): boolean {
  return CEFR_ORDER.indexOf(classLevel) >= CEFR_ORDER.indexOf(currentLevel);
}

export default async function LearnPage() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return null;

  const activity = await getActivityData(userId);
  const courses = await prisma.course.findMany({
    where: { userId },
    select: {
      id: true,
      nativeLang: true,
      targetLang: true,
      currentLevel: true,
      placementSource: true,
      activeClassId: true,
      pedagogy: true,
      vocabularySupport: true,
      curriculum: { select: { title: true } },
      classes: {
        orderBy: [{ createdAt: 'desc' }],
        select: {
          id: true,
          order: true,
          status: true,
          attempt: true,
          courseNotesOnly: true,
          sourceTitle: true,
          createdAt: true,
          submittedAt: true,
          passedAt: true,
          failedAt: true,
          lesson: { select: { title: true, level: true } },
          submission: { select: { overallScore: true, passed: true, submittedAt: true } },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });
  // Project only the analysis identity from private snapshots, never their source text.
  const sessions = await prisma.$queryRaw<
    { courseId: string; id: string; name: string; completed: boolean }[]
  >`
    SELECT p."courseId", p.id, s.name, p.status = 'COMPLETED' AS completed
    FROM "PracticeSession" p
    JOIN "Course" c ON c.id = p."courseId"
    JOIN "MaterialAnalysis" a ON a.id = p."learningSelection" #>> '{sourceFocus,analysisId}'
      AND a."attachedCourseId" = c.id AND a."userId" = c."userId"
    JOIN "MaterialAnalysisSource" s ON s."analysisId" = a.id
    WHERE c."userId" = ${userId} AND p.kind = 'FULL' AND p.status IN ('ACTIVE', 'COMPLETED')
      AND NOT EXISTS (
        SELECT 1 FROM "MaterialAnalysisSource" other
        WHERE other."analysisId" = a.id AND other.id <> s.id
      )
      AND s.name LIKE '% #% · %'
    ORDER BY p."startedAt" DESC
  `;
  const series = new Map<
    string,
    { courseId: string; name: string; lessons: Map<number, (typeof sessions)[number]> }
  >();
  for (const session of sessions) {
    const match = /^(.+) #([1-9]\d{0,3}) · (.+)\.[^.]+$/.exec(session.name);
    if (!match) continue;
    const key = JSON.stringify([session.courseId, match[1]]);
    const group = series.get(key) ?? {
      courseId: session.courseId,
      name: match[1],
      lessons: new Map(),
    };
    const number = Number(match[2]);
    // A repeat practice run replaces only the shortcut. Older attempts stay in Practice.
    if (!group.lessons.has(number)) group.lessons.set(number, { ...session, name: match[3] });
    series.set(key, group);
  }
  const primaryNativeLang = courses[0]?.nativeLang ?? 'en';
  const existingTargets = new Set(
    courses
      .filter((course) => course.nativeLang === primaryNativeLang)
      .map((course) => course.targetLang)
  );
  const newCourseTargets = COURSE_TARGETS.filter((code) => code !== primaryNativeLang);

  return (
    <main className={styles.root}>
      <header className={styles.header}>
        <h1 className={styles.title}>
          Your <em>courses</em>
        </h1>
      </header>

      {courses.length === 0 ? (
        <section className={styles.empty}>
          <span className={styles.emptyIco} aria-hidden="true">
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M4 5a2 2 0 012-2h6v16H6a2 2 0 00-2 2V5zM20 5a2 2 0 00-2-2h-6v16h6a2 2 0 012 2V5z" />
            </svg>
          </span>
          <p className={styles.emptyText}>
            No active courses yet. Take a quick placement test and we&rsquo;ll start you at the
            right level.
          </p>
          <Link href="/learn/placement" className={styles.ctaButton}>
            Take placement test
            <svg
              width="17"
              height="17"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </Link>
        </section>
      ) : (
        <ul className={styles.courseList} role="list">
          {courses.map((course) => {
            const passed = course.classes.filter((cls) => cls.status === 'PASSED').length;
            const isManualPlacement = course.placementSource === 'MANUAL';
            const courseTitle = course.curriculum?.title ?? langLabel(course.targetLang);
            const placementHref = `/learn/placement?native=${course.nativeLang}&target=${course.targetLang}`;
            const activeClass = course.activeClassId
              ? course.classes.find((cls) => cls.id === course.activeClassId)
              : null;
            const activeClassId =
              activeClass &&
              (activeClass.courseNotesOnly ||
                isAtOrAboveCurrentLevel(activeClass.lesson.level, course.currentLevel))
                ? course.activeClassId
                : null;
            return (
              <li key={course.id} className={styles.courseCard}>
                <div className={styles.courseInfo}>
                  <h2 className={styles.courseName}>
                    {langLabel(course.nativeLang)} <span aria-hidden="true">→</span>{' '}
                    {langLabel(course.targetLang)}
                    <span className={styles.level}>{course.currentLevel}</span>
                  </h2>
                  <span className={styles.meta}>
                    {course.classes.length
                      ? `${passed} / ${course.classes.length} passed`
                      : 'No classes yet'}
                  </span>
                </div>
                <div className={styles.sourcedRow}>
                  <StartNextClass
                    courseId={course.id}
                    profileId={userId}
                    activeClassId={activeClassId}
                  />
                </div>
                <details className={styles.details}>
                  <summary>Classes and course settings</summary>
                  <div className={styles.contents}>
                    <h3 className={styles.courseName}>{courseTitle}</h3>
                    {isManualPlacement && (
                      <p className={styles.manualHint}>
                        You set this level yourself. You can take a class now at{' '}
                        {course.currentLevel}, or{' '}
                        <Link href={placementHref}>take the placement test</Link> if you want Sotto
                        to confirm it first.
                      </p>
                    )}
                    <div className={styles.sourcedRow}>
                      <CourseClassHistory classes={course.classes} courseTitle={courseTitle} />
                    </div>
                    <div className={styles.courseActions}>
                      <div className={styles.studyActions}>
                        <Link
                          href={`/learn/practice?course=${encodeURIComponent(course.id)}`}
                          className={styles.studyAction}
                        >
                          <strong>Practice</strong>
                          <span>Skills and exercises</span>
                        </Link>
                        <Link
                          href={`/learn/vocabulary?course=${encodeURIComponent(course.id)}`}
                          className={styles.studyAction}
                        >
                          <strong>Vocabulary</strong>
                          <span>Flashcards and word review</span>
                        </Link>
                      </div>
                      <Link
                        href={`/learn/map?course=${encodeURIComponent(course.id)}`}
                        className={styles.practiceLink}
                        aria-label={`Learning map and level requirements for ${courseTitle}`}
                      >
                        Learning map
                      </Link>
                      <Link
                        href={`/learn/live?course=${course.id}`}
                        className={styles.practiceLink}
                        aria-label={`Live conversation for ${courseTitle}`}
                      >
                        Live
                      </Link>
                      <Link
                        href={`/learn/exams?course=${course.id}`}
                        className={styles.practiceLink}
                        aria-label={`Practice exam for ${courseTitle}`}
                      >
                        Exam
                      </Link>
                      <Link
                        href={placementHref}
                        className={styles.practiceLink}
                        aria-label={`${isManualPlacement ? 'Confirm' : 'Retake'} the placement test for ${courseTitle} (your level is never lowered)`}
                      >
                        {isManualPlacement ? 'Confirm level' : 'Retake placement'}
                      </Link>
                      <Link
                        href="/settings#course-mgmt-heading"
                        className={styles.practiceLink}
                        aria-label={`Manage or remove ${courseTitle}`}
                      >
                        Manage
                      </Link>
                    </div>
                    <div className={styles.sourcedRow}>
                      <SourcedClassEntry courseId={course.id} activeClassId={activeClassId} />
                    </div>
                    <div className={styles.sourcedRow}>
                      <PedagogySelector courseId={course.id} current={course.pedagogy} />
                    </div>
                    <div className={styles.sourcedRow}>
                      <VocabularySupportSettings
                        courseId={course.id}
                        current={course.vocabularySupport}
                      />
                    </div>
                    <div className={styles.sourcedRow}>
                      <CourseNotesPanel
                        courseId={course.id}
                        nativeLang={course.nativeLang}
                        targetLang={course.targetLang}
                        activeClassId={activeClassId}
                        profileId={userId}
                      />
                    </div>
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      )}

      {Array.from(series, ([key, group]) => {
        const course = courses.find((course) => course.id === group.courseId);
        if (!course) return null;
        const lessons = Array.from(group.lessons).sort(([a], [b]) => a - b);
        const completed = lessons.filter(([, lesson]) => lesson.completed).length;
        return (
          <details className={styles.series} key={key} open>
            <summary>
              <span className={styles.eyebrow}>
                Series · {langLabel(course.targetLang)} · {completed}/{lessons.length} complete
              </span>
              <span className={styles.courseName}>{group.name}</span>
            </summary>
            <ol>
              {lessons.map(([number, lesson]) => (
                <li key={lesson.id} value={number}>
                  <Link
                    href={`/learn/practice?course=${encodeURIComponent(group.courseId)}&session=${encodeURIComponent(lesson.id)}`}
                  >
                    <span>{lesson.name}</span>
                    <span className={styles.meta}>{lesson.completed ? 'Review' : 'Open'} →</span>
                  </Link>
                </li>
              ))}
            </ol>
          </details>
        );
      })}
      {courses.length > 0 && <ActivityHeatmap data={activity} />}
      <CefrDisclaimer variant="compact" />
      <details className={styles.newCourse}>
        <summary className={styles.newCourseTitle}>Start another language</summary>
        <p className={styles.newCourseText}>
          Choose a new target language from {langLabel(primaryNativeLang)}. Existing courses stay
          locked to one graph; retake placement inside that course if you want to recalibrate.
        </p>
        <div className={styles.languageGrid}>
          {newCourseTargets.map((target) => {
            const exists = existingTargets.has(target);
            const label = langLabel(target);
            return exists ? (
              <span
                key={target}
                className={styles.languageUnavailable}
                aria-label={`${label} already has a course`}
              >
                {label}
                <small>Current</small>
              </span>
            ) : (
              <Link
                key={target}
                href={`/learn/placement?native=${primaryNativeLang}&target=${target}`}
                className={styles.newCourseLink}
              >
                {label}
              </Link>
            );
          })}
        </div>
      </details>
    </main>
  );
}
