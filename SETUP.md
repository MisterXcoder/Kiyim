# Kiyim Telegram Mini App — o‘rnatish

## GitHub Pages
Repository: https://github.com/MisterXcoder/Kiyim
Branch: feature/miniapp-checkout (pull request orqali main'ga qo‘shiladi).

## 1. Cloudflare Worker
1. Cloudflare Dashboard → Workers & Pages → Create Worker.
2. Worker nomi tanlang va Deploy qiling.
3. Worker editoriga `cloudflare-worker.js` faylining to‘liq kodini joylashtiring.
4. Settings → Variables and Secrets bo‘limida quyidagilarni qo‘shing:
   - `BOT_TOKEN` — **Secret**. BotFather tokeni.
   - `OWNER_ID` — **Text**. Adminning raqamli Telegram ID'si.
   - `ALLOWED_ORIGIN` — **Text**: `https://misterxcoder.github.io`
   - `PRODUCTS_CSV_URL` — **Text**: config.js ichidagi Google Sheets CSV havolasi.
5. Deploy qiling. Worker URL odatda `https://worker-nomi.account.workers.dev` bo‘ladi.

## 2. config.js
`orderUrl` qiymatiga Cloudflare Worker URL'ni kiriting. Bu URL public bo‘lishi mumkin; BOT_TOKEN hech qachon config.js ga yozilmaydi.

Karta raqami va karta egasi Mini App ichida mijozga ko‘rsatiladi. Ular frontend config'da turishi ataylab qilingan.

## 3. Bot
- Bot admin akkauntiga avval /start yuborilgan bo‘lishi kerak, aks holda bot private chatga xabar yubora olmaydi.
- OWNER_ID raqamli Telegram ID bo‘lishi kerak.
- Mini App bot ichida HTTPS GitHub Pages manzili orqali ochilishi kerak. Oddiy brauzerda initData bo‘lmagani uchun buyurtma jo‘natish bloklanadi.

## 4. Google Sheets katalogi
Worker narxlarni ishonchli tekshirish uchun `PRODUCTS_CSV_URL` orqali ayni published CSV jadvalni o‘qiydi. Jadval ustunlari: `name,price,shape,pattern,color,image,active`.
Mahsulot nomi va narxi mijoz yuborgan qiymatdan olinmaydi — server jadvalidan tekshiriladi.

## Buyurtma oqimi
1. Mijoz Mini App ichida mahsulotlarni savatga qo‘shadi.
2. O‘lcham, aloqa va manzilni kiritadi.
3. Karta raqamini ko‘radi, pul o‘tkazadi va chek rasmini yuklaydi.
4. Buyurtmani yuboradi.
5. Worker Telegram initData imzosini tekshiradi, chekni majburiy qiladi, mahsulot/narxlarni jadvaldan tekshiradi va admin chatiga chek hamda buyurtma tafsilotlarini yuboradi.

**Eslatma:** chekning o‘zi to‘lov isboti emas. Admin bank ilovasidan pul tushganini tekshirishi shart. Bu versiyada buyurtma adminiga yuboriladi; admin tasdiqlash/rad etish tugmalari va buyurtma holatini mijozga qaytarish uchun alohida webhook + saqlash (Cloudflare KV/D1) bosqichi kerak.
