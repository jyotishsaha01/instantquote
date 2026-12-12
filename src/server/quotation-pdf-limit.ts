import "server-only";

function localWindowLimit(actorLimit = 12, totalLimit = 60, concurrentLimit = 4) {
  const windowSeconds = 60;
  let minute = -1;
  let renders = 0;
  let active = 0;
  const actorRenders = new Map<string, number>();

  return function reserve(actorId: string) {
    const seconds = Math.floor(Date.now() / 1000);
    const currentMinute = Math.floor(seconds / windowSeconds);
    if (currentMinute !== minute) {
      minute = currentMinute;
      renders = 0;
      actorRenders.clear();
    }
    const used = actorRenders.get(actorId) ?? 0;
    if (used >= actorLimit || renders >= totalLimit) return { retryAfter: windowSeconds - seconds % windowSeconds };
    if (active >= concurrentLimit) return { retryAfter: 1 };
    active++;
    renders++;
    actorRenders.set(actorId, used + 1);
    return { release: () => { active--; } };
  };
}

export const reserveQuotationPdf = localWindowLimit();
export const reserveQuotationPreview = localWindowLimit();
export const reserveQuotationDocumentPreview = localWindowLimit(30, 120);

export const reservePricingStudio = localWindowLimit(30, 120);

export const reserveQuotationAcceptance = localWindowLimit(30, 600, 32);

export const reserveBookingRequest = localWindowLimit(30, 600, 32);
