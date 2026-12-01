import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CoinRoll } from "@/components/CoinRoll";
import { ExtraPage } from "@/components/ExtraPage";
import { getJob, loadCoins } from "@/lib/store";
import { siteUrl } from "@/lib/site";

export const metadata: Metadata = { title: "Your coins · Wrapped Onchain", robots: { index: false } };

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense fallback={<div className="min-h-[100dvh] bg-ink-1 p-8 text-fg-2">Loading your coins…</div>}><CoinsPage params={params} /></Suspense>;
}

async function CoinsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const job = await getJob(id);
  if (!job?.stats || job.status !== "done") notFound();
  const coins = await loadCoins(job);
  const url = `${siteUrl()}/w/${id}/coins`;
  return <ExtraPage id={id} title="Every coin in your story." sub="A searchable record of the tokens this Wrapped counted, with contract links and estimated results."
    shareText="Here are the coins in my Wrapped Onchain." shareUrl={url}>
    {coins ? <CoinRoll coins={coins} /> : <p className="rounded-2xl border border-line bg-ink-2 p-6 text-sm text-fg-2">This older Wrapped predates the coin roll call. Run the wallet again to build the list.</p>}
  </ExtraPage>;
}
