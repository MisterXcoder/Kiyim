/*
 * KIYIM — Telegram Mini App order receiver + admin approval webhook
 *
 * Cloudflare bindings:
 *   Secrets: BOT_TOKEN, WEBHOOK_SECRET
 *   Variables: OWNER_ID, ALLOWED_ORIGIN, PRODUCTS_CSV_URL
 *   KV namespace binding: ORDERS
 *
 * Browser POST /:
 *   multipart initData, order JSON, receipt image
 * Telegram webhook POST /telegram-webhook:
 *   validates X-Telegram-Bot-Api-Secret-Token and admin callback user ID
 */

const MAX_FILE = 8 * 1024 * 1024;
const ORDER_TTL = 60 * 60 * 24 * 90;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({
  "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
}[c]));
const clean = (v, max=200) => String(v ?? "").trim().slice(0, max);

async function sign(key, data) {
  const cryptoKey = await crypto.subtle.importKey(
    "raw", key, { name:"HMAC", hash:"SHA-256" }, false, ["sign"]
  );
  return new Uint8Array(await crypto.subtle.sign(
    "HMAC", cryptoKey, new TextEncoder().encode(data)
  ));
}

async function verifyTelegram(initData, token) {
  if (typeof initData !== "string" || !initData.trim()) {
    return { user:null, reason:"missing_init_data" };
  }
  if (!token) return { user:null, reason:"bot_token_missing" };

  const p = new URLSearchParams(initData);
  const received = p.get("hash");
  if (!received || !/^[a-f0-9]{64}$/i.test(received)) {
    return { user:null, reason:"hash_missing_or_invalid" };
  }

  const authDateRaw = p.get("auth_date");
  const authDate = Number(authDateRaw);
  const now = Math.floor(Date.now() / 1000);
  if (!authDateRaw || !Number.isSafeInteger(authDate)) {
    return { user:null, reason:"auth_date_missing_or_invalid" };
  }
  if (authDate > now + 30) return { user:null, reason:"auth_date_in_future" };
  if (now - authDate > 600) return { user:null, reason:"auth_data_expired" };

  p.delete("hash");
  const check = [...p.entries()]
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([k, v]) => k + "=" + v)
    .join("\n");

  // Telegram official HMAC flow: HMAC(key="WebAppData", message=bot_token),
  // then HMAC(key=derived_secret, message=data_check_string).
  const secret = await sign(new TextEncoder().encode("WebAppData"), token);
  const calculated = [...await sign(secret, check)]
    .map(b => b.toString(16).padStart(2, "0")).join("");

  if (calculated.length !== received.length) {
    return { user:null, reason:"hash_mismatch" };
  }
  let mismatch = 0;
  for (let i = 0; i < calculated.length; i++) {
    mismatch |= calculated.charCodeAt(i) ^ received.charCodeAt(i);
  }
  if (mismatch) return { user:null, reason:"hash_mismatch" };

  let user;
  try { user = JSON.parse(p.get("user") || "null"); }
  catch { return { user:null, reason:"user_data_invalid" }; }
  if (!user?.id) return { user:null, reason:"user_data_missing" };
  return { user, reason:null };
}

function parseCSV(text) {
  const rows = [];
  let row = [], field = "", quoted = false;
  text = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  if (!rows.length) return [];

  const headers = rows[0].map(x => x.trim().toLowerCase());
  return rows.slice(1)
    .map(r => {
      const o = {};
      headers.forEach((h, i) => o[h] = (r[i] || "").trim());
      return o;
    })
    .filter(o => o.name && !/^(0|false|no|yo‘q)$/i.test(o.active || ""))
    .map(o => ({
      name: clean(o.name, 100),
      price: Number(String(o.price || "").replace(/[^0-9.]/g, ""))
    }))
    .filter(o => o.name && Number.isSafeInteger(o.price) && o.price > 0);
}

async function catalogFromUrl(url) {
  const response = await fetch(url, {
    headers: { "Accept":"text/csv" },
    cf: { cacheTtl:60, cacheEverything:true }
  });
  if (!response.ok) throw new Error("catalog_unavailable");
  const rows = parseCSV(await response.text());
  if (!rows.length) throw new Error("catalog_empty");
  return new Map(rows.map(p => [p.name.toLocaleLowerCase("uz"), p]));
}

async function getCatalog(primaryUrl, fallbackUrl) {
  let primaryError = null;
  if (primaryUrl) {
    try { return await catalogFromUrl(primaryUrl); }
    catch (error) { primaryError = error; }
  }
  if (fallbackUrl && fallbackUrl !== primaryUrl) {
    try { return await catalogFromUrl(fallbackUrl); }
    catch (_) {}
  }
  throw primaryError || new Error("catalog_not_configured");
}

async function telegram(token, method, body, json=false) {
  const response = await fetch("https://api.telegram.org/bot" + token + "/" + method, {
    method: "POST",
    headers: json ? { "Content-Type":"application/json" } : undefined,
    body: json ? JSON.stringify(body) : body
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.ok) {
    const error = new Error("telegram_" + method + "_failed");
    error.httpStatus = response.status;
    error.telegramErrorCode = Number.isInteger(data?.error_code) ? data.error_code : null;
    throw error;
  }
  return data.result;
}

async function answerCallback(token, callbackId, text) {
  try {
    await telegram(token, "answerCallbackQuery", {
      callback_query_id: callbackId,
      text,
      show_alert: false
    }, true);
  } catch (_) {}
}

async function handleCallback(update, env) {
  const query = update.callback_query;
  if (!query) return;
  if (String(query.from?.id) !== String(env.OWNER_ID)) {
    await answerCallback(env.BOT_TOKEN, query.id, "Bu amal faqat administrator uchun.");
    return;
  }
  const match = /^(packing|shipping|delivered|reject|approve):([A-Z0-9]{8,16})$/.exec(query.data || "");
  if (!match) { await answerCallback(env.BOT_TOKEN, query.id, "Noto‘g‘ri buyurtma."); return; }
  const [, action, orderId] = match;
  const key = "order:" + orderId;
  const raw = await env.ORDERS.get(key);
  if (!raw) { await answerCallback(env.BOT_TOKEN, query.id, "Buyurtma topilmadi yoki muddati tugagan."); return; }
  const order = JSON.parse(raw);
  const next = action === "reject" ? "rejected" : action === "shipping" ? "shipping" : action === "delivered" ? "delivered" : "packing";
  const allowed = { pending:["packing","rejected"], packing:["shipping"], shipping:["delivered"] };
  if (!(allowed[order.status] || []).includes(next)) {
    await answerCallback(env.BOT_TOKEN, query.id, "Bu bosqichdan keyingi amal mavjud emas."); return;
  }
  order.status = next;
  order.updatedAt = new Date().toISOString();
  await env.ORDERS.put(key, JSON.stringify(order), { expirationTtl: ORDER_TTL });
  const labels = {
    packing:"📦 <b>Buyurtmangiz yig‘ilmoqda.</b> Mahsulotlaringiz tayyorlanmoqda.",
    shipping:"🚚 <b>Buyurtmangiz dostavka qilinmoqda.</b> Tez orada yetib boradi.",
    delivered:"🎉 <b>Buyurtmangiz yetib keldi!</b> Xaridingiz uchun rahmat.",
    rejected:"❌ <b>Buyurtmangiz rad etildi.</b> To‘lov yoki chek bo‘yicha aniqlik kerak. Do‘kon bilan bog‘laning."
  };
  const keyboard = next === "packing" ? [[{text:"🚚 Dostavkaga chiqarish",callback_data:"shipping:"+orderId}]] :
    next === "shipping" ? [[{text:"✅ Yetkazildi",callback_data:"delivered:"+orderId}]] : [];
  if (query.message?.photo) {
    try { await telegram(env.BOT_TOKEN,"editMessageCaption",{
      chat_id:query.message.chat.id,message_id:query.message.message_id,
      caption:((query.message.caption||("KIYIM "+orderId))+"\n\n"+labels[next].replace(/<[^>]+>/g,"")).slice(0,1024),
      parse_mode:"HTML",reply_markup:{inline_keyboard:keyboard}
    },true); } catch (_) {}
  }
  let notified=true;
  try {
    const form=new FormData();
    form.append("chat_id",String(order.customer.telegramId));
    form.append("text","🧵 <b>KIYIM — Buyurtma "+esc(orderId)+"</b>\n\n"+labels[next]+"\n\nHolat: <b>"+({packing:"Yig‘ilmoqda",shipping:"Dostavkada",delivered:"Yetkazildi",rejected:"Rad etildi"}[next])+"</b>");
    form.append("parse_mode","HTML");
    await telegram(env.BOT_TOKEN,"sendMessage",form);
    order.customerNotified=true;
  } catch (_) { notified=false; order.customerNotified=false; }
  await env.ORDERS.put(key,JSON.stringify(order),{expirationTtl:ORDER_TTL});
  await answerCallback(env.BOT_TOKEN,query.id,notified?"Holat saqlandi, mijozga xabar yuborildi.":"Holat saqlandi, lekin mijozga xabar yuborilmadi.");
}

async function handleContact(update, env) {
  const message=update.message, contact=message?.contact, sender=message?.from;
  if (!contact || !sender?.id || !env.ORDERS) return;
  if (contact.user_id && String(contact.user_id)!==String(sender.id)) return;
  const key="customer:"+sender.id;
  let profile={};
  try { profile=JSON.parse(await env.ORDERS.get(key)||"{}"); } catch (_) {}
  profile.telegramId=sender.id;
  profile.username=clean(sender.username,64);
  profile.name=clean([sender.first_name,sender.last_name].filter(Boolean).join(" ")||profile.name,80);
  profile.phone=clean(contact.phone_number,30);
  profile.phoneVerified=true;
  profile.updatedAt=new Date().toISOString();
  await env.ORDERS.put(key,JSON.stringify(profile),{expirationTtl:ORDER_TTL});
  const form=new FormData();
  form.append("chat_id",String(sender.id));
  form.append("text","✅ Telefon raqamingiz Kiyim profilingizga saqlandi.");
  try { await telegram(env.BOT_TOKEN,"sendMessage",form); } catch (_) {}
}

async function handleWebhook(request, env) {
  if (!env.WEBHOOK_SECRET || !env.BOT_TOKEN || !env.OWNER_ID || !env.ORDERS) {
    return new Response("Webhook is not configured", { status:500 });
  }
  if (request.headers.get("X-Telegram-Bot-Api-Secret-Token") !== env.WEBHOOK_SECRET) {
    return new Response("Forbidden", { status:403 });
  }

  let update;
  try { update = await request.json(); }
  catch { return new Response("Bad Request", { status:400 }); }

  try {
    if (update.callback_query) await handleCallback(update, env);
    if (update.message?.contact) await handleContact(update, env);
    return new Response("OK");
  } catch (_) {
    // Return 200 to Telegram to avoid endless retries of a malformed/failed update.
    return new Response("OK");
  }
}

async function getMe(request, env, cors) {
  const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{...cors,"Content-Type":"application/json; charset=utf-8"}});
  if(!env.BOT_TOKEN||!env.ORDERS) return json({ok:false,error:"worker_not_configured"},500);
  try {
    const body=await request.json();
    const auth=await verifyTelegram(body.initData,env.BOT_TOKEN);
    if(!auth.user?.id) return json({ok:false,error:"telegram_auth_failed",reason:auth.reason},401);
    const id=String(auth.user.id);
    let profile={};
    try { profile=JSON.parse(await env.ORDERS.get("customer:"+id)||"{}"); } catch (_) {}
    const ids=await env.ORDERS.get("customer-orders:"+id,{type:"json"})||[];
    const orders=[];
    for(const oid of ids.slice(0,50)){
      try { const raw=await env.ORDERS.get("order:"+oid); if(raw) orders.push(JSON.parse(raw)); } catch (_) {}
    }
    orders.sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)));
    return json({ok:true,profile:{...profile,name:profile.name||[auth.user.first_name,auth.user.last_name].filter(Boolean).join(" "),username:auth.user.username||profile.username||"",telegramId:id},orders});
  } catch (_) { return json({ok:false,error:"profile_load_failed"},500); }
}

async function createOrder(request, env, cors) {
  const json = (data, status=200) => new Response(JSON.stringify(data), {
    status,
    headers: { ...cors, "Content-Type":"application/json; charset=utf-8" }
  });

  if (!env.BOT_TOKEN || !env.OWNER_ID || !env.ORDERS) {
    return json({ ok:false, error:"worker_not_configured" }, 500);
  }

  try {
    const form = await request.formData();
    const auth = await verifyTelegram(form.get("initData"), env.BOT_TOKEN);
    if (!auth.user?.id) {
      return json({ ok:false, error:"telegram_auth_failed", reason:auth.reason }, 401);
    }
    const user = auth.user;

    const receipt = form.get("receipt");
    if (!(receipt instanceof File) || receipt.size === 0) return json({ ok:false, error:"receipt_required" }, 400);
    if (!IMAGE_TYPES.has(receipt.type)) return json({ ok:false, error:"receipt_must_be_image" }, 415);
    if (receipt.size > MAX_FILE) return json({ ok:false, error:"receipt_too_large" }, 413);

    let order;
    try { order = JSON.parse(form.get("order") || "{}"); }
    catch { return json({ ok:false, error:"invalid_order" }, 400); }

    const customer = order.customer || {};
    const customerName = clean(customer.name, 80);
    const phone = clean(customer.phone, 30);
    const address = clean(customer.address, 250);
    if (!customerName || !phone || !address) return json({ ok:false, error:"customer_details_required" }, 400);
    if (!Array.isArray(order.items) || order.items.length < 1 || order.items.length > 20) {
      return json({ ok:false, error:"invalid_items" }, 400);
    }

    // Trust the published catalogue, not browser-supplied prices.
    const catalog = await getCatalog(
      env.PRODUCTS_CSV_URL,
      env.PRODUCTS_FALLBACK_URL || "https://misterxcoder.github.io/Kiyim/products.csv"
    );
    const items = [];
    for (const raw of order.items) {
      const name = clean(raw?.name, 100);
      const size = clean(raw?.size, 20);
      const qty = Number(raw?.qty);
      if (!name || !Number.isInteger(qty) || qty < 1 || qty > 20) {
        return json({ ok:false, error:"invalid_item" }, 400);
      }
      const product = catalog.get(name.toLocaleLowerCase("uz"));
      if (!product) return json({ ok:false, error:"product_not_found" }, 400);
      items.push({ ...product, size, qty, lineTotal: product.price * qty });
    }

    const total = items.reduce((sum, item) => sum + item.lineTotal, 0);
    if (!Number.isSafeInteger(total) || total <= 0) return json({ ok:false, error:"invalid_total" }, 400);

    const random = crypto.randomUUID().replace(/-/g, "").slice(0, 10).toUpperCase();
    const orderId = "KIYIM" + random;
    const createdAt = new Date().toISOString();
    const storedOrder = {
      id: orderId,
      status: "pending",
      createdAt,
      customer: {
        telegramId: user.id,
        username: clean(user.username, 64),
        name: customerName,
        phone,
        address
      },
      items,
      total,
      currency: "UZS",
      customerNotified: false
    };

    await env.ORDERS.put("order:" + orderId, JSON.stringify(storedOrder), { expirationTtl: ORDER_TTL });
    const customerKey="customer:"+String(user.id);
    let savedProfile={};
    try { savedProfile=JSON.parse(await env.ORDERS.get(customerKey)||"{}"); } catch (_) {}
    savedProfile.telegramId=user.id;
    savedProfile.username=clean(user.username,64);
    savedProfile.name=customerName;
    savedProfile.phone=phone;
    savedProfile.address=address;
    savedProfile.updatedAt=createdAt;
    await env.ORDERS.put(customerKey,JSON.stringify(savedProfile),{expirationTtl:ORDER_TTL});
    const orderIndexKey="customer-orders:"+String(user.id);
    const oldIds=await env.ORDERS.get(orderIndexKey,{type:"json"})||[];
    await env.ORDERS.put(orderIndexKey,JSON.stringify([orderId,...oldIds.filter(x=>x!==orderId)].slice(0,50)),{expirationTtl:ORDER_TTL});

    const lines = items.map((item, i) =>
      (i + 1) + ". " + item.name + " | " + (item.size || "O‘lcham ko‘rsatilmagan") +
      " | " + item.qty + " dona × " + item.price.toLocaleString("uz-UZ") +
      " = " + item.lineTotal.toLocaleString("uz-UZ") + " so‘m"
    );

    const adminText =
      "🧵 <b>YANGI BUYURTMA " + esc(orderId) + "</b>\n\n" +
      "<b>Mahsulotlar:</b>\n" + lines.map(esc).join("\n") +
      "\n\n💰 <b>Jami:</b> " + total.toLocaleString("uz-UZ") + " so‘m" +
      "\n\n👤 <b>Mijoz:</b> " + esc(customerName) +
      "\n📞 <b>Telefon:</b> " + esc(phone) +
      "\n📍 <b>Manzil:</b> " + esc(address) +
      "\n🔗 <b>Telegram:</b> " + (storedOrder.customer.username ? "@" + esc(storedOrder.customer.username) : "username yo‘q") +
      " (ID: " + esc(user.id) + ")" +
      "\n\n🕒 <b>Holat:</b> To‘lov tekshirilmoqda.";

    const keyboard = {
      inline_keyboard: [[
        { text:"📦 Tasdiqlash / yig‘ish", callback_data:"packing:" + orderId },
        { text:"❌ Rad etish", callback_data:"reject:" + orderId }
      ]]
    };

    // Receipt photo carries the admin decision buttons.
    const photoForm = new FormData();
    photoForm.append("chat_id", String(env.OWNER_ID));
    photoForm.append("photo", receipt, "payment-receipt");
    photoForm.append("caption",
      "🧾 <b>" + esc(orderId) + " — yangi to‘lov cheki</b>\n" +
      "💰 Jami: <b>" + total.toLocaleString("uz-UZ") + " so‘m</b>\n" +
      "👤 " + esc(customerName) + "\n" +
      "⚠️ Pul tushganini bank ilovasidan tekshiring."
    );
    photoForm.append("parse_mode", "HTML");
    photoForm.append("reply_markup", JSON.stringify(keyboard));
    await telegram(env.BOT_TOKEN, "sendPhoto", photoForm);

    // Full product/customer details are sent as a separate admin message.
    try {
      const messageForm = new FormData();
      messageForm.append("chat_id", String(env.OWNER_ID));
      messageForm.append("text", adminText);
      messageForm.append("parse_mode", "HTML");
      await telegram(env.BOT_TOKEN, "sendMessage", messageForm);
    } catch (_) {
      // The receipt + order ID + decision buttons were already delivered.
    }

    return json({ ok:true, id:orderId });
  } catch (error) {
    const known = new Set([
      "catalog_not_configured", "catalog_unavailable", "catalog_empty", "product_not_found"
    ]);
    if (known.has(error?.message)) return json({ ok:false, error:error.message }, 503);
    return json({ ok:false, error:"order_delivery_failed" }, 502);
  }
}


const DESIGN_DEFAULTS = {
  logoWidth: 118, logoWordSize: 104, logoRuleSize: 9, logoRuleGap: 18,
  footerCircleSize: 31, footerKSize: 14, footerWordSize: 17, footerGap: 5,
  gold: "#D4A853", background: "#020719", tagline: ""
};
function cleanDesign(input) {
  const out = {};
  const ranges = {
    logoWidth:[70,150], logoWordSize:[40,112], logoRuleSize:[7,16], logoRuleGap:[0,36],
    footerCircleSize:[24,52], footerKSize:[9,26], footerWordSize:[11,30], footerGap:[0,20]
  };
  for (const [key,[min,max]] of Object.entries(ranges)) {
    const n = Number(input?.[key]);
    out[key] = Number.isFinite(n) ? Math.round(Math.min(max,Math.max(min,n))) : DESIGN_DEFAULTS[key];
  }
  for (const key of ["gold","background"]) {
    const value = String(input?.[key] || "");
    out[key] = /^#[0-9a-f]{6}$/i.test(value) ? value : DESIGN_DEFAULTS[key];
  }
  out.tagline = clean(input?.tagline, 90);
  return out;
}
async function designConfig(request, env, cors) {
  const json = (data,status=200) => new Response(JSON.stringify(data), {
    status, headers:{...cors,"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"}
  });
  if (!env.ORDERS || !env.BOT_TOKEN || !env.OWNER_ID) return json({ok:false,error:"worker_not_configured"},500);
  if (request.method === "GET") {
    let settings = DESIGN_DEFAULTS;
    try { settings = cleanDesign(await env.ORDERS.get("site:design",{type:"json"}) || DESIGN_DEFAULTS); } catch (_) {}
    return json({ok:true,settings});
  }
  if (request.method !== "POST") return json({ok:false,error:"method_not_allowed"},405);
  let body;
  try { body = await request.json(); } catch (_) { return json({ok:false,error:"invalid_json"},400); }
  const auth = await verifyTelegram(body.initData,env.BOT_TOKEN);
  if (!auth.user?.id) return json({ok:false,error:"telegram_auth_failed"},401);
  if (String(auth.user.id) !== String(env.OWNER_ID)) return json({ok:false,error:"admin_only"},403);
  if (body.action === "check") return json({ok:true,isAdmin:true});
  if (body.action !== "save") return json({ok:false,error:"invalid_action"},400);
  const settings = cleanDesign(body.settings);
  await env.ORDERS.put("site:design",JSON.stringify(settings));
  return json({ok:true,settings});
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/telegram-webhook") {
      if (request.method !== "POST") return new Response("Method Not Allowed", { status:405 });
      return handleWebhook(request, env);
    }

    if (url.pathname === "/design-config") {
      const allowed=env.ALLOWED_ORIGIN||"";
      const origin=request.headers.get("Origin")||"";
      const cors={"Access-Control-Allow-Origin":allowed,"Access-Control-Allow-Methods":"GET, POST, OPTIONS","Access-Control-Allow-Headers":"content-type","Vary":"Origin"};
      if(!allowed||origin!==allowed) return new Response(JSON.stringify({ok:false,error:"origin_not_allowed"}),{status:403,headers:{...cors,"Content-Type":"application/json"}});
      if(request.method==="OPTIONS") return new Response(null,{status:204,headers:cors});
      return designConfig(request,env,cors);
    }

    if (url.pathname === "/me" && request.method === "POST") {
      const allowed=env.ALLOWED_ORIGIN||"";
      const origin=request.headers.get("Origin")||"";
      const cors={"Access-Control-Allow-Origin":allowed,"Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"content-type","Vary":"Origin"};
      if(!allowed||origin!==allowed) return new Response(JSON.stringify({ok:false,error:"origin_not_allowed"}),{status:403,headers:{...cors,"Content-Type":"application/json"}});
      return getMe(request,env,cors);
    }

    if (url.pathname === "/health" && request.method === "GET") {
      const health = {
        ok:true,
        orderEndpoint: !!(env.BOT_TOKEN && env.OWNER_ID && env.ORDERS),
        webhookEndpoint: !!(env.BOT_TOKEN && env.OWNER_ID && env.WEBHOOK_SECRET && env.ORDERS)
      };

      // Safe live checks: expose bot identity and webhook state, never credentials.
      try {
        const bot = await telegram(env.BOT_TOKEN, "getMe", {}, true);
        const hook = await telegram(env.BOT_TOKEN, "getWebhookInfo", {}, true);
        health.telegram = {
          ok:true,
          botId:bot.id,
          botUsername:bot.username || null,
          webhookUrlMatches:hook.url === url.origin + "/telegram-webhook",
          webhookUrl:hook.url || null,
          pendingUpdates:hook.pending_update_count || 0,
          lastWebhookError:hook.last_error_message || null
        };
      } catch (error) {
        const code = error?.telegramErrorCode || null;
        health.telegram = {
          ok:false,
          stage:error?.message === "telegram_getMe_failed" ? "getMe" : "getWebhookInfo",
          reason:code === 401 ? "bot_token_rejected" :
            code === 404 ? "bot_token_or_api_path_invalid" :
            error?.httpStatus ? "telegram_api_http_error" : "telegram_api_unreachable",
          httpStatus:error?.httpStatus || null,
          telegramErrorCode:code
        };
      }

      return Response.json(health);
    }

    const allowed = env.ALLOWED_ORIGIN || "";
    const origin = request.headers.get("Origin") || "";
    const cors = {
      "Access-Control-Allow-Origin": allowed,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "content-type",
      "Vary": "Origin"
    };

    if (request.method === "OPTIONS") {
      return origin === allowed
        ? new Response(null, { status:204, headers:cors })
        : new Response(null, { status:403 });
    }
    if (request.method !== "POST") {
      return new Response(JSON.stringify({ ok:false, error:"method_not_allowed" }), {
        status:405, headers:{ ...cors, "Content-Type":"application/json" }
      });
    }
    if (!allowed || origin !== allowed) {
      return new Response(JSON.stringify({ ok:false, error:"origin_not_allowed" }), {
        status:403, headers:{ ...cors, "Content-Type":"application/json" }
      });
    }
    return createOrder(request, env, cors);
  }
};
