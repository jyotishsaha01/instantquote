export async function saveQuotationPdf(response: Response, filename: string) {
  if (!response.ok) {
    const problem = await response.json().catch(() => null);
    throw new Error(problem?.error ?? "The PDF could not be downloaded. Try again.");
  }
  if (response.headers.get("content-type") !== "application/pdf") throw new Error("The PDF could not be downloaded. Reload and try again.");
  const href = URL.createObjectURL(await response.blob());
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(href), 1000);
}
