import type { Metadata } from 'next';
import Link from 'next/link';

const CANONICAL_URL = 'https://docunexa.pro.et/guides/unlock-pdf-with-password';

export const metadata: Metadata = {
  title: 'How to Remove a PDF Password and Save an Unlocked PDF',
  description:
    'Learn how to remove password protection from a PDF when you know the correct password. Create an unencrypted PDF copy in your browser and understand the limits.',
  alternates: { canonical: CANONICAL_URL },
  openGraph: {
    title: 'How to Remove a PDF Password and Save an Unlocked PDF',
    description:
      'A practical guide to decrypting a PDF with its valid document password, downloading an unencrypted copy, and understanding what an unlock tool cannot do.',
    url: CANONICAL_URL,
    type: 'article',
    siteName: 'DocuNexa',
  },
  twitter: {
    card: 'summary',
    title: 'Remove a PDF Password — DocuNexa',
    description:
      'Unlock a PDF when you know its correct password and save an unencrypted copy in your browser.',
  },
};

const steps = [
  {
    name: 'Confirm that you are authorized and have the password',
    text: 'Use this workflow only for a PDF you own or are authorized to access, and for which you have the correct document password. DocuNexa does not recover, guess, brute-force, or crack unknown passwords.',
  },
  {
    name: 'Open the Unlock PDF tool',
    text: 'Open DocuNexa Unlock PDF and select the password-protected PDF from your device. The tool validates the PDF input before enabling a password attempt.',
  },
  {
    name: 'Enter the correct document password',
    text: 'Type the password that opens the PDF. Check spelling and capitalization. An incorrect password or an unsupported encryption structure will prevent the file from being unlocked.',
  },
  {
    name: 'Run the unlock operation and verify the result',
    text: 'Choose Unlock PDF. The browser decrypts the document in memory and then checks that the resulting PDF can be opened and has pages.',
  },
  {
    name: 'Download and test the unencrypted PDF copy',
    text: 'Download the unlocked PDF and open it in a PDF reader. Confirm that it opens without asking for the previous password and that the pages you need are present.',
  },
];

const faqItems = [
  {
    question: 'Can I convert an encrypted PDF to an unencrypted PDF?',
    answer:
      'Yes, when you have the correct document password and are authorized to make an unlocked copy. DocuNexa Unlock PDF uses the password you provide to decrypt the file and export a standard PDF. It cannot remove encryption without the required password.',
  },
  {
    question: 'Can I remove a PDF password if I do not know it?',
    answer:
      'No. DocuNexa does not guess, brute-force, or crack unknown PDF passwords. Ask the document owner or sender for the correct password or an authorized unprotected copy.',
  },
  {
    question: 'Does Unlock PDF work with every encrypted PDF?',
    answer:
      'Not necessarily. The file must be a supported PDF and the supplied password must be correct. Some encryption types, malformed files, or unsupported structures may fail verification.',
  },
  {
    question: 'Is the PDF password sent to a DocuNexa server?',
    answer:
      'The Unlock PDF component performs password verification and decryption in browser memory. The password is not sent to a DocuNexa server by that unlock operation. Sign-in, access checks, and daily-usage accounting are separate network services.',
  },
  {
    question: 'What does an unencrypted PDF mean?',
    answer:
      'An unencrypted PDF copy can be opened without the previous document password. This does not mean the file is guaranteed to be safe, free of malware, legally unrestricted, or suitable for sharing. Review the contents and your permission to distribute it before sending the file to anyone.',
  },
  {
    question: 'Why does Unlock PDF say the password is incorrect?',
    answer:
      'Check that you entered the document-opening password exactly as supplied, including capitalization and special characters. If it still fails, the PDF may use an unsupported encryption structure or may be damaged. DocuNexa will not attempt to guess another password.',
  },
];

const structuredData = [
  {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: 'How to Remove a PDF Password and Save an Unlocked PDF',
    description:
      'A guide to decrypting a password-protected PDF with its valid document password and saving an unencrypted copy.',
    mainEntityOfPage: CANONICAL_URL,
    datePublished: '2026-12-20',
    dateModified: '2026-12-20',
    inLanguage: 'en',
    author: {
      '@type': 'Organization',
      name: 'DocuNexa',
      url: 'https://docunexa.pro.et/',
    },
    publisher: {
      '@type': 'Organization',
      name: 'DocuNexa',
      url: 'https://docunexa.pro.et/',
    },
  },
  {
    '@context': 'https://schema.org',
    '@type': 'HowTo',
    name: 'How to remove a PDF password when you know it',
    description:
      'Use the correct password for a PDF you are authorized to access, decrypt it in the browser, and verify the unlocked copy.',
    step: steps.map((step, index) => ({
      '@type': 'HowToStep',
      position: index + 1,
      name: step.name,
      text: step.text,
    })),
    tool: [{ '@type': 'HowToTool', name: 'DocuNexa Unlock PDF' }],
  },
  {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqItems.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: { '@type': 'Answer', text: item.answer },
    })),
  },
];

export default function UnlockPdfGuidePage() {
  return (
    <main className="min-h-screen bg-paper text-ink">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      <article className="mx-auto max-w-4xl space-y-10 px-4 py-12 sm:px-6 lg:px-8">
        <nav aria-label="Breadcrumb" className="text-sm text-muted">
          <Link href="/" className="hover:text-brand hover:underline">Home</Link>
          <span aria-hidden="true"> / </span>
          <Link href="/guides" className="hover:text-brand hover:underline">Guides</Link>
          <span aria-hidden="true"> / </span>
          <span aria-current="page">Unlock a password-protected PDF</span>
        </nav>

        <header className="space-y-4">
          <p className="text-xs font-bold uppercase tracking-wider text-brand">PDF security guide</p>
          <h1 className="text-3xl font-serif font-bold tracking-tight sm:text-5xl">
            How to Remove a PDF Password and Save an Unlocked PDF
          </h1>
          <p className="max-w-3xl text-base leading-relaxed text-muted sm:text-lg">
            When you know the correct document password and are authorized to access the file,
            you can use an unlock tool to create an unencrypted PDF copy. This guide explains the
            steps and the limits: an unlock tool cannot recover or crack a password you do not know.
          </p>
          <Link
            href="/tools/unlock-pdf"
            className="inline-flex items-center rounded-md bg-brand px-5 py-3 text-sm font-semibold text-brand-fg hover:opacity-90"
          >
            Open Unlock PDF
          </Link>
        </header>

        <section className="space-y-4" aria-labelledby="known-password">
          <h2 id="known-password" className="text-2xl font-bold">What you need before unlocking a PDF</h2>
          <p className="leading-relaxed text-muted">
            You need the password that opens the PDF and permission to create an unencrypted copy.
            A password-protected PDF is not the same as a damaged PDF or a scan with no selectable
            text. Unlock PDF decrypts a supported file with the password you enter; it does not
            repair every damaged document or defeat unknown passwords.
          </p>
          <div className="rounded-lg border border-border bg-surface p-5">
            <h3 className="font-semibold">Known password versus unknown password</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              If you know the correct password, use Unlock PDF. If you do not know it, contact the
              document owner or sender and request the password or an authorized unprotected copy.
              DocuNexa does not offer password cracking or brute-force recovery.
            </p>
          </div>
        </section>

        <section className="space-y-4" aria-labelledby="unlock-steps">
          <h2 id="unlock-steps" className="text-2xl font-bold">How to unlock a PDF in your browser</h2>
          <ol className="space-y-4">
            {steps.map((step, index) => (
              <li key={step.name} className="rounded-lg border border-border bg-surface p-5">
                <div className="mb-2 flex items-center gap-3">
                  <span className="flex h-8 w-8 items-center justify-center rounded-md bg-brand/10 text-sm font-bold text-brand">
                    {index + 1}
                  </span>
                  <h3 className="font-semibold">{step.name}</h3>
                </div>
                <p className="text-sm leading-relaxed text-muted">{step.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="space-y-4" aria-labelledby="what-changes">
          <h2 id="what-changes" className="text-2xl font-bold">What changes in the downloaded PDF?</h2>
          <p className="leading-relaxed text-muted">
            The resulting file is an unencrypted PDF copy that should open without the original
            document password when the operation succeeds. Open the downloaded copy in a PDF reader
            and check the page count and important content before relying on it.
          </p>
          <p className="leading-relaxed text-muted">
            The unlock operation performs password verification and decryption in your browser&apos;s
            memory. Account access and daily-usage checks are separate DocuNexa services that may
            require a network connection. Read the <Link href="/privacy-policy" className="font-semibold text-brand hover:underline">Privacy Policy</Link>
            before processing sensitive material.
          </p>
        </section>

        <section className="space-y-4" aria-labelledby="unlock-faq">
          <h2 id="unlock-faq" className="text-2xl font-bold">PDF password and unlocking questions</h2>
          <div className="space-y-3">
            {faqItems.map((item, index) => (
              <details
                key={item.question}
                open={index === 0}
                className="rounded-lg border border-border bg-surface p-5"
              >
                <summary className="cursor-pointer font-semibold">{item.question}</summary>
                <p className="mt-3 text-sm leading-relaxed text-muted">{item.answer}</p>
              </details>
            ))}
          </div>
        </section>

        <footer className="border-t border-border pt-6 text-sm text-muted">
          <p>
            Ready to create an unencrypted copy using a password you already know?{' '}
            <Link href="/tools/unlock-pdf" className="font-semibold text-brand hover:underline">
              Open DocuNexa Unlock PDF
            </Link>.
          </p>
        </footer>
      </article>
    </main>
  );
}
