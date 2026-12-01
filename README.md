# Dentax

Dentax helps UK dental practices track stock by batch and surgery, record what staff use, and decide what to order. Check what you can move between rooms, what is due from a supplier, and what is close to expiry before buying more.

Open the [live site](https://thedentax.vercel.app), try the [sample practice](https://thedentax.vercel.app/demo), or [sign in](https://thedentax.vercel.app/login) with an existing practice account. Sample records stay in the browser.

## Quick start

Use Node.js 24 and npm. Run these commands from the repository root:

```sh
npm ci
npm run dev:web
```

Open [localhost:5173](http://localhost:5173) and select **Explore demo**. Try recording a small amount of a material in Surgery 1, then check the balance under **Stock**. The sample practice works without a database or an account.

To run the built site and API from one server:

```sh
npm run build
npm run dev:server
```

Open [localhost:8787](http://localhost:8787). For live practice accounts, first copy [`.env.example`](.env.example) to `.env.local`, set the PostgreSQL connection and MFA key, and run `npm run migrate:inventory`. Start the server after migration. The older shared-device workflow uses its own SQLite file and practice code.

## Verification

```sh
npm run format:check
npm run typecheck
npm test
npm run build
```

For database and browser checks, install Playwright browsers with `npx playwright install chromium firefox webkit`. Keep `npm run dev:web` running in a separate terminal, then run:

```sh
npm run test:acceptance
npm run test:browsers
```

The acceptance suite starts a disposable PostgreSQL cluster and uses a local test mailbox. It checks sign-in for all four roles, partial receipts, fractional stock movements, offline replay and restore. The browser suite checks navigation, responsive layouts, accessibility rules and report downloads.

## Architecture

```mermaid
flowchart LR
    Staff[Staff browser] --> Web[Responsive web app]
    Web --> API[Node or Vercel API]
    API --> Ledger[(PostgreSQL stock ledger)]
    API --> Shared[(SQLite for shared-device installs)]
    Web --> Demo[Browser sample practice]
```

| Path                 | Purpose                                                    |
| -------------------- | ---------------------------------------------------------- |
| `apps/web`           | Public site, shared-device screens and camera fallback     |
| `apps/server`        | HTTP server and Vercel API bundle                          |
| `packages/domain`    | Inventory, purchasing, permissions and tax rules           |
| `packages/inventory` | Practice workspace, PostgreSQL ledger, reports and exports |
| `scripts`            | Build, migration rehearsal and acceptance checks           |

## Deployment

Deploy the repository root to Vercel with Node.js 24 and the settings in [`vercel.json`](vercel.json). Set the production variables documented in [`.env.example`](.env.example) and run the migration against the target database before opening access. Email invitations and stock alerts require a verified sender. Public signup requires email and billing configuration.

See the [staff guide](packages/inventory/README.md) for daily practice workflows and the [operations guide](packages/inventory/RELEASE.md) for deployment, backups and recovery.

## Contributing

Read the [contribution guide](CONTRIBUTING.md) before submitting a change. Use [Support](SUPPORT.md) for general questions and the [security policy](SECURITY.md) for private vulnerability reports.

## Licence

Dentax is released under the [MIT Licence](LICENSE).
