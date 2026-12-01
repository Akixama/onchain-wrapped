// Background art behind "The bottom line" (PnL) card and its share image, picked by trader type.
// To add one: put the image in public/backgrounds/ and map the archetype title to it below.
// Only use images you have the rights to (your own, licensed, or the artist's permission):
// a photo of a real person on a product page needs both the photographer's and the person's OK.
export const PNL_BACKGROUNDS: Partial<Record<string, string>> = {
  // "Profit Printer": "/backgrounds/profit-printer.jpg",
};

/** Used for any trader type without its own image. null = the plain card colours. */
export const DEFAULT_PNL_BACKGROUND: string | null = null;

export const pnlBackground = (archetypeTitle: string): string | null =>
  PNL_BACKGROUNDS[archetypeTitle] ?? DEFAULT_PNL_BACKGROUND;
