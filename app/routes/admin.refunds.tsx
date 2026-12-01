import { useEffect } from "react";
import { data, isRouteErrorResponse, Link, useFetcher } from "react-router";
import { toast } from "sonner";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { AlertTriangle, ReceiptText } from "lucide-react";
import type { Route } from "./+types/admin.refunds";
import { db } from "~/db";
import {
  RefundStatus,
  UserRole,
  courses,
  purchases,
  refunds,
  users,
} from "~/db/schema";
import { getCurrentUserId } from "~/lib/session";
import { parseFormData } from "~/lib/validation";
import { cn, formatPrice } from "~/lib/utils";
import {
  REFUND_COMPLETION_LIMIT,
  REFUND_WATCH_LIMIT_SECONDS,
  REFUND_WINDOW_DAYS,
  decideRefundRequest,
  listRefundRequests,
  type RefundDecision,
} from "~/lib/refunds.server";
import { Card, CardContent } from "~/components/ui/card";
import { Button } from "~/components/ui/button";

const STATUS_FILTERS = [
  { value: RefundStatus.Open, label: "Open" },
  { value: RefundStatus.Approved, label: "Approved" },
  { value: RefundStatus.Declined, label: "Declined" },
] as const;

const decisionSchema = z.object({
  refundId: z.coerce.number().int(),
  decision: z.enum(["approve", "decline"]),
});

async function requireAdmin(request: Request) {
  const currentUserId = await getCurrentUserId(request);
  if (!currentUserId) {
    throw data("Select a user from the DevUI panel to review refund requests.", {
      status: 401,
    });
  }
  const currentUser = db
    .select()
    .from(users)
    .where(eq(users.id, currentUserId))
    .get();
  if (!currentUser || currentUser.role !== UserRole.Admin) {
    throw data("Only admins can access this page.", { status: 403 });
  }
  return currentUser;
}

/**
 * The decision the learner gets in their inbox. There is no mail transport
 * wired up yet, so the built message goes to the server log.
 */
function buildRefundDecisionEmail(input: {
  learnerName: string;
  learnerEmail: string;
  courseTitle: string;
  amount: number;
  decision: RefundDecision;
}) {
  const approved = input.decision === "approve";
  return {
    to: input.learnerEmail,
    subject: `Refund ${approved ? "approved" : "declined"} — ${input.courseTitle}`,
    body: [
      `Hi ${input.learnerName},`,
      "",
      approved
        ? `We have approved your refund request for "${input.courseTitle}". You will get back ${formatPrice(input.amount)}, the full amount you paid. Your access to the course has ended, but your progress is saved if you ever come back.`
        : `We have declined your refund request for "${input.courseTitle}". You still have full access to the course. If something changes, you can raise a new request.`,
      "",
      "— The Cadence team",
    ].join("\n"),
  };
}

function getRefundForEmail(refundId: number) {
  return db
    .select({
      learnerName: users.name,
      learnerEmail: users.email,
      courseTitle: courses.title,
      amount: purchases.amountPaid,
    })
    .from(refunds)
    .innerJoin(purchases, eq(refunds.purchaseId, purchases.id))
    .innerJoin(users, eq(purchases.userId, users.id))
    .innerJoin(courses, eq(purchases.courseId, courses.id))
    .where(eq(refunds.id, refundId))
    .get();
}

export function meta() {
  return [
    { title: "Refund Requests — Cadence" },
    { name: "description", content: "Approve or decline refund requests" },
  ];
}

export async function loader({ request }: Route.LoaderArgs) {
  await requireAdmin(request);

  const requested = new URL(request.url).searchParams.get("status");
  const status =
    STATUS_FILTERS.find((filter) => filter.value === requested)?.value ??
    RefundStatus.Open;

  return { status, requests: listRefundRequests(db, { status }) };
}

export async function action({ request }: Route.ActionArgs) {
  const admin = await requireAdmin(request);

  const parsed = parseFormData(await request.formData(), decisionSchema);
  if (!parsed.success) {
    return data({ error: "Invalid input." }, { status: 400 });
  }

  const { refundId, decision } = parsed.data;
  const result = decideRefundRequest(db, {
    refundId,
    deciderId: admin.id,
    decision,
  });

  if (!result.ok) {
    return data({ error: result.error }, { status: result.status });
  }

  const details = getRefundForEmail(refundId);
  if (details) {
    console.log("[email]", buildRefundDecisionEmail({ ...details, decision }));
  }

  return {
    success: true,
    message:
      decision === "approve"
        ? "Refund request approved. The learner's access has been revoked."
        : "Refund request declined.",
  };
}

function formatHours(seconds: number) {
  return `${(seconds / 3600).toFixed(1)}h`;
}

function formatDay(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function Figure({ value, warn }: { value: string; warn: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1",
        warn && "font-medium text-amber-600 dark:text-amber-400"
      )}
    >
      {warn && <AlertTriangle className="size-3.5" />}
      {value}
    </span>
  );
}

type RefundRequestRow = Route.ComponentProps["loaderData"]["requests"][number];

function RefundRequestCard({ request }: { request: RefundRequestRow }) {
  const fetcher = useFetcher<typeof action>();
  const busy = fetcher.state !== "idle";
  const { usage, warnings } = request;

  useEffect(() => {
    if (fetcher.state !== "idle" || !fetcher.data) return;
    if ("success" in fetcher.data) toast.success(fetcher.data.message);
    else if ("error" in fetcher.data) toast.error(fetcher.data.error);
  }, [fetcher.state, fetcher.data]);

  function decide(decision: RefundDecision) {
    fetcher.submit(
      { refundId: String(request.id), decision },
      { method: "post" }
    );
  }

  return (
    <Card>
      <CardContent className="space-y-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="font-semibold">{request.learnerName}</p>
            <p className="text-sm text-muted-foreground">
              {request.learnerEmail}
            </p>
            <p className="mt-1 text-sm">
              {request.courseTitle} · paid {formatPrice(request.amountPaid)}
            </p>
          </div>
          <div className="text-right text-sm text-muted-foreground">
            <p>Requested {formatDay(request.requestedAt)}</p>
            {request.resolvedAt && <p>Decided {formatDay(request.resolvedAt)}</p>}
          </div>
        </div>

        <blockquote className="border-l-2 border-border pl-3 text-sm italic text-muted-foreground">
          {request.reason}
        </blockquote>

        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-xs uppercase text-muted-foreground">
              Lessons completed
            </dt>
            <dd>
              <Figure
                value={`${usage.completedPercent}%`}
                warn={warnings.overCompletionLimit}
              />
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase text-muted-foreground">
              Video watched
            </dt>
            <dd>
              <Figure
                value={formatHours(usage.secondsWatched)}
                warn={warnings.overWatchLimit}
              />
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase text-muted-foreground">
              Days since purchase
            </dt>
            <dd>
              <Figure
                value={String(usage.daysSincePurchase)}
                warn={warnings.pastWindow}
              />
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase text-muted-foreground">
              Team seats
            </dt>
            <dd>
              <Figure
                value={warnings.claimedSeat ? "Seat claimed" : "None claimed"}
                warn={warnings.claimedSeat}
              />
            </dd>
          </div>
        </dl>

        {warnings.progressSinceRequest && (
          <p className="flex items-center gap-1.5 text-sm text-amber-600 dark:text-amber-400">
            <AlertTriangle className="size-4" />
            The learner kept using the course after asking for a refund.
          </p>
        )}

        {request.status === RefundStatus.Open ? (
          <div className="flex gap-2">
            <Button size="sm" disabled={busy} onClick={() => decide("approve")}>
              Approve
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => decide("decline")}
            >
              Decline
            </Button>
          </div>
        ) : (
          <p className="text-sm font-medium capitalize">
            {request.status}
            {request.amountRefunded !== null &&
              ` · refunded ${formatPrice(request.amountRefunded)}`}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

export default function AdminRefunds({ loaderData }: Route.ComponentProps) {
  const { status, requests } = loaderData;

  return (
    <div className="mx-auto max-w-5xl p-6 lg:p-8">
      <nav className="mb-6 text-sm text-muted-foreground">
        <Link to="/" className="hover:text-foreground">
          Home
        </Link>
        <span className="mx-2">/</span>
        <span className="text-foreground">Refund Requests</span>
      </nav>

      <div className="mb-6">
        <h1 className="text-3xl font-bold">Refund Requests</h1>
        <p className="mt-1 text-muted-foreground">
          Warnings flag requests past a limit: {REFUND_WINDOW_DAYS} days since
          purchase, {REFUND_WATCH_LIMIT_SECONDS / 3600}h of video, or{" "}
          {REFUND_COMPLETION_LIMIT * 100}% of lessons. They never block a
          decision.
        </p>
      </div>

      <div className="mb-6 flex gap-2">
        {STATUS_FILTERS.map((filter) => (
          <Link key={filter.value} to={`?status=${filter.value}`}>
            <Button
              size="sm"
              variant={filter.value === status ? "default" : "outline"}
            >
              {filter.label}
            </Button>
          </Link>
        ))}
      </div>

      {requests.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center">
            <ReceiptText className="mx-auto mb-3 size-8 text-muted-foreground/50" />
            <p className="text-muted-foreground">
              No {status} refund requests.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {requests.map((request) => (
            <RefundRequestCard key={request.id} request={request} />
          ))}
        </div>
      )}
    </div>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  let title = "Something went wrong";
  let message = "An unexpected error occurred while loading refund requests.";

  if (isRouteErrorResponse(error)) {
    if (error.status === 401) {
      title = "Sign in required";
      message =
        typeof error.data === "string"
          ? error.data
          : "Please select a user from the DevUI panel.";
    } else if (error.status === 403) {
      title = "Access denied";
      message =
        typeof error.data === "string"
          ? error.data
          : "Only admins can access this page.";
    } else {
      title = `Error ${error.status}`;
      message = typeof error.data === "string" ? error.data : error.statusText;
    }
  }

  return (
    <div className="flex min-h-[50vh] items-center justify-center p-6">
      <div className="text-center">
        <AlertTriangle className="mx-auto mb-4 size-12 text-muted-foreground" />
        <h1 className="mb-2 text-2xl font-bold">{title}</h1>
        <p className="mb-6 text-muted-foreground">{message}</p>
        <Link to="/">
          <Button>Go Home</Button>
        </Link>
      </div>
    </div>
  );
}
