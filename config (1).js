/* ============================================================
   KIYIM SOZLAMALARI. Bu faylni kam o‘zgartirasiz.
   Mahsulotlar endi Google Sheets jadvalidan olinadi.
   ============================================================ */
window.KIYIM = {
  shopName: "Kiyim",
  tagline: "O‘zbek naqshlari, zamonaviy kesim.",

  /* Buyurtmalar keladigan Telegram username, @ belgisiz. Masalan: "kiyim_uz" */
  telegramUsername: "",

  /* Buyurtma qabul qiluvchi Worker havolasi (qo‘llanmaga qarang).
     To‘ldirilsa, buyurtma Telegram ochilmasdan to‘g‘ridan-to‘g‘ri sizga keladi. */
  orderUrl: "",

  /* To‘lov kartasi (faqat raqam va egasining ismi!). Bo‘sh qoldirsangiz, to‘lov bo‘limi chiqmaydi. */
  cardNumber: "",
  cardOwner: "",

  sizes: ["S", "M", "L", "XL"],

  /* Google Sheets'dan olingan CSV havolasi (qo‘llanmaga qarang).
     Bo‘sh qoldirsangiz, pastdagi zaxira mahsulotlar chiqadi. */
  sheetUrl: "",

  /* Zaxira mahsulotlar (jadval ulanmagan yoki internet yo‘q bo‘lganda) */
  products: [
    { name: "Oversize futbolka", price: 120000, shape: "top",    pattern: "ik", color: "#12255A", image: "" },
    { name: "Klassik ko‘ylak",   price: 210000, shape: "top",    pattern: "ad", color: "#1B8F94", image: "" },
    { name: "Bomber kurtka",     price: 480000, shape: "top",    pattern: "su", color: "#B3262E", image: "" }
  ]
};
