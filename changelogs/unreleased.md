# Unreleased

- Production startup evaluates bootstrap providers once and uses that configuration
  to select single-process or Cluster mode. Required provider errors and invalid
  configuration stop startup before port conflict handling. Cluster Workers reuse
  the Master’s patch.
- Programmatic `bootstrap()` reports the automatically selected `next` port in the
  application config and server handle without writing back to the host process’s
  `VEXT_PORT`.
- Successful route loading emits `routes:ready` even when the routes directory is
  missing or empty, so Dev reloads can rebuild hook-registered routes after the
  last file route is removed.

The static Models Docs sources and dependency security updates are recorded
in [the v2.2.0 release notes](./v2.2.0.md).
The preceding Jobs and MCP release is covered in
[the v2.1.0 release notes](./v2.1.0.md).

The stable `2.0.0` major release was published on 2026-09-08. Its user-visible
changes, migration checklist, release qualification, and compatibility notes
are recorded in `changelogs/v2.0.0.md` and summarized in the root
`CHANGELOG.md`.

The published `1.0.2` runtime-contract, documentation, benchmark, and dependency
work remains recorded in `changelogs/v1.0.2.md`; the original schema-dsl v3 and
MonSQLize migration remains recorded in `changelogs/v1.0.0.md`.
