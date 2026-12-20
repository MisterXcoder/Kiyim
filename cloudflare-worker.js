/*
 * KIYIM — Telegram Mini App order receiver (Cloudflare Worker)
 *
 * Required Worker settings:
 *   BOT_TOKEN        Secret  — BotFather token (never expose in frontend)
 *   OWNER_ID         Variable — admin's numeric Telegram user ID
 *   ALLOWED_ORIGIN   Variable — https://misterxcoder.github.io
 *   PRODUCTS_CSV_URL Variable — published Google Sheets CSV URL (same as config.js sheetUrl)
 *
 * POST multipart/form-data:
 *   initData: Telegram WebApp initData
 *   order: { items:[{name,size,qty}], customer:{name,phone,address} }
 *   receipt: image file (JPEG/PNG/WebP, <= 8 MB)
 */

const MAX_FILE = 8 * 1024 * 1024;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const clean = (v, max=200) => String(v ?? "").trim().slice(0,max);

async function sign(key, data) {
  const cryptoKey = await crypto.subtle.importKey("raw", key, {name:"HMAC",hash:"SHA-256"}, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(data)));
}
async function verifyTelegram(initData, token) {
  if (!initData || !token) return null;
  const p = new URLSearchParams(initData);
  const received = p.get("hash");
  const authDate = Number(p.get("auth_date"));
  const now = Math.floor(Date.now()/1000);
  if (!received || !Number.isFinite(authDate) || authDate > now+30 || now-authDate > 600) return null;
  p.delete("hash");
  const check = [...p.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>k+"="+v).join("\n");
  const secret = await sign(new TextEncoder().encode("WebAppData"), token);
  const calculated = [...await sign(secret, check)].map(b=>b.toString(16).padStart(2,"0")).join("");
  if (calculated.length !== received.length) return null;
  let mismatch=0; for(let i=0;i<calculated.length;i++) mismatch |= calculated.charCodeAt(i)^received.charCodeAt(i);
  if(mismatch) return null;
  try { return JSON.parse(p.get("user") || "null"); } catch { return null; }
}
function parseCSV(text) {
  const rows=[]; let row=[], field="", quoted=false;
  text=text.replace(/^\uFEFF/,"");
  for(let i=0;i<text.length;i++){const c=text[i];
    if(quoted){if(c==='"'&&text[i+1]==='"'){field+='"';i++;}else if(c==='"')quoted=false;else field+=c;}
    else if(c==='"')quoted=true;
    else if(c===","){row.push(field);field="";}
    else if(c==="\n"||c==="\r"){if(c==="\r"&&text[i+1]==="\n")i++;row.push(field);rows.push(row);row=[];field="";}
    else field+=c;
  }
  if(field||row.length){row.push(field);rows.push(row);}
  if(!rows.length)return[];
  const heads=rows[0].map(x=>x.trim().toLowerCase());
  return rows.slice(1).map(r=>{const o={};heads.forEach((h,i)=>o[h]=(r[i]||"").trim());return o;})
    .filter(o=>o.name&&!/^(0|false|no|yo‘q)$/i.test(o.active||""))
    .map(o=>({name:clean(o.name,100),price:Number(String(o.price||"").replace(/[^0-9.]/g,""))}))
    .filter(o=>o.name&&Number.isSafeInteger(o.price)&&o.price>0);
}
async function getCatalog(url) {
  if(!url) throw new Error("catalog_not_configured");
  const response=await fetch(url,{headers:{"Accept":"text/csv"},cf:{cacheTtl:60,cacheEverything:true}});
  if(!response.ok) throw new Error("catalog_unavailable");
  const rows=parseCSV(await response.text());
  if(!rows.length) throw new Error("catalog_empty");
  return new Map(rows.map(p=>[p.name.toLocaleLowerCase("uz"),p]));
}
async function telegramRequest(token, method, body) {
  const r=await fetch("https://api.telegram.org/bot"+token+"/"+method,{method:"POST",body});
  const data=await r.json().catch(()=>null);
  if(!r.ok||!data?.ok) throw new Error("telegram_delivery_failed");
  return data;
}
export default {
 async fetch(request, env) {
  const origin=request.headers.get("Origin")||"";
  const allowed=env.ALLOWED_ORIGIN||"";
  const cors={"Access-Control-Allow-Origin":allowed,"Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"content-type","Vary":"Origin"};
  const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{...cors,"Content-Type":"application/json; charset=utf-8"}});
  if(request.method==="OPTIONS") return origin===allowed?new Response(null,{status:204,headers:cors}):new Response(null,{status:403});
  if(request.method!=="POST") return json({ok:false,error:"method_not_allowed"},405);
  if(!allowed||origin!==allowed) return json({ok:false,error:"origin_not_allowed"},403);
  if(!env.BOT_TOKEN||!env.OWNER_ID||!env.PRODUCTS_CSV_URL) return json({ok:false,error:"worker_not_configured"},500);
  try {
    const form=await request.formData();
    const user=await verifyTelegram(form.get("initData"),env.BOT_TOKEN);
    if(!user?.id) return json({ok:false,error:"telegram_auth_failed"},401);
    const receipt=form.get("receipt");
    if(!(receipt instanceof File)||receipt.size===0) return json({ok:false,error:"receipt_required"},400);
    if(!IMAGE_TYPES.has(receipt.type)) return json({ok:false,error:"receipt_must_be_image"},415);
    if(receipt.size>MAX_FILE) return json({ok:false,error:"receipt_too_large"},413);

    let order; try { order=JSON.parse(form.get("order")||"{}"); } catch { return json({ok:false,error:"invalid_order"},400); }
    const customer=order.customer||{};
    const customerName=clean(customer.name,80), phone=clean(customer.phone,30), address=clean(customer.address,250);
    if(!customerName||!phone||!address) return json({ok:false,error:"customer_details_required"},400);
    if(!Array.isArray(order.items)||order.items.length<1||order.items.length>20) return json({ok:false,error:"invalid_items"},400);

    // Prices are looked up from the published sheet on the server, never trusted from the browser.
    const catalog=await getCatalog(env.PRODUCTS_CSV_URL);
    const items=[];
    for(const raw of order.items){
      const name=clean(raw?.name,100), size=clean(raw?.size,20), qty=Number(raw?.qty);
      if(!name||!Number.isInteger(qty)||qty<1||qty>20) return json({ok:false,error:"invalid_item"},400);
      const product=catalog.get(name.toLocaleLowerCase("uz"));
      if(!product) return json({ok:false,error:"product_not_found"},400);
      items.push({...product,size,qty,lineTotal:product.price*qty});
    }
    const total=items.reduce((sum,item)=>sum+item.lineTotal,0);
    if(!Number.isSafeInteger(total)||total<=0) return json({ok:false,error:"invalid_total"},400);

    const orderId="KIYIM-"+Date.now().toString(36).toUpperCase();
    const fullLines=items.map((p,i)=>(i+1)+". "+p.name+" | "+(p.size||"O‘lcham ko‘rsatilmagan")+" | "+p.qty+" dona × "+p.price.toLocaleString("uz-UZ")+" = "+p.lineTotal.toLocaleString("uz-UZ")+" so‘m");
    const username=user.username?"@"+clean(user.username,64):"yo‘q";
    const adminText=
      "🧵 <b>YANGI BUYURTMA "+esc(orderId)+"</b>\n\n"+
      "<b>Mahsulotlar:</b>\n"+fullLines.map(esc).join("\n")+
      "\n\n💰 <b>Jami:</b> "+total.toLocaleString("uz-UZ")+" so‘m"+
      "\n\n👤 <b>Mijoz:</b> "+esc(customerName)+
      "\n📞 <b>Telefon:</b> "+esc(phone)+
      "\n📍 <b>Manzil:</b> "+esc(address)+
      "\n🔗 <b>Telegram:</b> "+esc(username)+" (ID: "+esc(user.id)+")"+
      "\n\n💳 Chek biriktirilgan. Pul tushganini bank ilovasidan tekshiring.";
    const caption="🧾 <b>"+esc(orderId)+" — yangi to‘lov cheki</b>\n💰 Jami: <b>"+total.toLocaleString("uz-UZ")+" so‘m</b>\n👤 "+esc(customerName)+"\n📞 "+esc(phone);
    const photoForm=new FormData();
    photoForm.append("chat_id",String(env.OWNER_ID));
    photoForm.append("photo",receipt,"payment-receipt");
    photoForm.append("caption",caption);
    photoForm.append("parse_mode","HTML");
    await telegramRequest(env.BOT_TOKEN,"sendPhoto",photoForm);

    const msgForm=new FormData();
    msgForm.append("chat_id",String(env.OWNER_ID));
    msgForm.append("text",adminText);
    msgForm.append("parse_mode","HTML");
    await telegramRequest(env.BOT_TOKEN,"sendMessage",msgForm);
    return json({ok:true,id:orderId});
  } catch(error) {
    const known=new Set(["catalog_not_configured","catalog_unavailable","catalog_empty","product_not_found"]);
    if(known.has(error?.message)) return json({ok:false,error:error.message},503);
    return json({ok:false,error:"order_delivery_failed"},502);
  }
 }
};
