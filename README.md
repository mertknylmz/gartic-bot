# gartic-bot

Birden fazla Gartic.io oyuncusunu **tek bir pencerede** açan küçük bir Electron uygulaması. Her panel ayrı bir oturumdur (ayrı gizli pencere gibi), yani her panel ayrı bir oyuncudur. Üstteki kutuya yazdığın mesaj tüm oyuncuların sohbetinden gönderilir.

## Özellikler

- Tek pencerede ızgara düzeninde 1–15 oyuncu
- Her oyuncuya `names.txt` dosyasından rastgele bir isim verilir ve isim kutusuna otomatik yazılır
- Bir mesaj yaz, Enter'a bas: tüm oyuncular gönderir
- **Grid / Single** düğmesi: tüm oyuncuları ya da tek bir oyuncuyu büyük göster
- Üstteki sekmelerden ya da panelin ⤢ düğmesinden bir oyuncuya geç
- Her panelde ↻ yenile düğmesi
- Tüm paneller için yakınlaştırma (Zoom) ayarı
- Sesler otomatik kapalı

## Gereksinimler

- Windows, macOS ya da Linux
- [Node.js](https://nodejs.org/) 18 veya üstü (npm ile birlikte gelir)

## Kurulum

```powershell
git clone https://github.com/mertknylmz/gartic-bot.git
cd gartic-bot
npm install
```

`npm install`, Electron'u da indirir (ilk seferde birkaç dakika sürebilir).

## İsim listesi (isteğe bağlı)

Proje klasöründe `names.txt` adında bir dosya oluştur ve **her satıra bir isim** yaz:

```
Ahmet
Kedi Avcısı
Pixel_Usta
```

- İsimler karıştırılır ve tekrar etmeden dağıtılır.
- Gartic en fazla 18 karakter kabul eder; daha uzun isimler kesilir.
- Dosya yoksa ya da isim yetmezse `Player1`, `Player2`, … kullanılır.
- `names.txt` git'e eklenmez (`.gitignore` içinde).

## Çalıştırma

```powershell
npm start
```

Açılan pencerede:

1. Üstteki ilk kutuya lobi linkini yapıştır (ör. `https://gartic.io/ABC123`).
2. Yanındaki kutuya oyuncu sayısını yaz (1–15).
3. **Start**'a bas.
4. İsimler kendiliğinden yazılır. Reklam oynayan paneller için birkaç saniye bekle, isim reklam bitince gelir.
5. Her panelde **PLAY**'e bas (bir "insan mısın" doğrulaması çıkarsa onu da kendin geç).
6. Ortadaki mesaj kutusuna yaz ve Enter'a bas: mesaj tüm oyunculardan gönderilir.

Linki ve oyuncu sayısını doğrudan da verebilirsin, o zaman oyuncular hemen açılır:

```powershell
npm start -- https://gartic.io/ABC123 4
```

## Sorun giderme

| Sorun | Çözüm |
| --- | --- |
| Bir panelde isim `User1234` olarak kaldı | Reklamın bitmesini bekle; hâlâ değişmediyse panelin ↻ düğmesine bas. |
| Panel boş ya da takıldı | ↻ ile yenile. |
| İsmi elle değiştirmek istiyorum | Kutuya yazman yeterli; yazdığın anda o panelde otomatik isim durur. |
| Uygulama açılmıyor / hemen kapanıyor | `app/startup.log` dosyasına bak, nerede durduğunu gösterir. `npm install`'ı tekrar çalıştırmayı dene. |

## Eski başlatıcılar

Electron uygulamasından önceki iki yöntem hâlâ duruyor:

- **`npm run launcher -- <link> [sayı]`** (`launcher.js`): Her oyuncu için ayrı bir tarayıcı penceresi açar (`echo-extension` eklentisiyle). Mesajları terminale yazarsın. İlk kullanımdan önce `npm run setup` ile Chromium'u indir.
- **`node gartic-bots.js <link> [sayı] [isim-öneki]`**: Playwright ile botlar açar, mesajları terminalden alır. `HEADLESS=1` ile pencereler gizlenir. Bunun için de önce `npm run setup` gerekir.

## Proje yapısı

```
app/
  main.js        Electron ana süreci: pencereyi açar, names.txt'yi okur
  index.html     Arayüz
  renderer.js    Panelleri kurar, isimleri yazar, mesajları gönderir
  style.css      Görünüm
launcher.js      Eski: ayrı tarayıcı pencereleri
gartic-bots.js   Eski: Playwright botları
echo-extension/  launcher.js'in kullandığı tarayıcı eklentisi
```
