# Dentax operations

## Deployment

1. Configure the target PostgreSQL connection, canonical HTTPS origin and MFA encryption key. See the [environment example](../../.env.example) for these and the optional email and billing variables.
2. Back up the database before running `npm run migrate:inventory`. Run the [verification checks](../../README.md#verification) against a disposable database.
3. Deploy the tested commit. Check the public site, sign-in, a bookmarked workspace link and a private API response from a signed-out browser.
4. In an isolated practice, check an order from approval through a partial delivery. Record chairside use, inspect the balance and download a report.
5. Verify email and billing only when configured. Vercel calls the stock-alert endpoint daily at 07:00 UTC. Public registration stays closed until the required email and billing configuration is present.

The hosted configuration runs Vercel functions in London. Put the PostgreSQL database and its backups in the agreed region before admitting practices. Use a separate database for preview deployments.

## Configuration checks

Run `node --env-file-if-exists=.env.local scripts/hosting-readiness.mjs` with access to the target environment. The script reports which integrations are configured and inspects the database in a read-only transaction. Manage provider keys and the MFA encryption key outside the repository.

## Backups and recovery

Enable your PostgreSQL provider’s automated backups and point-in-time recovery. Periodically restore into an isolated database, revoke restored session tokens and reconcile ledger balances by practice, material, batch and location. Keep recovery evidence and the encryption key available to authorised operators.

Keep the previous working deployment for application rollback. Check migration compatibility before rolling back while retaining the live database. If data recovery is needed, restore into a separate database first and reconcile before switching traffic.

Self-hosted shared-device installs also need a backup of their SQLite database and a persistent volume for that file.
