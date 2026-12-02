This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Elysium Wrapped

The landing form offers Solana and Kinetiq Elysium mainnet (chain ID 99901) as separate lookup options. Elysium accepts 0x wallet addresses and reads history straight from the chain's free public RPC (`https://rpc.elysium.kinetiq.xyz`, override with `ELYSIUM_RPC_URL`): ERC-20 Transfer logs to and from the wallet, native HYPE moves from the wallet's balance before and after each active block, gas from receipts, and current balances via `balanceOf`. [Bitquery](https://docs.bitquery.io/docs/blockchain/elysium/) (`BITQUERY_API_KEY`) is only a backup if the RPC fails.

Elysium swaps are inferred from incoming and outgoing token flows in each transaction. Complex router trades and tokens without reliable USD pricing can produce approximate results. Pump.fun and launch sniping cards remain Solana-only. The chain is part of the lookup key, so the same 0x address on different chains cannot reuse an unrelated result.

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

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
