## 1. Persist and authorize
- [x] 1.1 Implement server-owned accounts, sessions and atomic version-checked storage for local SQLite and hosted D1.
- [x] 1.2 Implement browser account separation, synchronization, offline retry and opt-in import.

## 2. Verify and release
- [x] 2.1 Verify isolation, conflicts, idempotence, deletions and persistence with automated tests.
- [x] 2.2 Check the actual browser flow across two independent sessions and document its evidence.
- [x] 2.3 Publish setup instructions, the architecture diagram, the verified default branch and the existing Site. See the [release checks](../../../docs/verification/account-sync-2026-12-01/README.md#原网址发布验收).

## 3. Independent classroom address and email sign-in
- [x] 3.1 Enable email/password registration and login with legacy username compatibility and a configured HTTPS origin.
- [x] 3.2 Prepare a Docker entry point for free CPU, private snapshots and a deployment guide. The live platform and assigned URL are checked in 3.4.
- [x] 3.3 Verify registration, two independent sessions, isolation, reopening and the real browser login form ([browser results](../../../docs/verification/email-login-2026-12-01/browser-results.json)).
- [x] 3.4 Publish the independent free URL and verify the public application and account sync from the intended network. Two isolated browser sessions used the full-screen sharing page on the publisher's direct connection. See the [live acceptance record](../../../docs/verification/modelscope-release-2026-12-01/README.md).
