# Refund eligibility limits are advisory on the admin screen

The refund window, watch limit, completion limit and claimed-seat rule decide what a **learner** is offered and can ask for. On the admin screen they only raise warnings and never block a decision: the admin's judgement is final, and can be generous (e.g. a goodwill refund past the window) or strict. The screen also warns when a learner used the course after raising the request, since they keep Access while it's Open (see ADR-0001).

## Consequences

Don't "fix" the admin screen by disabling Approve when a limit is crossed. Enforcement belongs in the learner's request flow, through `checkRefundEligibility`, which both the course page's offer and the request action use. The admin screen computes its warnings from the same usage figures.
