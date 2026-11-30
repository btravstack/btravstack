---
"@btravstack/prisma": minor
---

`tenantPinned` rolls back a transaction whose work answers a failure. Breaking
for a work that relied on the commit.

When `work` settles with an `unthrown` `Result` (it returned an `AsyncResult`,
or is an `async` function returning a `Result`), `Ok` commits and an `Err` or
a defect now rolls back every statement the work ran. Until now only a
rejection rolled back, so a use case that wrote a row and then answered `Err`
committed that row.

- **The `Err` comes back untouched and the type is unchanged**:
  `AsyncResult<Result<T, E>, SqlError | Raised<S>>`, the work's `Result` whole
  on the `Ok` channel.
- **A defect in the work's `Result` is now this call's defect**, with the same
  cause. It used to arrive as `Ok` holding a defect.
- **A work answering a plain value, and a work that rejects, behave as
  before.**
- **There is no option to commit on `Err`.** A refusal that must leave
  something written answers `Ok` with the refusal as data, or writes it in a
  transaction of its own.
- **An application that threw inside the callback to force the rollback, and
  caught it outside, can delete that wrapper.**
