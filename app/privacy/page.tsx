// 隱私權政策：Google 登入的同意畫面要連到這頁，不用登入就能看。
export const metadata = { title: '隱私權政策 · 巢穴' };

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-surface text-on-surface px-5 py-12">
      <main className="mx-auto max-w-[640px] flex flex-col gap-6 text-sm leading-7 text-on-surface-variant">
        <header>
          <p className="caps">The Lair · House of Bhleg</p>
          <h1 className="font-brand font-bold text-[24px] leading-8 text-on-surface mt-2">隱私權政策</h1>
          <p className="mt-1">更新日期：2026 年 12 月 16 日</p>
        </header>

        <section>
          <h2 className="text-on-surface font-bold">這個網站是什麼</h2>
          <p>這是巢穴成員內部使用的網站，用來記錄公基金收支、奉納與庫存，只開放巢穴成員使用。</p>
        </section>

        <section>
          <h2 className="text-on-surface font-bold">我們收集哪些資料</h2>
          <ul className="list-disc pl-5">
            <li>用 Google 登入時：你的名字和 Email，用來建立帳號、認得你是哪位成員。</li>
            <li>用名稱＋密碼登入時：你自己填的名稱、Email 和密碼（密碼經雜湊保存，我們看不到原文）。</li>
            <li>你在網站上登記的奉納、收支與上傳的憑證照片。</li>
            <li>若你開啟通知：這台裝置的推播位址（由瀏覽器產生），關閉通知或登出時會刪除。通知是經由瀏覽器廠商的推播服務（例如 Apple、Google）送達你的裝置，內容不含姓名與金額。</li>
          </ul>
          <p>我們不會讀取你的好友、貼文或其他社群資料。</p>
        </section>

        <section>
          <h2 className="text-on-surface font-bold">資料怎麼使用與保存</h2>
          <p>資料只用於巢穴公基金與庫存的記帳與查詢，不會出售或提供給第三方，也不會用於廣告。資料存放在 Supabase（PostgreSQL 資料庫服務），網站由 Vercel 提供服務。</p>
        </section>

        <section>
          <h2 className="text-on-surface font-bold">刪除你的資料</h2>
          <p>想刪除帳號或登入資料，請寄信到 bhlegart@gmail.com，我們會在 30 天內處理。公基金帳目屬於團體紀錄，刪除帳號後仍會保留，但不再連結到你的登入資料。</p>
        </section>

        <section>
          <h2 className="text-on-surface font-bold">聯絡我們</h2>
          <p>bhlegart@gmail.com</p>
        </section>
      </main>
    </div>
  );
}
