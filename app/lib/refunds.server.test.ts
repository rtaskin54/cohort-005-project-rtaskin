import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDb, seedBaseData } from "~/test/setup";
import * as schema from "~/db/schema";
import {
  checkRefundEligibility,
  decideRefundRequest,
  listRefundRequests,
} from "./refunds.server";

type TestDb = ReturnType<typeof createTestDb>;

function seedOpenRefundRequest(testDb: TestDb) {
  const base = seedBaseData(testDb);
  const admin = testDb
    .insert(schema.users)
    .values({
      name: "Admin",
      email: "admin@example.com",
      role: schema.UserRole.Admin,
    })
    .returning()
    .get();
  const purchase = testDb
    .insert(schema.purchases)
    .values({ userId: base.user.id, courseId: base.course.id, amountPaid: 7900 })
    .returning()
    .get();
  testDb
    .insert(schema.enrollments)
    .values({ userId: base.user.id, courseId: base.course.id })
    .run();
  const refund = testDb
    .insert(schema.refunds)
    .values({ purchaseId: purchase.id, reason: "Not what I expected." })
    .returning()
    .get();
  return { ...base, admin, purchase, refund };
}

function seedLesson(testDb: TestDb, courseId: number, durationMinutes = 10) {
  const mod = testDb
    .insert(schema.modules)
    .values({ courseId, title: "Module", position: 1 })
    .returning()
    .get();
  return testDb
    .insert(schema.lessons)
    .values({ moduleId: mod.id, title: "Lesson", position: 1, durationMinutes })
    .returning()
    .get().id;
}

function isEnrolled(testDb: TestDb, userId: number, courseId: number) {
  return testDb
    .select()
    .from(schema.enrollments)
    .all()
    .some((e) => e.userId === userId && e.courseId === courseId);
}

function getRefund(testDb: TestDb, id: number) {
  return testDb
    .select()
    .from(schema.refunds)
    .where(eq(schema.refunds.id, id))
    .get();
}

describe("decideRefundRequest", () => {
  let testDb: TestDb;
  let seeded: ReturnType<typeof seedOpenRefundRequest>;

  beforeEach(() => {
    testDb = createTestDb();
    seeded = seedOpenRefundRequest(testDb);
  });

  it("approving records the full amount paid and who decided", () => {
    const result = decideRefundRequest(testDb, {
      refundId: seeded.refund.id,
      deciderId: seeded.admin.id,
      decision: "approve",
    });

    expect(result).toEqual({ ok: true });
    const refund = getRefund(testDb, seeded.refund.id);
    expect(refund?.status).toBe(schema.RefundStatus.Approved);
    expect(refund?.amountRefunded).toBe(7900);
    expect(refund?.resolvedByUserId).toBe(seeded.admin.id);
    expect(refund?.resolvedAt).not.toBeNull();
  });

  it("approving revokes the learner's Access but keeps their progress", () => {
    const lessonId = seedLesson(testDb, seeded.course.id);
    testDb
      .insert(schema.lessonProgress)
      .values({
        userId: seeded.user.id,
        lessonId,
        status: schema.LessonProgressStatus.Completed,
      })
      .run();
    testDb
      .insert(schema.videoWatchEvents)
      .values({
        userId: seeded.user.id,
        lessonId,
        eventType: "pause",
        positionSeconds: 120,
      })
      .run();

    decideRefundRequest(testDb, {
      refundId: seeded.refund.id,
      deciderId: seeded.admin.id,
      decision: "approve",
    });

    expect(isEnrolled(testDb, seeded.user.id, seeded.course.id)).toBe(false);
    expect(testDb.select().from(schema.lessonProgress).all()).toHaveLength(1);
    expect(testDb.select().from(schema.videoWatchEvents).all()).toHaveLength(1);
  });

  it("approving deletes the purchase's unredeemed seats and keeps redeemed ones", () => {
    const team = testDb.insert(schema.teams).values({}).returning().get();
    const seat = (code: string, redeemed: boolean) => ({
      teamId: team.id,
      courseId: seeded.course.id,
      purchaseId: seeded.purchase.id,
      code,
      redeemedByUserId: redeemed ? seeded.instructor.id : null,
      redeemedAt: redeemed ? new Date().toISOString() : null,
    });
    testDb
      .insert(schema.coupons)
      .values([seat("UNUSED-1", false), seat("UNUSED-2", false), seat("USED", true)])
      .run();

    decideRefundRequest(testDb, {
      refundId: seeded.refund.id,
      deciderId: seeded.admin.id,
      decision: "approve",
    });

    const codes = testDb
      .select({ code: schema.coupons.code })
      .from(schema.coupons)
      .all()
      .map((c) => c.code);
    expect(codes).toEqual(["USED"]);
  });

  it("declining records who decided and leaves Access untouched", () => {
    const result = decideRefundRequest(testDb, {
      refundId: seeded.refund.id,
      deciderId: seeded.admin.id,
      decision: "decline",
    });

    expect(result).toEqual({ ok: true });
    const refund = getRefund(testDb, seeded.refund.id);
    expect(refund?.status).toBe(schema.RefundStatus.Declined);
    expect(refund?.amountRefunded).toBeNull();
    expect(refund?.resolvedByUserId).toBe(seeded.admin.id);
    expect(refund?.resolvedAt).not.toBeNull();
    expect(isEnrolled(testDb, seeded.user.id, seeded.course.id)).toBe(true);
  });

  it("refuses to decide a request that is already decided", () => {
    decideRefundRequest(testDb, {
      refundId: seeded.refund.id,
      deciderId: seeded.admin.id,
      decision: "decline",
    });
    const before = getRefund(testDb, seeded.refund.id);

    const result = decideRefundRequest(testDb, {
      refundId: seeded.refund.id,
      deciderId: seeded.admin.id,
      decision: "approve",
    });

    expect(result).toEqual({ ok: false, status: 409, error: expect.any(String) });
    expect(getRefund(testDb, seeded.refund.id)).toEqual(before);
    expect(isEnrolled(testDb, seeded.user.id, seeded.course.id)).toBe(true);
  });

  it("only admins can decide", () => {
    for (const deciderId of [seeded.instructor.id, seeded.user.id]) {
      const result = decideRefundRequest(testDb, {
        refundId: seeded.refund.id,
        deciderId,
        decision: "approve",
      });
      expect(result).toEqual({ ok: false, status: 403, error: expect.any(String) });
    }
    expect(getRefund(testDb, seeded.refund.id)?.status).toBe(
      schema.RefundStatus.Open
    );
  });

  it("reports a request that doesn't exist", () => {
    const result = decideRefundRequest(testDb, {
      refundId: 9999,
      deciderId: seeded.admin.id,
      decision: "approve",
    });
    expect(result).toEqual({ ok: false, status: 404, error: expect.any(String) });
  });
});

describe("listRefundRequests", () => {
  let testDb: TestDb;
  let seeded: ReturnType<typeof seedOpenRefundRequest>;

  beforeEach(() => {
    testDb = createTestDb();
    seeded = seedOpenRefundRequest(testDb);
  });

  function addOpenRequest(requestedAt: string, reason: string) {
    const purchase = testDb
      .insert(schema.purchases)
      .values({ userId: seeded.instructor.id, courseId: seeded.course.id, amountPaid: 5000 })
      .returning()
      .get();
    return testDb
      .insert(schema.refunds)
      .values({ purchaseId: purchase.id, reason, requestedAt })
      .returning()
      .get();
  }

  it("lists Open requests oldest first with the learner, course and amount paid", () => {
    testDb
      .update(schema.refunds)
      .set({ requestedAt: "2026-11-20T10:00:00.000Z" })
      .where(eq(schema.refunds.id, seeded.refund.id))
      .run();
    addOpenRequest("2026-11-10T10:00:00.000Z", "Older request here.");
    const decided = addOpenRequest("2026-11-01T10:00:00.000Z", "Already declined.");
    decideRefundRequest(testDb, {
      refundId: decided.id,
      deciderId: seeded.admin.id,
      decision: "decline",
    });

    const rows = listRefundRequests(testDb, { status: schema.RefundStatus.Open });

    expect(rows.map((r) => r.reason)).toEqual([
      "Older request here.",
      "Not what I expected.",
    ]);
    expect(rows[1]).toMatchObject({
      learnerName: "Test User",
      learnerEmail: "test@example.com",
      courseTitle: "Test Course",
      amountPaid: 7900,
      status: schema.RefundStatus.Open,
    });
  });

  it("shows how much of the course the learner used, and warns past each limit", () => {
    const lessonA = seedLesson(testDb, seeded.course.id);
    const lessonB = seedLesson(testDb, seeded.course.id);
    testDb
      .update(schema.purchases)
      .set({ createdAt: "2026-11-01T12:00:00.000Z" })
      .where(eq(schema.purchases.id, seeded.purchase.id))
      .run();
    testDb
      .update(schema.refunds)
      .set({ requestedAt: "2026-11-10T12:00:00.000Z" })
      .where(eq(schema.refunds.id, seeded.refund.id))
      .run();
    // Completed after the request was raised.
    testDb
      .insert(schema.lessonProgress)
      .values({
        userId: seeded.user.id,
        lessonId: lessonA,
        status: schema.LessonProgressStatus.Completed,
        completedAt: "2026-11-12T12:00:00.000Z",
      })
      .run();
    testDb
      .insert(schema.videoWatchEvents)
      .values([
        { userId: seeded.user.id, lessonId: lessonA, eventType: "pause", positionSeconds: 3000, createdAt: "2026-11-05T12:00:00.000Z" },
        { userId: seeded.user.id, lessonId: lessonA, eventType: "pause", positionSeconds: 4000, createdAt: "2026-11-05T13:00:00.000Z" },
        { userId: seeded.user.id, lessonId: lessonB, eventType: "pause", positionSeconds: 3400, createdAt: "2026-11-06T12:00:00.000Z" },
      ])
      .run();
    const team = testDb.insert(schema.teams).values({}).returning().get();
    testDb
      .insert(schema.coupons)
      .values({
        teamId: team.id,
        courseId: seeded.course.id,
        purchaseId: seeded.purchase.id,
        code: "CLAIMED",
        redeemedByUserId: seeded.instructor.id,
        redeemedAt: "2026-11-02T12:00:00.000Z",
      })
      .run();

    const [row] = listRefundRequests(testDb, {
      status: schema.RefundStatus.Open,
      now: new Date("2026-11-20T12:00:00.000Z"),
    });

    expect(row.usage).toEqual({
      completedPercent: 50,
      secondsWatched: 7400,
      daysSincePurchase: 19,
    });
    expect(row.warnings).toEqual({
      pastWindow: true,
      overWatchLimit: true,
      overCompletionLimit: true,
      claimedSeat: true,
      progressSinceRequest: true,
    });
  });

  it("raises no warnings for a request inside every limit", () => {
    seedLesson(testDb, seeded.course.id);
    testDb
      .update(schema.purchases)
      .set({ createdAt: "2026-11-15T12:00:00.000Z" })
      .where(eq(schema.purchases.id, seeded.purchase.id))
      .run();

    const [row] = listRefundRequests(testDb, {
      status: schema.RefundStatus.Open,
      now: new Date("2026-11-20T12:00:00.000Z"),
    });

    expect(row.usage).toEqual({
      completedPercent: 0,
      secondsWatched: 0,
      daysSincePurchase: 5,
    });
    expect(Object.values(row.warnings).some(Boolean)).toBe(false);
  });
});

describe("checkRefundEligibility", () => {
  let testDb: TestDb;
  let base: ReturnType<typeof seedBaseData>;
  let purchase: typeof schema.purchases.$inferSelect;
  const now = new Date("2026-11-20T12:00:00.000Z");

  beforeEach(() => {
    testDb = createTestDb();
    base = seedBaseData(testDb);
    purchase = testDb
      .insert(schema.purchases)
      .values({
        userId: base.user.id,
        courseId: base.course.id,
        amountPaid: 7900,
        createdAt: "2026-11-15T12:00:00.000Z",
      })
      .returning()
      .get();
  });

  function check(at = now) {
    return checkRefundEligibility(testDb, {
      userId: base.user.id,
      courseId: base.course.id,
      now: at,
    });
  }

  it("refuses a learner who has completed half the lessons", () => {
    const lessonA = seedLesson(testDb, base.course.id);
    seedLesson(testDb, base.course.id);
    testDb
      .insert(schema.lessonProgress)
      .values({
        userId: base.user.id,
        lessonId: lessonA,
        status: schema.LessonProgressStatus.Completed,
      })
      .run();

    expect(check()).toEqual({
      eligible: false,
      status: 403,
      error: expect.any(String),
    });
  });

  it("offers the full amount paid on the last day of the window", () => {
    expect(check(new Date("2026-11-29T12:00:00.000Z"))).toEqual({
      eligible: true,
      purchaseId: purchase.id,
      amount: 7900,
      lastDayInWindow: "2026-11-29",
    });
  });

  it("refuses once the window has closed", () => {
    expect(check(new Date("2026-11-30T12:00:00.000Z"))).toMatchObject({
      eligible: false,
      status: 403,
    });
  });

  it("refuses a day before the purchase", () => {
    expect(check(new Date("2026-11-14T12:00:00.000Z"))).toMatchObject({
      eligible: false,
      status: 403,
    });
  });

  it("refuses while a Refund Request is still Open", () => {
    testDb
      .insert(schema.refunds)
      .values({ purchaseId: purchase.id, reason: "Changed my mind." })
      .run();

    expect(check()).toMatchObject({ eligible: false, status: 409 });
  });

  it("allows a new request after a Declined one", () => {
    testDb
      .insert(schema.refunds)
      .values({
        purchaseId: purchase.id,
        reason: "Changed my mind.",
        status: schema.RefundStatus.Declined,
      })
      .run();

    expect(check()).toMatchObject({ eligible: true });
  });

  it("refuses a learner who has watched two hours", () => {
    const lessonId = seedLesson(testDb, base.course.id);
    testDb
      .insert(schema.videoWatchEvents)
      .values({
        userId: base.user.id,
        lessonId,
        eventType: "pause",
        positionSeconds: 7200,
      })
      .run();

    expect(check()).toMatchObject({ eligible: false, status: 403 });
  });

  it("refuses a team purchase with a claimed seat", () => {
    const team = testDb.insert(schema.teams).values({}).returning().get();
    testDb
      .insert(schema.coupons)
      .values({
        teamId: team.id,
        courseId: base.course.id,
        purchaseId: purchase.id,
        code: "CLAIMED",
        redeemedByUserId: base.instructor.id,
        redeemedAt: "2026-11-16T12:00:00.000Z",
      })
      .run();

    expect(check()).toMatchObject({ eligible: false, status: 403 });
  });
});

