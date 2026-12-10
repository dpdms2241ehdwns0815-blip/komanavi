export type LegalDocTab = 'terms' | 'privacy' | 'copyright' | 'safety' | 'official' | 'tokushoho' | 'oss';

export interface LegalSection {
  heading: string;
  body: string;
}

export interface LegalDocumentDef {
  id: LegalDocTab;
  title: string;
  shortTitle: string;
  updatedAt: string;
  summary: string;
  sections: LegalSection[];
}

export const LEGAL_DOCUMENTS: Record<LegalDocTab, LegalDocumentDef> = {
  terms: {
    id: 'terms',
    title: 'コマナビ 利用規約',
    shortTitle: '利用規約',
    updatedAt: '2026年12月9日 改定',
    summary: '在学生専用の安全なキャンパス環境を維持するための基本ルールを定めています。',
    sections: [
      {
        heading: '第1条（適用・利用資格・非営利運営）',
        body: '本規約は、コマナビ運営責任者（以下「運営」）が提供するキャンパス学習・学生生活コミュニティ「コマナビ」（以下「本サービス」）の利用条件を定めるものです。本サービスは対象大学の有効な学生メールアドレス（.ac.jp 等）により在籍認証を完了した満18歳以上の在学生・関係者のみが利用できます。',
      },
      {
        heading: '第2条（非公式サービスの明示と認証アカウント）',
        body: '本サービスは原則として学生向けの独立したコミュニティサービスであり、「公式認証アカウント」マークが付与された組織を除き、各大学法人が運営するものではありません。大学の公式決定事項は必ず各大学の公式ポータル・教務課にて最終確認してください。',
      },
      {
        heading: '第3条（禁止事項・学術倫理および脱出会い系原則の遵守）',
        body: '本サービスはインターネット異性紹介事業（出会い系サイト）ではなく、同一大学内の学習・空きコマ・趣味・サークル交流を目的とします。以下の行為を厳禁します：(1) 恋愛・異性交際・援助交際・パパ活・金銭授受を伴う勧誘、(2) 試験問題用紙・模範解答・有料教材・講義動画等の無断複製・アップロード、および不正行為（カンニング・代筆）を助長する行為、(3) 他者の個人情報・顔写真・誹謗中傷の投稿、(4) 無認可団体・宗教・マルチ商法・投資等の学外勧誘、(5) スクレイピングや不正アクセス。',
      },
      {
        heading: '第4条（コミュニティ自浄・通報・措置）',
        body: '本サービスでは同一大学内のユーザーによる通報システムを採用しており、一定基準または運営・権利者確認により投稿の自動非表示（ブラインド）およびアカウント利用停止措置を講じる場合があります。',
      },
      {
        heading: '第5条（運営主体およびお問い合わせ窓口）',
        body: '運営主体: コマナビ運営責任者（住所・氏名・電話番号はご本人からのご請求があった場合、本人確認のうえ遅滞なく開示いたします）。お問い合わせ・権利侵害削除請求窓口: support@komanavi.app またはアプリ内「権利侵害・訂正申告」フォームよりご連絡ください。',
      },
    ],
  },
  privacy: {
    id: 'privacy',
    title: 'プライバシーポリシー (個人情報保護法・外部送信規律準拠)',
    shortTitle: 'プライバシー',
    updatedAt: '2026年12月10日 改定',
    summary: '位置情報の厳格な非特定化と最小権限の原則に基づき、学生のプライバシーと外部送信情報を明示保護します。',
    sections: [
      {
        heading: '第1条（位置情報のゼロ座標・外周ゾーン処理）',
        body: 'マップのライブ位置共有を利用すると、端末のGPS緯度・経度、大学・キャンパス、表示名、共有状態がSupabaseのlocation_pingsへ送信・保存されます。画面では選択半径（標準500m / 1km / 1.5km）の在圏ゾーンとして表示し、他ユーザーに生の座標を表示しません。共有を停止すると表示対象から外れます。各行は最長30分で期限切れとなり、期限切れまたは24時間更新のない座標は定期削除します。位置共有はアプリ内またはOSの位置情報権限設定から停止できます。',
      },
      {
        heading: '第2条（認証メールアドレスの不可逆ハッシュ保管）',
        body: '在籍認証に使用する大学メールアドレスは、重複登録防止および大学ドメイン判定のため暗号学的ハッシュ化または最小限の認証トークンとして管理され、他のユーザーにメールアドレスが公開されることはありません。',
      },
      {
        heading: '第3条（端末権限の利用目的）',
        body: '本サービスが求める各権限の利用目的は次の通りです。(1) クリップボード権限：認証コード貼付のみに利用し履歴は保存しません、(2) カメラ・写真権限：時間割取込および任意プロフィール画像設定のみに利用、(3) 通知権限：1限開始前リマインドや休講・DM通知のみに利用。',
      },
      {
        heading: '第4条（60分限定メモ・即時完全削除権）',
        body: 'ステータスメモは投稿から最大60分で自動消滅します。ユーザーはマイページの「アカウント削除」により、いつでも自身のプロフィール・時間割・Supabase Auth・R2/Storage上のメディアを含む関連データを削除キュー経由で消去できます。',
      },
      {
        heading: '第5条（電気通信事業法に基づく外部送信規律）',
        body: '機能提供のため端末・アプリの情報を外部送信します。Supabase SDK → Supabase Inc.（認証ID・大学ID・プロフィール・履修・投稿・画像/音声・IP/接続ログ。認証、DB/Storage同期、不正防止）。Cloudflare Workers/R2/Turnstile → Cloudflare, Inc.（画像・音声ファイル、要求URL・IP・端末情報、CAPTCHA応答。配信と不正利用防止）。Gemini API → Google LLC（AI機能を利用者が送信した講義文・質問、設定時のBYOK認証情報。回答生成）。Firebase Cloud Messaging → Google LLC（プッシュトークン、通知ペイロード・配信状態。通知配信）。APNs → Apple Inc.（プッシュトークン、通知ペイロード・配信状態。iOS通知）。各送信は当該機能の利用時に行われ、AI送信は利用者の操作で開始します。各SDKの送信停止方法: Supabaseはログアウト後にアカウントを削除し、同期対象機能を利用しないことで認証・同期送信を停止できます（アカウントなしでの必須通信も停止する場合はアプリを利用しないでください）。Cloudflare Turnstileは認証画面を離れることで送信を停止できますが、認証保護を無効にすると登録・認証できません。Cloudflare配信は該当する画像・音声機能を利用しないことで停止します。GeminiはAI機能を利用しないことで停止します。FCM/APNsはアプリ内通知設定とOSの通知権限を無効にするとプッシュ配信を停止できます。',
      },
      {
        heading: '第6条（外国にある事業者への提供・委託とAPPI第28条）',
        body: 'Supabase Inc.（米国。プロジェクト設定リージョンに保存し、サポート・再委託により米国、シンガポール等で処理される場合があります）、Cloudflare, Inc.（米国。グローバルエッジ拠点でも要求データを処理）、Google LLC（米国。GeminiおよびFCM）/ Google Ireland Limited（アイルランド。Googleの地域・契約設定により処理）、Apple Inc.（米国。APNs）に、前条記載のデータを移転する場合があります。実際の保存・処理国は契約、プロジェクトのリージョンおよび各サービスの設定で確認し、変更時は本告知を更新します。米国の制度情報はPPC「外国制度（アメリカ合衆国）」(https://www.ppc.go.jp/enforcement/infoprovision/laws/offshore_report_america/) を、外国移転の要件・提供先措置はPPC「外国にある第三者への提供編」(https://www.ppc.go.jp/personalinfo/legal/guidelines_offshore/) を参照してください。米国では州法・連邦法が併存し、日本と同等の包括的制度とは異なります。これらの事業者は、アプリ機能の提供に必要な範囲で運営者の指示を受ける委託先として利用し、広告目的の第三者提供先として利用しません。サービス提供者自身が独自の目的で取り扱う場合は、当該事業者への第三者提供となることがあり、その場合は適用法令に基づく同意または必要な情報提供・継続的措置を実施します。越境移転に関する同意・措置、委託先の監督および記録は運営者が管理します。',
      },
      {
        heading: '第6条の2（移転先の国・地域別の個人情報保護制度）',
        body: '【米国】連邦全域を対象とする包括的な民間個人情報保護法はなく、州法・分野別法が併存します。PPC調査ではEU十分性認定なし、APEC CBPR参加とされています。EU・米国データプライバシーフレームワーク（DPF）は、米国商務省の認証対象組織に対するEUからの移転枠組みであり、米国全体や本サービスの全委託先が認証済みであることを意味せず、日本のAPPI第28条の代替根拠でもありません。PPC制度情報: https://www.ppc.go.jp/enforcement/infoprovision/laws/offshore_report_america/　【シンガポール】民間部門を対象とする包括的なPersonal Data Protection Act（PDPA）があり、PPC調査ではEU十分性認定なし、APEC CBPR参加（2018年）とされています。PPC制度情報: https://www.ppc.go.jp/enforcement/infoprovision/laws/offshore_report_singapore/　【アイルランド】GDPRおよびData Protection Act 2018が適用されます。日本のPPCはEUを個人情報保護制度が日本と同等の水準にある外国として指定しており、EU十分性認定の効果はEU域内および対象EEA地域に及びます。PPC EU制度案内: https://www.ppc.go.jp/enforcement/infoprovision/EU/　【EU/EEA】EUのGDPRならびにPPCが指定するEEA地域（アイスランド、ノルウェー、リヒテンシュタイン）の制度情報は、上記PPC EU案内および外国制度調査一覧 https://www.ppc.go.jp/enforcement/infoprovision/Research/ を参照してください。国・地域、制度の指定、EU-US DPFの認証状況は変更され得るため、移転時点で確認します。',
      },
      {
        heading: '第6条の3（委託・第三者提供・契約上の保護措置）',
        body: 'Supabase、Cloudflare、Google/FirebaseおよびApple/APNsは、当該機能で運営者の指示に従い処理する範囲では委託先として利用します。委託先が独自の目的で個人データを利用する場合は、処理内容に応じて第三者提供に該当し得ます。国内の委託に関する個人情報保護法第27条第5項第1号の取扱いだけで、外国にある事業者への移転に関する第28条の検討が不要になるものではありません。適用される移転根拠に応じて、本人同意、法令上の指定、または相当措置を継続実施する体制の確認を行います。運営者は各サービス契約・DPAの適用範囲、再委託条件、標準契約条項（SCC）等の移転条項および技術的・組織的安全管理措置を確認し、適用される契約上の保護措置を実施します。個別契約での締結・設定状況は運営者が管理し、本告知は契約締結や認証取得それ自体を表明するものではありません。本人は追加情報、保有個人データの開示・訂正・削除・利用停止および第三者提供停止を support@komanavi.app またはアプリ内窓口へ請求できます。対象アカウントと請求内容を示してください。本人確認後、法令に従って回答し、確認に必要な追加情報をお願いする場合があります。',
      },
      {
        heading: '第6条の4（事業者別の再委託先・処理場所の確認先）',
        body: '【Supabase】再委託先一覧 https://supabase.com/legal/customer-resources/subprocessor-list 、DPA https://supabase.com/legal/customer-resources/data-processing-addendum 。プロジェクトの保存リージョンはSupabase Dashboard > Project Settings > Infrastructureで確認します。Supabaseの公開DPAはプロジェクトデータのほか運用ログ・サポート等が他地域で処理される可能性を示しています。【Cloudflare】サービス別再委託先・所在地域 https://www.cloudflare.com/gdpr/subprocessors/cloudflare-services/ 、DPA https://www.cloudflare.com/cloudflare-customer-dpa/ 。R2のバケット場所・管轄はDashboard > R2 > 対象バケット > Settingsで確認します。本サービスのwrangler.tomlはR2 jurisdictionを指定していないため、現状のバケット場所はCloudflare Dashboardで確認してください。R2のAutomatic/Location Hintと法的な管轄制限は異なり、Location Hintは保証ではありません。Workersの通信はCloudflareグローバルネットワークで処理され得ます。【Google/Firebase】再委託先 https://firebase.google.com/terms/subprocessors 、Firebaseの保存・処理地域 https://firebase.google.com/support/privacy/ 、Google Cloud拠点 https://cloud.google.com/about/locations 。地域選択がないサービスはグローバルに処理される場合があります。【Apple/APNs】Appleのプライバシー情報 https://www.apple.com/legal/privacy/ およびAPNs開発者資料 https://developer.apple.com/documentation/usernotifications を参照してください。APNsの実際の処理場所と契約上の再委託先はApple契約・サービス資料に基づき運営者が確認します。各一覧・設定は更新されるため、利用時の最新版と本サービスの契約・アカウント設定を照合します。',
      },
      {
        heading: '第7条（開示・訂正・削除・利用停止の請求）',
        body: '本人は support@komanavi.app またはアプリ内お問い合わせから、保有個人データの開示、内容の訂正・追加・削除、利用停止・消去および第三者提供停止を請求できます。対象アカウント、請求内容、連絡先を示してください。本人確認後、法令に従い回答・対応し、対象データ、請求根拠または本人確認が不足する場合は追加情報を求めます。アカウント削除はアプリ内「アカウント削除」からも申請できます。',
      },
      {
        heading: '第8条（個人情報保護管理者）',
        body: '個人情報取扱事業者・管理責任者: コマナビ運営責任者（ご請求があった場合には遅滞なく開示いたします）。お問い合わせ先: support@komanavi.app',
      },
      {
        heading: '第9条（外部送信の停止・オプトアウト）',
        body: 'プッシュ通知はアプリ内「設定」で機能を停止し、iOS「設定 > 通知 > KomaNavi」またはAndroid「設定 > 通知 > アプリの通知」でも拒否できます。位置情報・カメラ・写真・マイク・カレンダーはアプリ内権限設定またはOSの「設定 > アプリ > KomaNavi > 権限」で個別に拒否・撤回できます。Supabaseの認証・同期はログアウトとアカウント削除で停止できます。Cloudflare画像・音声配信は該当機能を使わないことで、Turnstile送信は認証画面を閉じることで停止できます（認証を完了できなくなります）。Gemini送信はAI機能を使わないことで停止できます。iOSの追跡要求は「設定 > プライバシーとセキュリティ > トラッキング」で拒否し、Androidの広告IDは「設定 > プライバシー > 広告」でリセットまたは削除できます。本アプリは広告トラッキングを行いません。SDKごとに必須通信のみを完全に拒否するスイッチはなく、該当機能を利用しない方法をご利用ください。開示・訂正・削除・利用停止はアプリ内「アカウント削除」または support@komanavi.app へ申請できます。',
      },
    ],
  },
  copyright: {
    id: 'copyright',
    title: '著作権・商標・送信防止措置ガイドライン',
    shortTitle: '著作権・商標',
    updatedAt: '2026年12月9日 改定',
    summary: '著作権法および特定電気通信役務提供者の損害賠償責任の制限等に関する法律に基づき、権利侵害を防止します。',
    sections: [
      {
        heading: '第1条（シラバス・過去問AI要約の適法性方針）',
        body: '講義検索およびAI試験対策機能では、著作権で保護された試験問題全文・教科書・配布レジュメ原文の転載・配布は一切行いません。公開シラバスの事実要素（評価比率・試験形式等）および在学生レビューの構造化傾向のみを独自要約として提供します。',
      },
      {
        heading: '第2条（大学表記・オリジナルモノグラムの採用）',
        body: '各大学の名称・商標権は各大学法人に帰属します。本サービスでは第三者の校章・公式ロゴマークの無断使用を避け、独自のイニシャル・スクールカラーデザインによるモノグラムバッジを採用しています（公式認証契約を締結した大学法人を除く）。',
      },
      {
        heading: '第3条（権利侵害申告・送信防止措置窓口）',
        body: '大学法人、教員、出版社その他の権利者様より著作権侵害・訂正・表記停止等のご要請をいただいた場合、本センター内の「権利侵害・訂正申告」フォームまたは support@komanavi.app にて受領後、原則24時間以内に確認・非表示等の措置を行います。',
      },
    ],
  },
  safety: {
    id: 'safety',
    title: 'コミュニティ安全ガイドライン (コマ友・掲示板)',
    shortTitle: '安全ガイド',
    updatedAt: '2026年12月3日 改定',
    summary: '非営利のキャンパス学習・友人交流コミュニティとしての健全性と安全性を守るための保護対策です。',
    sections: [
      {
        heading: '第1条（脱出会い系・学習およびキャンパス友人交流原則）',
        body: 'コマ友は同一大学内の勉強・ゼミ・空きコマ・サークル・趣味仲間を見つけるための非営利コミュニティ機能であり、異性交際あっせん（インターネット異性紹介事業）ではありません。恋愛勧誘・援助交際・パパ活・金銭授受・外部SNSへの執拗な誘導は自動検知および通報により即時制限されます。',
      },
      {
        heading: '第2条（本人確認原本の即時破棄と匿名番号制・荒らし対策）',
        body: '18歳以上・在籍確認のために提出された証明書画像は承認・却下の確定直後にストレージから即時永久削除され、不正再登録防止用の単方向SHA-256ハッシュのみを30日間保管します。掲示板ではスレッドごとの一貫IDを付与し、嫌がらせ・勧誘行為はワンタップでブロック・通報可能です。',
      },
      {
        heading: '第3条（コマ友・トークでの保護機能および24時間以内対応）',
        body: '1回表示写真の無断撮影・拡散を禁止します。不快な行為や権利侵害を確認した場合は、アプリ内の通報フォームまたは削除請求窓口（support@komanavi.app）からご連絡ください。受領後、原則24時間以内に確認・非表示等の措置を行います。',
      },
    ],
  },
  official: {
    id: 'official',
    title: '大学法人・公式組織アカウント登録ガイド',
    shortTitle: '大学公式案内',
    updatedAt: '2026年11月29日 公開',
    summary: '大学教務課・広報室・公認サークルがコマナビ公式アカウントとして直接情報発信できる制度です。',
    sections: [
      {
        heading: '第1条（公式認証と非公式要約の明確な分離）',
        body: 'コマナビでは規模拡大に伴い、各大学法人の公式部門（教務課・学生部・広報課）が直接参加された場合は「公式認証アカウント」バッジを付与し、未参加大学の学事情報は「非公式・参考学事要約」として明確に区別して表示します。',
      },
      {
        heading: '第2条（公式アカウント切替・管理権限）',
        body: '大学ご担当者様が公式アカウント登録を行うと、(1) 公式名称・認証バッジの管理、(2) 休講・履修締切・災害情報のプッシュDM一斉配信、(3) 掲示板上の公式お知らせピン留め・誤情報訂正権限をご利用いただけます（法人ドメインメールおよび在職確認書にて認証 · 窓口: support@komanavi.app）。',
      },
    ],
  },
  tokushoho: {
    id: 'tokushoho',
    title: '特定商取引法に基づく表記・返金/解約ポリシー',
    shortTitle: '特商法・返金',
    updatedAt: '2026年12月9日 公開',
    summary: '現在は非営利・完全無料で提供中ですが、将来の有償プラン/アプリ内課金（IAP）提供時に適用される法令表記を定めています。',
    sections: [
      {
        heading: '運営事業者・所在地・連絡先',
        body: '販売・運営事業者: コマナビ運営責任者（ご請求があった場合、本人確認のうえ遅滞なく開示いたします） / 所在地・電話番号: 請求があった場合には遅滞なくメール等にて開示いたします / お問い合わせ先: support@komanavi.app',
      },
      {
        heading: '販売価格・支払時期・提供時期',
        body: '現在の通常版は全機能無料です。将来的に有償機能またはサブスクリプションを提供する場合、各購入画面に税込価格を表示し、App Store（Apple）または Google Play ストアの決済手段によりお支払い完了後、即時提供されます。',
      },
      {
        heading: '返品・返金およびサブスクリプション解約方法',
        body: 'デジタルコンテンツの性質上、購入確定後の直接返品・返金には原則対応しておりません（Apple App Store または Google Play の返金ポリシーに準拠します）。定期購読（サブスクリプション）の解約は、次回更新日の24時間前までに端末の「設定 > サブスクリプション（Apple）」または「Google Play > お支払いと定期購入」からいつでも停止できます。',
      },
    ],
  },
  oss: {
    id: 'oss',
    title: 'オープンソースソフトウェア（OSS）ライセンス',
    shortTitle: 'OSSライセンス',
    updatedAt: '2026年12月9日 更新',
    summary: 'コマナビは以下のオープンソースソフトウェアを利用しています。各権利者の著作権表示を尊重し感謝いたします。',
    sections: [
      {
        heading: 'フレームワーク・ネイティブブリッジ（MIT License）',
        body: 'Next.js (Vercel, Inc. / MIT), React & React DOM (Meta Platforms, Inc. / MIT), Capacitor Core / Android / iOS (Ionic / MIT), @supabase/supabase-js (Supabase, Inc. / MIT), Tailwind CSS (Tailwind Labs, Inc. / MIT), qrcode (Ryan Day / MIT).',
      },
      {
        heading: 'PDF・QR解析ライブラリ（Apache License 2.0）',
        body: 'pdfjs-dist (Mozilla Foundation / Apache License 2.0), jsqr (Cosmo Wolfe / Apache License 2.0). Apache-2.0 の条項に基づき商用利用・改変・配布要件を遵守しています。',
      },
      {
        heading: '地図表示ライブラリ（BSD 2-Clause License）',
        body: 'Leaflet (Volodymyr Agafonkin & contributors / BSD 2-Clause "Simplified" License). 原著作権表示および免責条項を保持しています。',
      },
    ],
  },
};
