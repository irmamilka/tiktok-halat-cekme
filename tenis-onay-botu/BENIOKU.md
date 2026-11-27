# @tiebreak.tr WhatsApp Onay Botu

Bu bot, Instagram'da paylaşılacak her içeriği (caps, story, gönderi, yorum) önce senin WhatsApp'ına gönderir. Sen "onay", "iptal" ya da ne değişmesini istediğini yazarsın; bot Claude ile revize edip yeni sürümü geri yollar. Onaylanan metinleri panelden kopyalayıp Instagram'da kendin paylaşırsın.

## WhatsApp'tan kullanılan komutlar

| Yazdığın | Ne olur |
| --- | --- |
| `yeni caps` | Claude yeni bir caps taslağı yazar ve gönderir |
| `yeni story Sinner Alcaraz` | Verdiğin konuda interaktif story taslağı |
| `yeni gönderi` / `yeni yorum` | Gönderi açıklaması veya başkalarına bırakılacak yorum |
| `daha kısa olsun` (her serbest mesaj) | Son gönderilen taslak bu isteğe göre revize edilir |
| `#3 emoji ekle` | Belirli bir taslağı revize eder |
| `onay` / `onay 3` | Taslağı onaylar, paylaşıma hazır metni geri yollar |
| `iptal 3` | Taslağı iptal eder |
| `liste` | Bekleyen taslaklar |
| `göster 3` | Taslağı tekrar gönderir |
| `yardım` | Komut listesi |

Bot yalnızca `OWNER_WHATSAPP` numarasından gelen mesajlara cevap verir.

## Kurulum (yaklaşık 20 dakika)

### 1. Twilio WhatsApp Sandbox
1. [Twilio Console](https://console.twilio.com) → **Messaging → Try it out → Send a WhatsApp message**.
2. Sayfada yazan mesajı (şu an `join twilio-trial`) telefonundan sayfadaki numaraya (şu an **+1 737 250 8034**) WhatsApp ile gönder.
3. Console ana sayfasından **Account SID** ve **Auth Token** değerlerini bir kenara not et. Bunları kimseyle paylaşma, sohbete de yapıştırma.

Not: Sandbox ücretsizdir ama 72 saat mesajlaşmazsan bağlantı düşer; aynı `join` mesajını tekrar atman yeter. Kalıcı kullanım için ileride Twilio'da kendi WhatsApp numaranı (Meta onaylı gönderici) alabilirsin.

### 2. Anthropic API anahtarı
[console.anthropic.com](https://console.anthropic.com) → **API Keys** → yeni anahtar oluştur, birkaç dolar kredi yükle. Her taslak/revizyon birkaç sent tutar.

### 3. Render'da çalıştırma
1. [render.com](https://render.com) → **New → Web Service** → GitHub'daki `tiktok-halat-cekme` deposunu seç.
2. **Branch:** `claude/project-thread-mmq5ej` · **Root Directory:** `tenis-onay-botu`
3. **Build Command:** `npm install` · **Start Command:** `npm start` · **Plan:** Free
4. **Environment** bölümüne şunları ekle:

| Değişken | Değer |
| --- | --- |
| `TWILIO_ACCOUNT_SID` | Twilio'daki Account SID |
| `TWILIO_AUTH_TOKEN` | Twilio'daki Auth Token |
| `TWILIO_WHATSAPP_FROM` | `whatsapp:+17372508034` (Twilio sayfasındaki sandbox numarası, boşluksuz) |
| `OWNER_WHATSAPP` | `whatsapp:+905XXXXXXXXX` (kendi numaran, başında ülke kodu) |
| `ANTHROPIC_API_KEY` | Anthropic anahtarın |
| `PANEL_PASSWORD` | Panel için kendi seçtiğin bir şifre |
| `PUBLIC_URL` | Render'ın verdiği adres, ör. `https://tenis-onay-botu.onrender.com` (ilk deploy'dan sonra ekleyip yeniden başlat) |

5. Deploy bitince adresi tarayıcıda aç; "tenis-onay-botu çalışıyor" yazmalı.

### 4. Twilio'yu bota bağlama
Twilio Console'da aynı WhatsApp sayfasında **Sandbox settings** (yeni arayüzde sayfanın altındaki ayarlar veya "Configure" bölümü):
**When a message comes in:** `https://<render-adresin>/whatsapp` · Method: **POST** → Save.
Bu alanı bulamazsan ekran görüntüsü at, birlikte bulalım.

### 5. Deneme
WhatsApp'tan sandbox numarasına `yardım` yaz. Komut listesi gelirse hazırsın. Sonra `yeni caps` yaz.

## Panel
`https://<render-adresin>/panel` (kullanıcı adı boş, şifre `PANEL_PASSWORD`). Buradan taslak ürettirebilir, kendi taslağını (görsel linkiyle) ekleyebilir ve onaylananları kopyalayabilirsin.

## Bilmen gerekenler
- **Ücretsiz Render 15 dakika boşta kalınca uyur.** İlk mesajın cevabı 30-60 saniye gecikebilir. Ayrıca her yeniden başlatmada taslak geçmişi sıfırlanır (onaylananları paylaştıktan sonra sorun değil). Kalıcı kayıt istersen Render'ın 7 $/ay planı + disk eklenebilir.
- **Instagram'a otomatik paylaşım yapmaz.** Onaylanan metni sen paylaşırsın; başkalarının gönderilerine yorumu da sen elle bırakırsın (otomatik yorum Instagram'da hesap kapatma sebebi).
- Claude güncel skorları bilmez; maç içeriklerinde skor/istatistiği taslağa sen ya da proje sohbetindeki Claude ekler, onaydan önce kontrol et.

## Yerel deneme (isteğe bağlı)
```
npm install
DRY_RUN=1 MOCK_CLAUDE=1 PANEL_PASSWORD=test OWNER_WHATSAPP=whatsapp:+900 npm start
curl -X POST localhost:3000/test/mesaj --data-urlencode "Body=yeni caps"
```
`DRY_RUN=1` mesajları WhatsApp yerine konsola yazar, `MOCK_CLAUDE=1` Claude yerine deneme metni üretir.
