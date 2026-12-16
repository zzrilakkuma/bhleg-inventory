This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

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

## 環境變數

Supabase 與 AI 相關變數放在 `.env.local`（Vercel 也要設）。奉納推播通知另外需要三個：

| 變數 | 說明 |
| --- | --- |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | VAPID 公鑰（會進到瀏覽器端，改了要重新 build） |
| `VAPID_PRIVATE_KEY` | VAPID 私鑰（只放伺服器，不要外流） |
| `VAPID_SUBJECT` | 聯絡方式，例如 `mailto:bhlegart@gmail.com` |

產生一組金鑰：

```bash
npx web-push generate-vapid-keys
```

三個沒設齊時，推播會略過，奉納登記不受影響。套用 `supabase/fund/017_push_subscriptions.sql` 後，會計到「設定 → 通知」開啟。

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
