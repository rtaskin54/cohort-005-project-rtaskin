# Revoking Access deletes the enrollment and unclaimed seats, and keeps progress

Access is simply "an `enrollments` row exists", and that check is duplicated across several routes. So approval revokes Access by **deleting the enrollment row**, in the same transaction that approves the request, rather than adding a revoked flag that every check would need to learn about. Lesson progress and video watch events live in their own tables and are **kept**, so a learner who buys the course again gets a new enrollment and picks up where they left off. Approval also **deletes the purchase's unredeemed team seats**: otherwise a refunded team purchase would keep granting Access to whoever redeems its codes. Claimed seats are left alone; a purchase with a claimed seat isn't refundable anyway.

## Considered Options

- **A `revokedAt` column on enrollments**: rejected for now. It keeps history, but needs every enrollment check (six copies plus `getAccess`) to change, and a missed one becomes an Access leak.
- **Deleting progress on approval**: rejected. It can't be undone, destroys the evidence behind the decision, and makes buying again worse.
- **Voiding seats with a flag instead of deleting them**: rejected. There is no column for it, and redeem would need to learn a new state.

## Consequences

- The enrollment's `completedAt` is lost on approval. This is acceptable because refunds are for learners who have done little of the course.
- "Was this learner ever enrolled?" can no longer be answered from `enrollments` alone; use `purchases` and `refunds`.
- Anything new that grants Access by inserting an enrollment must also be undone here.
