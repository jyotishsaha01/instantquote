import "server-only";

export type EnquiryNotificationEmail = { id: string; to: string; subject: string; text: string; html?: string; fromName?: string; replyTo?: string; eventId?: string };
export type EnquiryNotificationDelivery = {
  hasDelivered(id: string): Promise<boolean>;
  send(email: EnquiryNotificationEmail): Promise<void>;
};

export function mailpitEnquiryNotificationDelivery(inbox = process.env.INSTANTQUOTE_MAILPIT_URL): EnquiryNotificationDelivery {
  if (!inbox || !/^http:\/\/127\.0\.0\.1:\d+$/.test(inbox)) throw new Error("Configure the isolated Mailpit inbox.");

  async function request(path: string, init?: RequestInit) {
    const response = await fetch(inbox + path, { ...init, redirect: "error", signal: AbortSignal.timeout(3000) });
    if (!response.ok) throw new Error("Mailpit did not accept the request.");
    return response.json();
  }

  return {
    async hasDelivered(id) {
      const query = new URLSearchParams({ query: `message-id:${id}`, limit: "2" });
      const { messages } = await request(`/api/v1/search?${query}`);
      if (!Array.isArray(messages)) throw new Error("Mailpit could not confirm delivery.");
      return messages.some((message) => message?.MessageID === id);
    },
    async send({ id, to, subject, text, html, fromName, replyTo }) {
      const receipt = await request("/api/v1/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          From: { Email: "notifications@instantquote.local", Name: fromName ?? "InstantQuote" },
          To: [{ Email: to }], ...(replyTo && { ReplyTo: [{ Email: replyTo }] }), Subject: subject, Text: text, ...(html && { HTML: html }),
          Headers: { "Message-ID": `<${id}>` },
        }),
      });
      if (typeof receipt?.ID !== "string" || !receipt.ID) throw new Error("Mailpit could not confirm delivery.");
    },
  };
}
