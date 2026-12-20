# Kiyim Telegram Mini App — deploy va sozlash

## GitHub
Repo: https://github.com/MisterXcoder/Kiyim
Ishchi branch: `feature/miniapp-checkout`. PR #1: https://github.com/MisterXcoder/Kiyim/pull/1

## 1. Cloudflare Worker
1. Cloudflare Dashboard → Workers & Pages → Create Worker.
2. Worker'ni deploy qiling va `cloudflare-worker.js` kodini joylashtiring.
3. Settings → Bindings → Add → KV namespace.
   - Binding variable name: `ORDERS`
   - Yangi KV namespace yarating, masalan `KIYIM_ORDERS`.
4. Settings → Variables and Secrets bo‘limida:
   - `BOT_TOKEN` — **Secret**, BotFather tokeni.
   - `WEBHOOK_SECRET` — **Secret**, tasodifiy 32+ belgili maxfiy satr (A-Z, a-z, 0-9, _ va -).
   - `OWNER_ID` — **Text**, adminning raqamli Telegram ID'si.
   - `ALLOWED_ORIGIN` — **Text**: `https://misterxcoder.github.io`
   - `PRODUCTS_CSV_URL` — **Text**, Google Sheets published CSV URL (asosiy katalog; jadval ishlamasa GitHub Pages CSV zaxira bo‘ladi).\n   - `PRODUCTS_FALLBACK_URL` — ixtiyoriy **Text**; bo‘sh qoldirilsa `https://misterxcoder.github.io/Kiyim/products.csv` ishlatiladi.
5. Deploy qiling. Worker URL misol: `https://kiyim-api.<account>.workers.dev`.

## 2. Frontend config.js
`orderUrl` qiymatiga Worker URL'ni kiriting, masalan:
```js
orderUrl: "https://kiyim-api.<account>.workers.dev",
```
Bot tokeni yoki webhook secretni `config.js` ga yozmang.
Karta raqami va karta egasi Mini App mijozlariga ko‘rsatiladi; ularni tekshirib, to‘g‘ri ekanini tasdiqlang.

## 3. Google Sheets katalogi
Worker narxni brauzerdan qabul qilmaydi — published CSV jadvalidan tekshiradi.
`PRODUCTS_CSV_URL` va `config.js` dagi `sheetUrl` aynan bir xil bo‘lsin. Google Sheets vaqtincha ochilmasa, Worker avtomatik ravishda `products.csv` GitHub Pages faylidan narxlarni tekshiradi.
CSV ustunlari kamida:
`name,price`
Ixtiyoriy: `shape,pattern,color,image,active`.
Narxlar faqat raqam bo‘lsin (masalan `125000`). Mahsulot nomlari katalogda va buyurtmada bir xil bo‘lishi kerak.

## 4. Telegram bot webhook
Bot admin akkauntiga avval `/start` yuborilgan bo‘lishi kerak. Mijozlar ham botga bir marta `/start` yuborishi kerak — aks holda bot ularga buyurtma holati haqida shaxsiy xabar jo‘nata olmaydi.

Telegram webhook'ni bir marta sozlang. Terminalda quyidagi buyruqni o‘z qiymatlaringiz bilan to‘ldiring (token va secretni hech kimga yubormang):
```bash
curl -X POST "https://api.telegram.org/bot<BOT_TOKEN>/setWebhook" \
  -d "url=<WORKER_URL>/telegram-webhook" \
  -d "secret_token=<WEBHOOK_SECRET>"
```
Tekshirish:
```bash
curl "https://api.telegram.org/bot<BOT_TOKEN>/getWebhookInfo"
```
Worker webhook manzili aynan `<WORKER_URL>/telegram-webhook` bo‘lishi kerak.

## 5. Buyurtma oqimi
1. Mijoz Mini App'da mahsulot tanlab, savatga qo‘shadi.
2. Ism, telefon va manzilni kiritadi.
3. Karta raqamiga pul o‘tkazib, chek rasmini yuklaydi.
4. Worker Telegram Mini App imzosini tekshiradi, chekni majburiy qiladi va narxlarni Google Sheets'dan qayta tekshiradi.
5. Admin Telegram'iga chek rasmi va buyurtma tafsilotlari keladi.
6. Admin bank ilovasidan pul tushganini tekshiradi va chek rasmi ostidagi **To‘lov tasdiqlandi** yoki **Rad etish** tugmasini bosadi.
7. Worker faqat `OWNER_ID` egasining callback'ini qabul qiladi, buyurtma holatini KV'da saqlaydi va mijozga bot orqali xabar yuboradi.

Buyurtma holati KV'da 90 kun saqlanadi. Telegram callback webhook'ini `WEBHOOK_SECRET` himoya qiladi.

## Muhim
- Chek rasmi o‘zi pul kelib tushganini isbotlamaydi. Admin bank hisobidan tekshirishi shart.
- Bot mijozga xabar yuborishi uchun mijoz botni oldindan `/start` qilgan bo‘lishi shart.
- Worker sozlamalari qo‘shilmaguncha buyurtma endpointi ataylab buyurtmani qabul qilmaydi.
