import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import * as schema from "~/db/schema";
import {
  LessonProgressStatus,
  RefundStatus,
  coupons,
  courses,
  enrollments,
  lessonProgress,
  lessons,
  modules,
  purchases,
  refunds,
  users,
  UserRole,
  videoWatchEvents,
} from "~/db/schema";

export type Db = BetterSQLite3Database<typeof schema>;

export type RefundDecision = "approve" | "decline";

export type DecideResult =
  | { ok: true }
  | { ok: false; status: 403 | 404 | 409; error: string };

export function decideRefundRequest(
  db: Db,
  input: { refundId: number; deciderId: number; decision: RefundDecision }
): DecideResult {
  return db.transaction((tx): DecideResult => {
    const decider = tx
      .select({ role: users.role })
      .from(users)
      .where(eq(users.id, input.deciderId))
      .get();
    if (decider?.role !== UserRole.Admin) {
      return {
        ok: false,
        status: 403,
        error: "Only admins can decide refund requests.",
      };
    }

    const refund = tx
      .select()
      .from(refunds)
      .where(eq(refunds.id, input.refundId))
      .get();
    if (!refund) {
      return { ok: false, status: 404, error: "Refund request not found." };
    }

    // Checked inside the transaction, so two admins deciding at once
    // can't both win.
    if (refund.status !== RefundStatus.Open) {
      return {
        ok: false,
        status: 409,
        error: "This refund request has already been decided.",
      };
    }
    const purchase = tx
      .select()
      .from(purchases)
      .where(eq(purchases.id, refund.purchaseId))
      .get()!;

    const resolved = {
      resolvedAt: new Date().toISOString(),
      resolvedByUserId: input.deciderId,
    };

    if (input.decision === "decline") {
      tx.update(refunds)
        .set({ status: RefundStatus.Declined, ...resolved })
        .where(eq(refunds.id, refund.id))
        .run();
      return { ok: true };
    }

    // A Refund is always the full amount paid.
    tx.update(refunds)
      .set({
        status: RefundStatus.Approved,
        amountRefunded: purchase.amountPaid,
        ...resolved,
      })
      .where(eq(refunds.id, refund.id))
      .run();

    // Revoke Access. Progress lives in its own tables and is kept, so a
    // learner who buys again picks up where they left off. See
    // docs/adr/0001 and docs/adr/0002.
    tx.delete(enrollments)
      .where(
        and(
          eq(enrollments.userId, purchase.userId),
          eq(enrollments.courseId, purchase.courseId)
        )
      )
      .run();

    // A refunded team purchase must not keep granting Access through seats
    // nobody has claimed yet.
    tx.delete(coupons)
      .where(and(eq(coupons.purchaseId, purchase.id), isNull(coupons.redeemedAt)))
      .run();

    return { ok: true };
  });
}

// Refund eligibility limits. checkRefundEligibility enforces them for
// learners; the admin screen only warns about them, because the admin's
// decision is final. See docs/adr/0003.
export const REFUND_WINDOW_DAYS = 14;
export const REFUND_WATCH_LIMIT_SECONDS = 2 * 60 * 60;
export const REFUND_COMPLETION_LIMIT = 0.5;

// Compare whole days, not hours: a purchase at 23:00 still gets its full
// fourteenth day.
function asDayString(when: Date) {
  const month = String(when.getMonth() + 1).padStart(2, "0");
  const day = String(when.getDate()).padStart(2, "0");
  return `${when.getFullYear()}-${month}-${day}`;
}

function lastDayInWindow(purchasedAt: string) {
  const windowEnd = new Date(purchasedAt);
  windowEnd.setDate(windowEnd.getDate() + REFUND_WINDOW_DAYS);
  return asDayString(windowEnd);
}

// Whole calendar days, not 24-hour periods.
function calendarDaysBetween(from: Date, to: Date) {
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((day(to) - day(from)) / 86_400_000);
}

function getCourseLessonIds(db: Db, courseId: number) {
  return db
    .select({ id: lessons.id })
    .from(lessons)
    .innerJoin(modules, eq(lessons.moduleId, modules.id))
    .where(eq(modules.courseId, courseId))
    .all()
    .map((row) => row.id);
}

/**
 * How much of the course a learner has used since buying it, and which
 * eligibility limits that crosses.
 */
export function getRefundUsage(
  db: Db,
  input: {
    userId: number;
    courseId: number;
    purchaseId: number;
    purchasedAt: string;
    requestedAt: string;
    now: Date;
  }
) {
  const lessonIds = getCourseLessonIds(db, input.courseId);

  let completedCount = 0;
  let secondsWatched = 0;
  let progressSinceRequest = false;

  if (lessonIds.length > 0) {
    const completed = db
      .select({ completedAt: lessonProgress.completedAt })
      .from(lessonProgress)
      .where(
        and(
          eq(lessonProgress.userId, input.userId),
          eq(lessonProgress.status, LessonProgressStatus.Completed),
          inArray(lessonProgress.lessonId, lessonIds)
        )
      )
      .all();
    completedCount = completed.length;

    const watched = db
      .select({
        furthest: sql<number>`max(${videoWatchEvents.positionSeconds})`,
        lastWatchedAt: sql<string>`max(${videoWatchEvents.createdAt})`,
      })
      .from(videoWatchEvents)
      .where(
        and(
          eq(videoWatchEvents.userId, input.userId),
          inArray(videoWatchEvents.lessonId, lessonIds)
        )
      )
      .groupBy(videoWatchEvents.lessonId)
      .all();
    secondsWatched = watched.reduce((total, row) => total + row.furthest, 0);

    progressSinceRequest =
      completed.some(
        (row) => row.completedAt !== null && row.completedAt > input.requestedAt
      ) || watched.some((row) => row.lastWatchedAt > input.requestedAt);
  }

  const completedFraction =
    lessonIds.length === 0 ? 0 : completedCount / lessonIds.length;
  const daysSincePurchase = calendarDaysBetween(
    new Date(input.purchasedAt),
    input.now
  );

  const claimedSeat = db
    .select({ id: coupons.id })
    .from(coupons)
    .where(
      and(eq(coupons.purchaseId, input.purchaseId), isNotNull(coupons.redeemedAt))
    )
    .get();

  return {
    usage: {
      completedPercent: Math.round(completedFraction * 100),
      secondsWatched,
      daysSincePurchase,
    },
    warnings: {
      pastWindow: daysSincePurchase > REFUND_WINDOW_DAYS,
      overWatchLimit: secondsWatched >= REFUND_WATCH_LIMIT_SECONDS,
      overCompletionLimit: completedFraction >= REFUND_COMPLETION_LIMIT,
      claimedSeat: claimedSeat !== undefined,
      progressSinceRequest,
    },
  };
}

export function listRefundRequests(
  db: Db,
  filter: { status: RefundStatus; now?: Date }
) {
  const now = filter.now ?? new Date();
  const rows = db
    .select({
      id: refunds.id,
      status: refunds.status,
      reason: refunds.reason,
      requestedAt: refunds.requestedAt,
      resolvedAt: refunds.resolvedAt,
      amountRefunded: refunds.amountRefunded,
      purchaseId: purchases.id,
      purchasedAt: purchases.createdAt,
      amountPaid: purchases.amountPaid,
      userId: purchases.userId,
      courseId: purchases.courseId,
      learnerName: users.name,
      learnerEmail: users.email,
      courseTitle: courses.title,
    })
    .from(refunds)
    .innerJoin(purchases, eq(refunds.purchaseId, purchases.id))
    .innerJoin(users, eq(purchases.userId, users.id))
    .innerJoin(courses, eq(purchases.courseId, courses.id))
    .where(eq(refunds.status, filter.status))
    .orderBy(asc(refunds.requestedAt))
    .all();

  return rows.map((row) => ({
    ...row,
    ...getRefundUsage(db, { ...row, now }),
  }));
}

export type RefundEligibility =
  | { eligible: true; purchaseId: number; amount: number; lastDayInWindow: string }
  | { eligible: false; status: 403 | 409; error: string };

function getLatestPurchase(db: Db, userId: number, courseId: number) {
  return db
    .select()
    .from(purchases)
    .where(and(eq(purchases.userId, userId), eq(purchases.courseId, courseId)))
    .orderBy(desc(purchases.createdAt))
    .get();
}

/**
 * Whether a learner may raise a Refund Request for their latest purchase of a
 * course. The course page's offer and the request action both use this, so
 * the two can't disagree.
 */
export function checkRefundEligibility(
  db: Db,
  input: { userId: number; courseId: number; now: Date }
): RefundEligibility {
  const purchase = getLatestPurchase(db, input.userId, input.courseId);
  if (!purchase) {
    return { eligible: false, status: 403, error: "You have not bought this course." };
  }

  const openRequest = db
    .select({ id: refunds.id })
    .from(refunds)
    .where(
      and(
        eq(refunds.purchaseId, purchase.id),
        eq(refunds.status, RefundStatus.Open)
      )
    )
    .get();
  if (openRequest) {
    return {
      eligible: false,
      status: 409,
      error: "You already have an open refund request on this purchase.",
    };
  }

  const { usage, warnings } = getRefundUsage(db, {
    userId: input.userId,
    courseId: input.courseId,
    purchaseId: purchase.id,
    purchasedAt: purchase.createdAt,
    requestedAt: input.now.toISOString(),
    now: input.now,
  });

  // The window runs from the purchase day to the fourteenth day after it,
  // inclusive.
  if (usage.daysSincePurchase < 0 || warnings.pastWindow) {
    return {
      eligible: false,
      status: 403,
      error: `The ${REFUND_WINDOW_DAYS}-day window has closed.`,
    };
  }

  // A claimed seat from a team licence belongs to the team: the buyer can't
  // hand it back on their own.
  if (warnings.claimedSeat) {
    return {
      eligible: false,
      status: 403,
      error: "A claimed team seat cannot be refunded.",
    };
  }

  if (warnings.overCompletionLimit) {
    return {
      eligible: false,
      status: 403,
      error: "You have completed too much of this course to request a refund.",
    };
  }

  if (warnings.overWatchLimit) {
    return {
      eligible: false,
      status: 403,
      error: "You have watched too much of this course to request a refund.",
    };
  }

  return {
    eligible: true,
    purchaseId: purchase.id,
    amount: purchase.amountPaid,
    lastDayInWindow: lastDayInWindow(purchase.createdAt),
  };
}
