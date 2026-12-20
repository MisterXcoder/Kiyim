/* KIYIM BUYURTMA QABUL QILUVCHI (Cloudflare Worker)
   Bu kodni GitHub'ga YUKLAMANG. Faqat Cloudflare'ga qo‘yasiz.
   Sozlamalar (Settings → Variables and Secrets):
     BOT_TOKEN       (Secret)  BotFather bergan token
     OWNER_ID        (Text)    sizning Telegram raqamli ID'ingiz
     ALLOWED_ORIGIN  (Text)    https://misterxcoder.github.io                         */

const esc = s => String(s == null ? "" : s).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
const cut = (s, n) => String(s == null ? "" : s).slice(0, n);

async function hmac(key, data) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(data)));
}

/* Buyurtma haqiqatan Telegram Mini App ichidan kelganini tekshiradi */
async function verify(initData, token) {
  const p = new URLSearchParams(initData || "");
  const hash = p.get("hash");
  if (!hash) return null;
  p.delete("hash");
  const str = [...p.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, v]) => k + "=" + v).join("\n");
  const secret = await hmac(new TextEncoder().encode("WebAppData"), token);
  const hex = [...(await hmac(secret, str))].map(b => b.toString(16).padStart(2, "0")).join("");
  if (hex !== hash) return null;
  if (Date.now() / 1000 - Number(p.get("auth_date")) > 86400) return null;
  try { return JSON.parse(p.get("user") || "null"); } catch (e) { return null; }
}

export default {
  async fetch(req, env) {
    const cors = {
      "Access-Control-Allow-Origin": env.ALLOWED_ORIGIN,
      "Access-Control-Allow-Headers": "content-type",
      "Access-Control-Allow-Methods": "POST, OPTIONS"
    };
    const reply = (obj, status) => new Response(JSON.stringify(obj), { status: status || 200, headers: { ...cors, "content-type": "application/json" } });
    if (req.method === "OPTIONS") return new Response(null, { headers: cors });
    if (req.method !== "POST") return reply({ ok: true });
    try {
      const fd = await req.formData();
      const user = await verify(fd.get("initData"), env.BOT_TOKEN);
      if (!user) return reply({ ok: false, error: "auth" }, 401);
      const o = JSON.parse(fd.get("order") || "{}");
      const receipt = fd.get("receipt");
      if (receipt && receipt.size > 8 * 1024 * 1024) return reply({ ok: false, error: "size" }, 413);
      const id = "K-" + Date.now().toString(36).toUpperCase().slice(-6);
      const text =
        "🧵 <b>Yangi buyurtma #" + id + "</b>\n\n" +
        "Mahsulot: <b>" + esc(cut(o.product, 80)) + "</b>\n" +
        "O‘lcham: " + esc(cut(o.size, 10)) + "\n" +
        "Narx: " + esc(Number(o.price) || 0) + " so‘m\n\n" +
        "Mijoz: " + esc(cut(o.name, 60)) + "\n" +
        "Telefon: " + esc(cut(o.phone, 30)) + "\n" +
        "Manzil: " + esc(cut(o.address, 200)) + "\n" +
        "Telegram: " + (user.username ? "@" + esc(user.username) : "ID " + user.id) + "\n\n" +
        (receipt ? "💳 To‘lov cheki ilova qilingan. Pul kartaga tushganini tekshiring." : "To‘lov: chek yo‘q");
      let r;
      if (receipt) {
        const f = new FormData();
        f.append("chat_id", env.OWNER_ID);
        f.append("caption", text);
        f.append("parse_mode", "HTML");
        f.append("photo", receipt, "chek.jpg");
        r = await fetch("https://api.telegram.org/bot" + env.BOT_TOKEN + "/sendPhoto", { method: "POST", body: f });
      } else {
        r = await fetch("https://api.telegram.org/bot" + env.BOT_TOKEN + "/sendMessage", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ chat_id: env.OWNER_ID, text, parse_mode: "HTML" })
        });
      }
      if (!r.ok) return reply({ ok: false, error: "telegram" }, 502);
      return reply({ ok: true, id });
    } catch (e) {
      return reply({ ok: false, error: "server" }, 500);
    }
  }
};
