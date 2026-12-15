import type { Metadata } from 'next';
import Link from 'next/link';
import { LEGAL_DOCUMENTS } from '@/data/legalDocuments';

export const metadata: Metadata = {
  title: 'プライバシーポリシー・外部送信について | コマナビ (KomaNavi)',
  description: 'コマナビのプライバシーポリシー、電気通信事業法に基づく外部送信規律、個人情報保護法第28条に基づく国外移転・保存期間のご案内です。',
};

export default function PrivacyPage() {
  const doc = LEGAL_DOCUMENTS.privacy;
  return (
    <main className="min-h-screen bg-[var(--kn-bg)] text-[var(--kn-text-primary)] px-4 py-8">
      <div className="max-w-2xl mx-auto space-y-5">
        <header className="bg-[var(--kn-surface)] rounded-[20px] p-6 space-y-2">
          <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--kn-text-secondary)]">
            <Link href="/" className="font-bold text-[var(--kn-text-primary)] hover:underline">
              ← コマナビへ戻る
            </Link>
            <span>{doc.updatedAt}</span>
          </div>
          <h1 className="text-[22px] font-bold tracking-tight">{doc.title}</h1>
          <p className="text-[13px] leading-relaxed text-[var(--kn-text-secondary)]">{doc.summary}</p>
        </header>

        <article className="bg-[var(--kn-surface)] rounded-[20px] p-6 space-y-6">
          {doc.sections.map((section) => (
            <section key={section.heading} className="space-y-2">
              <h2 className="text-[15px] font-bold text-[var(--kn-text-primary)]">{section.heading}</h2>
              <p className="text-[13.5px] leading-[1.8] text-[var(--kn-text-secondary)] whitespace-pre-line">
                {section.body}
              </p>
            </section>
          ))}
        </article>

        <footer className="bg-[var(--kn-surface)] rounded-[20px] p-5 flex flex-wrap items-center justify-between gap-3 text-[12px] text-[var(--kn-text-secondary)]">
          <div className="flex items-center gap-4 font-semibold">
            <Link href="/terms" className="text-[var(--kn-text-primary)] hover:underline">
              利用規約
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
