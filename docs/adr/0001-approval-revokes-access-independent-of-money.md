# Approving a Refund Request revokes Access immediately, independent of the money

Access is revoked at the moment an admin approves a Refund Request. It does not wait for the Refund to become an Issued Refund, and a Failed Refund does not give Access back. We tie Access to the team's decision rather than to the money because the money flow (Pending, Issued, Failed Refund) isn't built yet; tying Access to it would leave approved learners with Access indefinitely. It also keeps the decision final in one place. While a Refund Request is Open the learner keeps full Access: taking it away on request would punish learners whose request is then declined, and the admin can see any use made in the meantime.

## Considered Options

- **Revoke when the Refund is issued**: rejected. The money is out of scope and has no states in the schema yet.
- **Revoke after a grace period**: rejected. It needs scheduled work and gives little back.
- **Revoke as soon as the request is raised**: rejected. A Declined Refund Request would then have to restore Access.

## Consequences

When the money flow is built, a Failed Refund must be fixed by retrying the payment, not by restoring Access. The Refund Request stays Approved (see `GLOSSARY.md`).
