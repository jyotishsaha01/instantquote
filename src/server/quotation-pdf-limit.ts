import "server-only";

function quotationRenderLimit() {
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
    if (used >= 12 || renders >= 60) return { retryAfter: windowSeconds - seconds % windowSeconds };
    if (active >= 4) return { retryAfter: 1 };
    active++;
    renders++;
    actorRenders.set(actorId, used + 1);
    return { release: () => { active--; } };
  };
}

export const reserveQuotationPdf = quotationRenderLimit();
export const reserveQuotationPreview = quotationRenderLimit();
