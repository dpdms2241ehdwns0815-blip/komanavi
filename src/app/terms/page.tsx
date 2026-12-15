import type { Metadata } from 'next';
import Link from 'next/link';
import { LEGAL_DOCUMENTS } from '@/data/legalDocuments';

export const metadata: Metadata = {
  title: '利用規約・安全ガイドライン | コマナビ (KomaNavi)',
  description: 'コマナビの利用規約、コミュニティ安全ガイドライン、著作権・商標ガイドライン、特定商取引法に基づく表記のご案内です。',
};

export default function TermsPage() {
  const docs = [LEGAL_DOCUMENTS.terms, LEGAL_DOCUMENTS.safety, LEGAL_DOCUMENTS.copyright, LEGAL_DOCUMENTS.tokushoho];
  return (
    <main className="min-h-screen bg-[var(--kn-bg)] text-[var(--kn-text-primary)] px-4 py-8">
      <div className="max-w-2xl mx-auto space-y-5">
        <header className="bg-[var(--kn-surface)] rounded-[20px] p-6 space-y-2">
          <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--kn-text-secondary)]">
            <Link href="/" className="font-bold text-[var(--kn-text-primary)] hover:underline">
              ← コマナビへ戻る
            </Link>
            <span>{LEGAL_DOCUMENTS.terms.updatedAt}</span>
          </div>
          <h1 className="text-[22px] font-bold tracking-tight">{LEGAL_DOCUMENTS.terms.title}</h1>
          <p className="text-[13px] leading-relaxed text-[var(--kn-text-secondary)]">
            {LEGAL_DOCUMENTS.terms.summary}
          </p>
        </header>

        {docs.map((doc) => (
          <article key={doc.id} className="bg-[var(--kn-surface)] rounded-[20px] p-6 space-y-5">
            <div className="flex items-baseline justify-between gap-2 border-b border-[var(--kn-border-subtle)] pb-3">
              <h2 className="text-[17px] font-bold text-[var(--kn-text-primary)]">{doc.title}</h2>
              <span className="text-[11px] text-[var(--kn-text-muted)] shrink-0">{doc.updatedAt}</span>
            </div>
            {doc.sections.map((section) => (
              <section key={section.heading} className="space-y-1.5">
                <h3 className="text-[14.5px] font-bold text-[var(--kn-text-primary)]">{section.heading}</h3>
                <p className="text-[13.5px] leading-[1.8] text-[var(--kn-text-secondary)] whitespace-pre-line">
                  {section.body}
                </p>
              </section>
            ))}
          </article>
        ))}

        <footer className="bg-[var(--kn-surface)] rounded-[20px] p-5 flex flex-wrap items-center justify-between gap-3 text-[12px] text-[var(--kn-text-secondary)]">
          <div className="flex items-center gap-4 font-semibold">
            <Link href="/privacy" className="text-[var(--kn-text-primary)] hover:underline">
              プライバシーポリシー
            </Link>
            <Link href="/delete-account" className="text-[var(--kn-text-primary)] hover:underline">
              アカウント削除案内
            </Link>
          </div>
          <span>お問い合わせ: support@komanavi.app</span>
        </footer>
      </div>
    </main>
  );
}
