// Hand-checked background for the 2026 runners, keyed by CoinGecko id. Only what more than one
// source agrees on goes in; where sources disagree, the line says so. Every entry lists its sources.
export interface Lore { lore: string; sources: [label: string, url: string][] }

export const RUNNER_LORE: Record<string, Lore> = {
  moonbirds: {
    lore: "The token of Moonbirds, one of the best-known Ethereum NFT collections, launched on Solana on 28 Jan 2026 with a 1B supply and 65% set aside for the community. NFT holders claim it over 24 months. The Moonbirds NFT floor fell about 40% the day the tokenomics came out.",
    sources: [["Decrypt", "https://decrypt.co/342727/moonbirds-token-birb-take-flight-solana-nft-comeback-continues"], ["The Defiant", "https://thedefiant.io/news/nfts-and-web3/moonbirds-debuts-birb-token-tge"]],
  },
  "the-black-bull": {
    lore: "A Pump.fun coin named after the trader Ansem, launched in mid-June 2026. Its valuation briefly crossed $120M fully diluted on reported numbers; the higher figure here comes from CoinGecko's all-time-high price times the full 1B supply. Bitquery's on-chain study says much of the supply was moved before public trading opened on 22 June.",
    sources: [["Crypto Briefing", "https://cryptobriefing.com/solana-token-launches-ansem-memecoin/"], ["Bitquery", "https://bitquery.io/investigations/ansem-black-bull-370x-investigation"]],
  },
  "anonymous-cat": {
    lore: "Launched on the StonkFun launchpad around the end of August 2026. A 3% fee on every transfer is converted to Zcash (ZEC) and paid out to holders with at least $20 of ZCAT. No public team.",
    sources: [["CoinMarketCap", "https://coinmarketcap.com/cmc-ai/anonymous-cat/what-is/"], ["Phantom", "https://phantom.com/tokens/solana/HcRLc9VDgjLeK154xDawfb1dmVJ98DoSqcwTHGqiDeJR"]],
  },
  "nietzschean-penguin": {
    lore: "Launched on 16 Jan 2026. It went from a market cap of about $387k to well over $100M within days after traders tied it to a viral White House post on 24 January. Days later Solana co-founder Anatoly Yakovenko switched his profile picture to a penguin.",
    sources: [["Cointelegraph", "https://cointelegraph.com/news/penguin-memecoin-surge-564-white-house"], ["ForkLog", "https://forklog.com/en/?p=93520"]],
  },
  war: {
    lore: "A fair launch on bonk.fun on 21 Jan 2026: no presale, no team allocation, a fixed 1B supply, built around geopolitical news. In early March the community moved it to a new Pump.fun token, which is why this original is now marked [OLD]. One report found a single holder controlling about 31% of the supply.",
    sources: [["CCN", "https://www.ccn.com/analysis/crypto/solana-memecoin-war-crypto-explodes-us-iran-pump-fun-migration/"], ["IBTimes", "https://www.ibtimes.co.uk/war-crypto-explodes-53000-only-coin-pumping-while-market-crashes-1778183"]],
  },
  "unicorn-3-2": {
    lore: "A community memecoin that started in the Cosmos ecosystem and moved to Solana through a Pump.fun launch, with older holders claiming their tokens in a manual migration. It was airdropped to more than 600 crypto communities.",
    sources: [["CoinGecko", "https://www.coingecko.com/en/coins/unicorn-3"], ["Phantom", "https://phantom.com/tokens/solana/UWUy7J86LUiBv5SjAUZ53LMGhtnqvbQ7QNSSkyupump"]],
  },
  dessa: {
    lore: "A Pump.fun coin from 26 Oct 2026 named after Block's Dessa voice AI. It is not made by Block, and Block hasn't endorsed it.",
    sources: [["Bitrue", "https://www.bitrue.com/blog/is-dessa-coin-linked-to-jack-dorsey"], ["Solana Compass", "https://solanacompass.com/tokens/npz2FhoufQ7pKqhGpaipYWacrAkidyW2yDpVWSvpump"]],
  },
  "super-inu-2": {
    lore: "A StonkFun launch from late September 2026, a joke on renaming artificial intelligence to \"Super Intelligence\". DropsTab reports the developer sold about 32% of the supply in early October.",
    sources: [["Bitrue", "https://www.bitrue.com/blog/why-is-super-inu-price-rising"], ["DropsTab", "https://dropstab.com/coins/super-inu-sol"]],
  },
};
