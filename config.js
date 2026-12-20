/* KIYIM MINI APP — PUBLIC FRONTEND CONFIG
 * Bot tokenini bu faylga HECH QACHON yozmang.
 * Karta raqami Mini App foydalanuvchisiga ko‘rinadi — bu ataylab.
 */
window.KIYIM = {
  shopName: "Kiyim",
  tagline: "O‘zbek naqshlari, zamonaviy kesim.",

  // Cloudflare Worker URL. Deploy qilingandan keyin shu yerga kiriting.
  orderUrl: "https://kiyim-orders.bobojonovziyodulla.workers.dev/",

  // Mijozlarga ko‘rsatiladigan to‘lov kartasi:
  cardNumber: "9860260111206280",
  cardOwner: "Bobojonov Ziyodulla",

  sizes: ["S", "M", "L", "XL"],

  // Published Google Sheets CSV — katalog Mini App va Worker tomonidan ishlatiladi.
  sheetUrl: "https://misterxcoder.github.io/Kiyim/products.csv",

  // Jadval ishlamasa ko‘rsatiladigan zaxira katalog:
  products: [
    { name: "Oversize futbolka", price: 120000, shape: "top", color: "#142653" },
    { name: "Klassik ko‘ylak", price: 210000, shape: "top", color: "#238d89" },
    { name: "Bomber kurtka", price: 480000, shape: "top", color: "#b52e3a" },
    { name: "Keng shim", price: 260000, shape: "bottom", color: "#e9ad45" },
    { name: "Jins shim", price: 290000, shape: "bottom", color: "#142653" },
    { name: "Yozgi ko‘ylak", price: 340000, shape: "dress", color: "#b52e3a" }
  ]
};
