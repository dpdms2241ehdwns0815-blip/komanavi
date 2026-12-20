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
      <div className="max-w-2xl mx-auto space-y-4">
        <header className="kn-section-card p-5 sm:p-6 space-y-2">
          <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--kn-text-secondary)]">
            <Link href="/" className="min-h-[36px] inline-flex items-center font-bold text-[var(--kn-link)] hover:underline whitespace-nowrap kn-press">
              ← コマナビへ戻る
            </Link>
            <span className="font-num tabular-nums text-[var(--kn-text-muted)] shrink-0">{LEGAL_DOCUMENTS.terms.updatedAt}</span>
          </div>
          <h1 className="kn-h1 break-words">{LEGAL_DOCUMENTS.terms.title}</h1>
          <p className="text-[13px] leading-relaxed text-[var(--kn-text-secondary)] break-words">
            {LEGAL_DOCUMENTS.terms.summary}
          </p>
        </header>

        {docs.map((doc) => (
          <article key={doc.id} className="kn-section-card p-5 sm:p-6 space-y-5">
            <div className="flex items-baseline justify-between gap-2 border-b border-[var(--kn-border-subtle)] pb-3">
              <h2 className="kn-h2 min-w-0 break-words">{doc.title}</h2>
              <span className="font-num tabular-nums text-[11px] text-[var(--kn-text-muted)] shrink-0">{doc.updatedAt}</span>
            </div>
            {doc.sections.map((section) => (
              <section key={section.heading} className="space-y-1.5">
                <h3 className="text-[15px] font-bold text-[var(--kn-text-primary)] break-words">{section.heading}</h3>
                <p className="text-[14px] leading-[1.8] text-[var(--kn-text-secondary)] whitespace-pre-line break-words">
                  {section.body}
                </p>
              </section>
            ))}
          </article>
        ))}

        <footer className="kn-section-card p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 text-[12px] text-[var(--kn-text-secondary)]">
          <div className="flex flex-wrap items-center gap-4 font-semibold">
            <Link href="/privacy" className="min-h-[36px] inline-flex items-center text-[var(--kn-text-primary)] hover:text-[var(--kn-link)] hover:underline whitespace-nowrap kn-press">
              プライバシーポリシー
            </Link>
            <Link href="/delete-account" className="min-h-[36px] inline-flex items-center text-[var(--kn-text-primary)] hover:text-[var(--kn-link)] hover:underline whitespace-nowrap kn-press">
              アカウント削除案内
            </Link>
          </div>
          <span className="text-[var(--kn-text-muted)] break-all">お問い合わせ: support@komanavi.app</span>
        </footer>
      </div>
    </main>
  );
}
