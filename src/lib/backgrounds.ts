// Photos behind "The bottom line" (PnL) card and its share image, picked by trader type.
// Every photo is free to use with credit (Creative Commons or public domain, from Wikimedia Commons);
// the credit line is shown on the card and the share image, as the licences ask.
// To add one: put the image in public/backgrounds/ (about 1400px wide) and add an entry below.
export interface Background { src: string; credit: string; href: string }

const commons = (file: string) => `https://commons.wikimedia.org/wiki/File:${file}`;

const DRAKE: Background = { src: "/backgrounds/profit-printer-drake.jpg", credit: "Drake · The Come Up Show, CC BY 2.0", href: commons("Drake_Summer_Sixteen_Tour_(cropped).jpg") };
const RIHANNA: Background = { src: "/backgrounds/diamond-hands-rihanna.jpg", credit: "Rihanna · Paweł7, CC BY-SA 4.0", href: commons("Rihanna.png") };
const EMINEM: Background = { src: "/backgrounds/launch-sniper-eminem.jpg", credit: "Eminem · DoD News, public domain", href: commons("141111-D-DB155-045_(15207800873).jpg") };
const KHALED: Background = { src: "/backgrounds/volume-farmer-dj-khaled.jpg", credit: "DJ Khaled · MTV UK, CC BY 3.0", href: commons("DJ_Khaled_at_2018_MTV_VMAs.jpg") };
const SINATRA: Background = {
  src: "/backgrounds/swing-trader-frank-sinatra.jpg", credit: "Frank Sinatra · White House Photo Office, public domain",
  href: commons("Frank_Sinatra_Singing_at_State_Dinner_for_President_Pertini_of_Italy_in_East_Room_with_Perry_Como_-_DPLA_-_e5cbbfc4b1eaef30e1833fe5ae435c0e.jpg"),
};
const BEYONCE: Background = { src: "/backgrounds/rug-survivor-beyonce.jpg", credit: "Beyoncé · gillyberlin, CC BY 2.0", href: commons("Beyonce_Berlin.jpg") };
const CROWD: Background = { src: "/backgrounds/crowd.jpg", credit: "Beach Please 2022 · PinkBeachPlanet, CC BY-SA 4.0", href: commons("Beach-Please-2022-crowd-stage-lights-night-performance.jpg") };

// Artists only on upbeat types ("Survivor", "Diamonds"...); a real face never sits on a mocking label.
export const PNL_BACKGROUNDS: Partial<Record<string, Background>> = {
  "Profit Printer": DRAKE,
  "Diamond Hands": RIHANNA,
  "Launch Sniper": EMINEM,
  "Volume Farmer": KHALED,
  "Swing Trader": SINATRA,
  "Rug Survivor": BEYONCE,
};

/** Every other trader type gets the crowd. */
export const DEFAULT_PNL_BACKGROUND: Background | null = CROWD;

export const pnlBackground = (archetypeTitle: string): Background | null =>
  PNL_BACKGROUNDS[archetypeTitle] ?? DEFAULT_PNL_BACKGROUND;
