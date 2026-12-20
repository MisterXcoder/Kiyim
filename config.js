/* ============================================================
   KIYIM SOZLAMALARI. Bu faylni kam o‘zgartirasiz.
   Mahsulotlar endi Google Sheets jadvalidan olinadi.
   ============================================================ */
window.KIYIM = {
  shopName: "Kiyim",
  tagline: "O‘zbek naqshlari, zamonaviy kesim.",

  /* Buyurtmalar keladigan Telegram username, @ belgisiz. Masalan: "kiyim_uz" */
  telegramUsername: "bobojonovzs",

  /* Buyurtma qabul qiluvchi Worker havolasi (qo‘llanmaga qarang).
     To‘ldirilsa, buyurtma Telegram ochilmasdan to‘g‘ridan-to‘g‘ri sizga keladi. */
  orderUrl: "",

  /* To‘lov kartasi (faqat raqam va egasining ismi!). Bo‘sh qoldirsangiz, to‘lov bo‘limi chiqmaydi. */
  cardNumber: "9860260111206280",
  cardOwner: "Bobojonov Ziyodulla",

  sizes: ["S", "M", "L", "XL"],

  /* Google Sheets'dan olingan CSV havolasi (qo‘llanmaga qarang).
     Bo‘sh qoldirsangiz, pastdagi zaxira mahsulotlar chiqadi. */
  sheetUrl: "https://docs.google.com/spreadsheets/d/e/2PACX-1vSveaQdimSz6so5XbGUvnhGi-h3TZzbFvuDuJVt1-5TvQhQ3sSFujwtWwpkKStVb_iJkkYE92oA-8Pq/pub?gid=739882358&single=true&output=csv",

  /* Zaxira mahsulotlar (jadval ulanmagan yoki internet yo‘q bo‘lganda) */
  products: [
    { name: "Oversize futbolka", price: 120000, shape: "top",    pattern: "ik", color: "#12255A", image: "" },
    { name: "Klassik ko‘ylak",   price: 210000, shape: "top",    pattern: "ad", color: "#1B8F94", image: "" },
    { name: "Bomber kurtka",     price: 480000, shape: "top",    pattern: "su", color: "#B3262E", image: "" }
  ]
};
