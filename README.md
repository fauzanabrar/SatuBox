This is a [Next.js](https://nextjs.org/) project bootstrapped with [`create-next-app`](https://github.com/vercel/next.js/tree/canary/packages/create-next-app).

## Deployment / Installation

See **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)** for the full install, database
migration, and environment-variable setup — or **[docs/DEPLOY_COOLIFY.md](docs/DEPLOY_COOLIFY.md)**
for a step-by-step self-hosted deploy on **Coolify**. Architecture and API references:
[docs/CODEBASE_GUIDE.md](docs/CODEBASE_GUIDE.md),
[docs/OBJECT_STORAGE_API.md](docs/OBJECT_STORAGE_API.md),
[docs/REALTIME_AND_RLS.md](docs/REALTIME_AND_RLS.md).

## Template customization

This project is organized as a reusable template. Update the following files first:

- `lib/config/site.ts` for brand name, support contacts, locale, and currency.
- `lib/config/marketing.ts` for hero copy, preview cards, highlights, and CTAs.
- `lib/billing/plans.ts` for pricing tiers and storage limits.
- `app/terms/page.tsx`, `app/privacy/page.tsx`, and `app/refund-policy/page.tsx` for legal copy.

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/basic-features/font-optimization) to automatically optimize and load Inter, a custom Google Font.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js/) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/deployment) for more details.
