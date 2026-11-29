# InstantQuote

InstantQuote is a multi-tenant quotation and lead-capture application for service businesses. The private GitHub repository is the shared workspace for development.

- [Resource index](resources/README.md) for the v2.2 product knowledge base and historical specifications.
- [Implementation status](docs/STATUS.md) for completed work, verification and the next task.
- [Engineering instructions](AGENTS.md) for the shared execution and Git workflow.

## Run locally

Use Node.js 24 or newer and npm. Run these commands from the repository root.

```sh
npm ci
npm run backend:start
npm run dev
```

Open [InstantQuote](http://127.0.0.1:3014). The backend command starts the existing isolated native Supabase stack on macOS and writes its connection settings to the ignored `.env.local`. It prints the local Mailpit address for verification and reset emails. Run `npm run notifications:worker` in another terminal to deliver saved enquiry notifications to Mailpit. With the backend variables unset, `npm run dev` also supports the browser-only demo at [the demo page](http://127.0.0.1:3014/demo).

### Environment configuration

[.env.example](.env.example) lists the supported variables with empty credential fields. Keep the generated `.env.local` private. `INSTANTQUOTE_ENV` defaults to `local` and restricts the backend to loopback. Local development and a local production build both use this mode. [Next.js environment file conventions](https://nextjs.org/docs/app/guides/environment-variables)

For a separately approved production environment, explicitly set `INSTANTQUOTE_ENV=production` and provide HTTPS origins in `INSTANTQUOTE_APP_ORIGIN` and `SUPABASE_URL`. Provide the matching publishable and server secret keys via the runtime's private environment. Leave `INSTANTQUOTE_MAILPIT_URL` and `INSTANTQUOTE_TEST_DB_URL` unset. Keep privileged credentials out of `NEXT_PUBLIC_*` variables. Production provider setup and deployment require separate approval.

### Verify the foundation

```sh
npm test
npm run typecheck
npm run build
npm run start
```

Stop the development server before `npm run start` because both use port 3014. If a restricted environment blocks Turbopack's local compiler port, use `npm run dev -- --webpack` or `npm run build -- --webpack` as applicable. With the application and isolated backend running, use `npm run test:integration` for the integration suite. For focused verification, use Node's `--test-name-pattern` with the same flags from the script in [package.json](package.json). Use `npm run backend:stop` to stop the native stack.

Run `npm run backend:usage` with `psql` on your path to measure local stored logo bytes and object counts. The command includes historical assets still in the private bucket and reports objects with missing size metadata. [Supabase Storage metadata](https://supabase.com/docs/guides/storage/schema/design)
