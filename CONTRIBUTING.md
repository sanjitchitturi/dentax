# Contributing

Follow the [setup instructions](README.md) and check existing issues before opening one. Keep each change focused and describe how it affects someone using or maintaining Dentax.

## Checks

Run these commands from the repository root:

```sh
npm run format:check
npm run typecheck
npm test
npm run build
```

Changes to authentication, stock movements or deployment should also pass the [database and browser checks](README.md#verification). In your pull request, list the checks you ran and explain any migration or configuration changes. Include a regression test when it would catch the problem you fixed.

## Reporting a bug

Include the steps to reproduce it, what you expected and what happened. Add the browser, device and Dentax version if they matter. Use sample records and remove staff names, account details and credentials from screenshots and logs. Follow the [security policy](SECURITY.md) for vulnerabilities.
