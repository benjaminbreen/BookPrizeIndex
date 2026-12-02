import Link from "next/link";
import { DonationRecorder } from "@/components/donation-recorder";
import { TextPageShell, TextPageTitle } from "@/components/text-page";
import { pageMetadata } from "@/lib/site-metadata";

export const metadata = {
  ...pageMetadata({
    title: "Thank you / The Book Prize Index",
    description: "Thank you for supporting The Book Prize Index.",
    canonical: "/thanks",
  }),
  robots: { index: false, follow: false },
};

/** Stripe sends donors here after payment. Visiting it stops the donation card in this browser. */
export default function ThanksPage() {
  return (
    <TextPageShell label="Thank you" navItems={[]}>
      <DonationRecorder />
      <TextPageTitle>Thank you.</TextPageTitle>
      <div className="mt-8 space-y-5 border-t hairline pt-5 text-lg leading-9 muted">
        <p>
          Your donation helps keep The Book Prize Index free and up to date. You won&rsquo;t be asked to donate again
          in this browser.
        </p>
        <p>
          <Link className="border-b hairline text-[var(--ink)] transition hover:text-[var(--accent)]" href="/">
            Back to the index
          </Link>
        </p>
      </div>
    </TextPageShell>
  );
}
