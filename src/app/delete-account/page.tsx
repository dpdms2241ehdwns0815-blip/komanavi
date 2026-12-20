import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'アカウント・データ削除のご案内 | コマナビ (KomaNavi)',
  description: 'コマナビ（KomaNavi）のアカウントおよび関連データの削除手順、破棄対象データ、30日間の不正利用防止ハッシュ保管についてのご案内です。',
};

export default function DeleteAccountPage() {
  return (
    <main className="min-h-screen bg-[var(--kn-bg)] text-[var(--kn-text-primary)] px-4 py-8">
      <div className="max-w-2xl mx-auto space-y-4">
        <header className="kn-section-card p-5 sm:p-6 space-y-2">
          <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--kn-text-secondary)]">
            <Link href="/" className="min-h-[36px] inline-flex items-center font-bold text-[var(--kn-link)] hover:underline whitespace-nowrap kn-press">
              ← コマナビへ戻る
            </Link>
            <span className="font-num tabular-nums text-[var(--kn-text-muted)] shrink-0">2026年12月16日 更新</span>
          </div>
          <h1 className="kn-h1 break-words">アカウント・データ削除のご案内</h1>
          <p className="text-[13px] leading-relaxed text-[var(--kn-text-secondary)] break-words">
            コマナビ（KomaNavi）のアカウントおよび保存データは、アプリ内から即時削除できるほか、メール窓口からも削除をご申請いただけます。
          </p>
        </header>

        <article className="kn-section-card p-5 sm:p-6 space-y-6">
          <section className="space-y-2">
            <h2 className="kn-title font-num tabular-nums">1. アプリ内からの即時削除手順</h2>
            <ol className="list-decimal list-inside space-y-1.5 text-[14px] leading-[1.8] text-[var(--kn-text-secondary)] break-words">
              <li>コマナビアプリにログインし、右上のアイコンから「マイページ」を開きます。</li>
              <li>下部の「アカウント削除（退会）」をタップします。</li>
              <li>確認ダイアログで削除を確定すると、認証アカウント・プロフィール・時間割・端末内キャッシュが即時削除されます。</li>
            </ol>
          </section>

          <section className="space-y-2">
            <h2 className="kn-title font-num tabular-nums">2. アプリにログインできない場合の削除申請</h2>
            <p className="text-[14px] leading-[1.8] text-[var(--kn-text-secondary)] break-words">
              端末の紛失やログイン不可等によりアプリ内操作が行えない場合は、登録済みの大学メールアドレスから{' '}
              <a href="mailto:support@komanavi.app" className="font-bold text-[var(--kn-link)] underline underline-offset-2 break-all">
                support@komanavi.app
              </a>{' '}
              宛に件名「アカウント削除申請」でご連絡ください。本人確認後、速やかに削除処理を実施します。
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="kn-title font-num tabular-nums">3. 削除されるデータと例外保管</h2>
            <ul className="list-disc list-inside space-y-1.5 text-[14px] leading-[1.8] text-[var(--kn-text-secondary)] break-words">
              <li>
                <strong className="text-[var(--kn-text-primary)]">即時削除：</strong>
                認証情報（メールアドレス等）、プロフィール、時間割・出席記録、通知トークン、位置共有データ、端末内のローカルキャッシュ（IndexedDB / localStorage / ウィジェット表示）。
              </li>
              <li>
                <strong className="text-[var(--kn-text-primary)]">順次破棄（media_purge_queue）：</strong>
                Cloudflare R2・Supabase Storageに保存されたアップロード画像・音声ファイルは削除キューへ登録され、定期処理により完全破棄されます。
              </li>
              <li>
                <strong className="text-[var(--kn-text-primary)] font-num tabular-nums">通常トークの30日自動破棄：</strong>
                退会前であっても、通常トークのメッセージ本文および非公開チャットメディアは送信から<span className="font-num tabular-nums">30</span>日経過後にサーバーから自動破棄されます（通報・権利侵害申告の対象ルームを除く）。
              </li>
              <li>
                <strong className="text-[var(--kn-text-primary)] font-num tabular-nums">不正利用防止のため30日間のみ分離保管：</strong>
                退会直後のなりすまし・荒らし再登録を防ぐため、元のメールアドレスへ復元できない一方向ハッシュ識別子（SHA-256等）のみをアカウント本体から分離して<span className="font-num tabular-nums">30</span>日間保管し、経過後に自動破棄します。
              </li>
            </ul>
          </section>
        </article>

        <footer className="kn-section-card p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 text-[12px] text-[var(--kn-text-secondary)]">
          <div className="flex flex-wrap items-center gap-4 font-semibold">
            <Link href="/privacy" className="min-h-[36px] inline-flex items-center text-[var(--kn-text-primary)] hover:text-[var(--kn-link)] hover:underline whitespace-nowrap kn-press">
              プライバシーポリシー
            </Link>
            <Link href="/terms" className="min-h-[36px] inline-flex items-center text-[var(--kn-text-primary)] hover:text-[var(--kn-link)] hover:underline whitespace-nowrap kn-press">
              利用規約
            </Link>
          </div>
          <span className="text-[var(--kn-text-muted)] break-all">お問い合わせ: support@komanavi.app</span>
        </footer>
      </div>
    </main>
  );
}
