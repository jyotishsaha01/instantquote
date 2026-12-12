import type { Metadata } from "next";
import { CustomerQuotationPage } from "../../src/features/customer-quotation-page";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Quotation", robots: { index: false, follow: false } };

export default function Page() {
  return <CustomerQuotationPage />;
}
