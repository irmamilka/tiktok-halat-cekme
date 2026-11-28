// @tiebreak.tr icerik onay botu
// Taslaklari WhatsApp'tan sahibine gonderir, "onay" / "iptal" / revizyon mesajlarini alir.
// Revizyonlari ve yeni taslaklari Claude API ile uretir.

const fs = require("fs");
const path = require("path");
const express = require("express");
const twilio = require("twilio");
const Anthropic = require("@anthropic-ai/sdk");

const {
  TWILIO_ACCOUNT_SID,
  TWILIO_AUTH_TOKEN,
  TWILIO_WHATSAPP_FROM = "whatsapp:+17372508034",
  OWNER_WHATSAPP, // ornek: whatsapp:+905xxxxxxxxx
  ANTHROPIC_API_KEY,
  PANEL_PASSWORD,
  PUBLIC_URL, // ornek: https://tenis-onay-botu.onrender.com
  PORT = 3000,
  DRY_RUN, // "1" ise WhatsApp'a gercekten gondermez, konsola yazar (yerel test icin)
} = process.env;

const MODEL = "claude-opus-5-5";
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, "data.json");

// ---------- Kayit ----------
function load() {
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
  } catch {
    return { nextId: 1, drafts: [], activeId: null };
  }
}
let db = load();
function save() {
  fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2));
}
const findDraft = (id) => db.drafts.find((d) => d.id === Number(id));
// Numara verilmezse: aktif taslak hala bekliyorsa o, degilse en son bekleyen taslak
function targetDraft(id) {
  if (id) return findDraft(id);
  const active = findDraft(db.activeId);
  if (active && active.durum === "bekliyor") return active;
  return db.drafts.filter((d) => d.durum === "bekliyor").pop();
}

// ---------- WhatsApp ----------
let tw = null;
try {
  if (TWILIO_ACCOUNT_SID && TWILIO_AUTH_TOKEN) tw = twilio(TWILIO_ACCOUNT_SID.trim(), TWILIO_AUTH_TOKEN.trim());
} catch (e) {
  console.error(
    "TWILIO AYARI HATALI: TWILIO_ACCOUNT_SID 'AC' ile baslamali (Twilio Console ana sayfasindaki Account SID). " +
      "API Key SID (SK...) kullanilmaz. Hata: " + e.message
  );
}

async function sendWhatsApp(body, mediaUrl) {
  const chunks = [];
  for (let i = 0; i < body.length; i += 1500) chunks.push(body.slice(i, i + 1500));
  for (let i = 0; i < chunks.length; i++) {
    const msg = { from: TWILIO_WHATSAPP_FROM, to: OWNER_WHATSAPP, body: chunks[i] };
    if (i === 0 && mediaUrl) msg.mediaUrl = [mediaUrl];
    if (DRY_RUN === "1" || !tw) {
      console.log("[WHATSAPP]", JSON.stringify(msg));
    } else {
      await tw.messages.create(msg);
    }
  }
}

const TUR_ADI = { caps: "Caps", story: "Story", gonderi: "Gönderi", yorum: "Yorum" };

function formatDraft(d) {
  const lines = [
    `📝 *Taslak #${d.id}* (${TUR_ADI[d.tur] || d.tur}, sürüm ${d.versions.length})`,
    "",
    d.metin,
  ];
  if (d.hashtagler) lines.push("", d.hashtagler);
  if (d.gorselFikri) lines.push("", `🎨 Görsel: ${d.gorselFikri}`);
  if (d.kaynak) lines.push("", `🔗 Kaynak: ${d.kaynak}`);
  lines.push(
    "",
    `Yanıt: *onay ${d.id}* · *iptal ${d.id}* · ya da ne değişsin yaz (ör. "daha kısa olsun").`
  );
  return lines.join("\n");
}

async function sendDraft(d) {
  db.activeId = d.id;
  save();
  await sendWhatsApp(formatDraft(d), d.gorselUrl || undefined);
}

function addDraft({ tur = "gonderi", metin, hashtagler = "", gorselFikri = "", gorselUrl = "", kaynak = "" }) {
  const d = {
    id: db.nextId++,
    tur,
    metin,
    hashtagler,
    gorselFikri,
    gorselUrl,
    kaynak,
    durum: "bekliyor",
    versions: [],
    olusturma: new Date().toISOString(),
  };
  d.versions.push({ metin, hashtagler, gorselFikri, tarih: d.olusturma });
  db.drafts.push(d);
  save();
  return d;
}

// ---------- Claude ----------
const claude = ANTHROPIC_API_KEY ? new Anthropic({ apiKey: ANTHROPIC_API_KEY }) : null;

const SYSTEM = `Sen @tiebreak.tr adlı Türkçe tenis Instagram sayfasının içerik editörüsün.
Ton: esprili, samimi, tenis bilgisi sağlam; hakaret, küfür ve oyunculara kişisel saldırı yok.
Emin olmadığın güncel skor, tarih veya istatistik uydurma; bilmiyorsan genel ve zamandan bağımsız yaz.
Gerçek fotoğraf yerine özgün çizim/AI görsel öner (telif riski olmasın).
Caps: kısa üst/alt yazı formatında. Story: Instagram anket/quiz/kaydırıcı/soru çıkartmasına uygun soru ve seçenekler.
Gönderi: açıklama metni, 5-8 hashtag. Yorum: başka hesapların gönderisine elle bırakılacak 1-2 cümlelik yorum.`;

const SCHEMA = {
  type: "object",
  properties: {
    metin: { type: "string", description: "Paylaşılacak metin (caps yazısı, story metni ve seçenekleri, açıklama veya yorum)" },
    hashtagler: { type: "string", description: "Boşlukla ayrılmış hashtagler; yorum için boş" },
    gorselFikri: { type: "string", description: "Görselin kısa tarifi; yorum için boş" },
  },
  required: ["metin", "hashtagler", "gorselFikri"],
  additionalProperties: false,
};

async function askClaude(prompt) {
  if (process.env.MOCK_CLAUDE === "1") {
    return { metin: "[deneme] " + prompt.split("\n").pop(), hashtagler: "#tenis #tiebreak", gorselFikri: "deneme görseli" };
  }
  if (!claude) throw new Error("ANTHROPIC_API_KEY tanımlı değil");
  const res = await claude.beta.messages.create({
    model: MODEL,
    max_tokens: 4000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: SYSTEM,
    output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
    messages: [{ role: "user", content: prompt }],
  });
  if (res.stop_reason === "refusal") throw new Error("Claude bu isteği reddetti");
  const text = res.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  return JSON.parse(text);
}

async function generateDraft(tur, konu) {
  const out = await askClaude(
    `Yeni bir ${TUR_ADI[tur] || tur} taslağı yaz.${konu ? ` Konu: ${konu}` : " Konuyu sen seç, zamandan bağımsız olsun."}`
  );
  return addDraft({ tur, ...out });
}

async function reviseDraft(d, istek) {
  const out = await askClaude(
    `Aşağıdaki ${TUR_ADI[d.tur] || d.tur} taslağını sayfa sahibinin isteğine göre revize et. Yalnızca istenen değişikliği yap.

Mevcut metin:
${d.metin}

Hashtagler: ${d.hashtagler || "-"}
Görsel fikri: ${d.gorselFikri || "-"}

İstek: ${istek}`
  );
  Object.assign(d, out);
  d.durum = "bekliyor";
  d.versions.push({ ...out, istek, tarih: new Date().toISOString() });
  save();
  return d;
}

// ---------- Komutlar ----------
const HELP = `Komutlar:
• *onay* veya *onay 3* → taslağı onayla
• *iptal 3* → taslağı iptal et
• *liste* → bekleyen taslaklar
• *göster 3* → taslağı tekrar gönder
• *yeni caps* / *yeni story* / *yeni gönderi* / *yeni yorum* (+ isteğe bağlı konu)
• Başka her mesaj → aktif taslağa revizyon olarak uygulanır. Belirli taslak için başa #3 yaz.`;

const norm = (s) => s.toLocaleLowerCase("tr").trim();

async function handleMessage(raw) {
  const text = raw.trim();
  const t = norm(text);
  let m;

  if (["yardım", "yardim", "help", "?"].includes(t)) return sendWhatsApp(HELP);

  if ((m = t.match(/^(onay|onayla|ok|tamam)\s*#?(\d+)?$/))) {
    const d = targetDraft(m[2]);
    if (!d) return sendWhatsApp("Onaylanacak taslak bulamadım. *liste* yazarak bakabilirsin.");
    d.durum = "onaylandi";
    d.onayTarihi = new Date().toISOString();
    save();
    return sendWhatsApp(
      `✅ Taslak #${d.id} onaylandı. Paylaşıma hazır metin:\n\n${d.metin}${d.hashtagler ? "\n\n" + d.hashtagler : ""}`
    );
  }

  if ((m = t.match(/^(iptal|sil|reddet)\s*#?(\d+)?$/))) {
    const d = targetDraft(m[2]);
    if (!d) return sendWhatsApp("İptal edilecek taslak bulamadım.");
    d.durum = "iptal";
    save();
    return sendWhatsApp(`🗑️ Taslak #${d.id} iptal edildi.`);
  }

  if (t === "liste") {
    const bekleyen = db.drafts.filter((d) => d.durum === "bekliyor");
    if (!bekleyen.length) return sendWhatsApp("Bekleyen taslak yok. *yeni caps* yazarak bir tane isteyebilirsin.");
    return sendWhatsApp(
      "Bekleyen taslaklar:\n" +
        bekleyen.map((d) => `#${d.id} ${TUR_ADI[d.tur] || d.tur}: ${d.metin.slice(0, 60)}…`).join("\n")
    );
  }

  if ((m = t.match(/^(göster|goster)\s*#?(\d+)$/))) {
    const d = findDraft(m[2]);
    if (!d) return sendWhatsApp("Bu numarada taslak yok.");
    return sendDraft(d);
  }

  if ((m = text.match(/^yeni\s+(caps|story|gönderi|gonderi|yorum)\b\s*(.*)$/i))) {
    const tur = norm(m[1]).replace("gönderi", "gonderi");
    await sendWhatsApp("⏳ Taslak hazırlıyorum…");
    const d = await generateDraft(tur, m[2]);
    return sendDraft(d);
  }

  // Revizyon
  let hedefId = db.activeId;
  let istek = text;
  if ((m = text.match(/^#(\d+)\s+([\s\S]+)$/))) {
    hedefId = m[1];
    istek = m[2];
  }
  const d = findDraft(hedefId);
  if (!d) return sendWhatsApp("Revize edilecek aktif taslak yok.\n\n" + HELP);
  await sendWhatsApp(`✏️ Taslak #${d.id} revize ediliyor…`);
  await reviseDraft(d, istek);
  return sendDraft(d);
}

// ---------- Sunucu ----------
const app = express();
app.use(express.urlencoded({ extended: false }));
app.use(express.json());

app.get("/", (_req, res) => res.send("tenis-onay-botu çalışıyor"));

// Twilio gelen WhatsApp mesajlari
app.post("/whatsapp", async (req, res) => {
  if (DRY_RUN !== "1") {
    const sig = req.get("X-Twilio-Signature") || "";
    const url = `${PUBLIC_URL}/whatsapp`;
    if (!twilio.validateRequest(TWILIO_AUTH_TOKEN, sig, url, req.body)) {
      return res.status(403).send("imza geçersiz");
    }
  }
  // Twilio'ya hemen cevap ver, isi arkada yap
  res.type("text/xml").send("<Response></Response>");
  if (req.body.From !== OWNER_WHATSAPP) {
    console.log("Sahibi olmayan numaradan mesaj yok sayıldı");
    return;
  }
  try {
    await handleMessage(req.body.Body || "");
  } catch (e) {
    console.error(e);
    await sendWhatsApp(`⚠️ Bir hata oldu: ${e.message}`).catch(() => {});
  }
});

// Panel ve API icin sifre
function auth(req, res, next) {
  if (!PANEL_PASSWORD) return res.status(500).send("PANEL_PASSWORD tanımlı değil");
  const bearer = (req.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const basic = (req.get("Authorization") || "").startsWith("Basic ")
    ? Buffer.from(req.get("Authorization").slice(6), "base64").toString().split(":").slice(1).join(":")
    : null;
  if (bearer === PANEL_PASSWORD || basic === PANEL_PASSWORD) return next();
  res.set("WWW-Authenticate", 'Basic realm="panel"').status(401).send("Şifre gerekli");
}

// Dışarıdan taslak ekleme (panel ve ileride Claude thread'i için)
app.post("/api/taslak", auth, async (req, res) => {
  const { metin } = req.body;
  if (!metin) return res.status(400).json({ hata: "metin gerekli" });
  const d = addDraft(req.body);
  try {
    await sendDraft(d);
    res.json({ ok: true, id: d.id });
  } catch (e) {
    res.status(500).json({ hata: e.message, id: d.id });
  }
});

app.post("/api/uret", auth, async (req, res) => {
  try {
    const d = await generateDraft(req.body.tur || "caps", req.body.konu || "");
    await sendDraft(d);
    res.json({ ok: true, id: d.id });
  } catch (e) {
    res.status(500).json({ hata: e.message });
  }
});

app.get("/api/taslaklar", auth, (_req, res) => res.json(db.drafts.slice().reverse()));

app.get("/panel", auth, (_req, res) => res.sendFile(path.join(__dirname, "panel.html")));

// Yerel test: WhatsApp mesajini taklit et (yalnizca DRY_RUN=1)
if (DRY_RUN === "1") {
  app.post("/test/mesaj", async (req, res) => {
    try {
      await handleMessage(req.body.Body || "");
      res.json({ ok: true, drafts: db.drafts });
    } catch (e) {
      res.status(500).json({ hata: e.message });
    }
  });
}

process.on("unhandledRejection", (e) => console.error("Yakalanmamış hata:", e));

app.listen(PORT, () => console.log(`tenis-onay-botu ${PORT} portunda`));
