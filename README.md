# mascOT

**Tek bir maskot görselinden, AI ajanının (Claude Code, Codex, Cursor…) senin yerine Lottie animasyonu üretmesi.** Panel yok, After Effects yok, Rive editörü yok. Ajana şunu söylemen yeterli:

> "assets/mascot.png'deki maskotu canlandır: idle'da göz kırpsın, etrafa baksın; bir de konuşma animasyonu yap, Flutter'da kullanacağım."

Ajan görseli inceler, gözleri ve ağzı kendisi bulur, önizlemeyle kontrol eder, Lottie JSON'larını üretip projene bağlar.

## Ne üretiyor

| Klip (preset) | Hareketler |
|---|---|
| `idle` | göz kırpma, etrafa bakınma, nefes, hafif sallanma |
| `talking` | idle + ağız açılıp kapanma |
| `happy` | zıplama, squash & stretch, göz kırpma |
| `listening` | çift göz kırpma, küçük bakınmalar |
| `blink` | sadece göz kırpma |
| `wave` | bir eliyle el sallar |
| `cheer` | iki kol yukarıda tezahürat, küçük zıplamalar |
| `walk` | yürüyüş: kollar ve bacaklar sırayla |
| `run` | koşu: bacaklar kalkar, kollar sallanır, gövde zıplar |
| `dance` | dans: kollar açılır, gövde sağa sola |

Son beş klip kol ve bacak ister. Ajan her uzuv için şunları verir: omuz ya da kalça noktası, kabaca bir çokgen ve kollarda dirsek ile bilek noktaları. Araç bunlarla şunları yapar:
- uzvu görselden keser ve arkada kalan boşluğu doldurur;
- kolu üst kol, ön kol ve el olarak üç kemiğe böler;
- kolu omuzdan bileğe, kolun kendi rengi ve parlaklığıyla yumuşak kıvrılan bir tüp olarak yeniden çizer;
- eli yumruk ve duruş pozlarında fotoğraftaki gibi bırakır;
- avucun açılması gereken pozlarda eli yumuşak bir geçişle çizilmiş, ışıklı bir eldivene çevirir: avuç, iki boğumlu dört parmak ve başparmak. Bu el avucunu açar, işaret ya da zafer işareti yapar, döner ve parmaklarını oynatır.

Böylece kol tek bir sopa gibi dönmez ve hiçbir açıda kesik görünmez: dirsekten bükülür, el bilekten sallanır. Örnek: [examples/brain/rig.json](examples/brain/rig.json)

Çıktılar:
- **`.mascot.json` + `mascot_flutter` paketi (canlı maskot):** Sabit bir döngü değil. Maskot rastgele göz kırpar, etrafa bakar, parmağı gözleriyle takip eder, mikrofon/TTS ses seviyesiyle ağzını oynatır, kodla `happy()`, `bounce()` ve `sleepy` gibi tepkiler verir. Rive'ın state machine'le yaptığı işi, tek PNG'den ve elle hiçbir çalışma yapmadan yapar. Ayrıntılar: [flutter/mascot_flutter](flutter/mascot_flutter/README.md)
- **Lottie `.json`**: Flutter `lottie`, React `lottie-react`, React Native `lottie-react-native` ve web `lottie-web` ile çalışır. Görsel içine gömülü olduğu için tek dosya, ~60–150 KB.
- **Sprite sheet** (opsiyonel): Unity, Godot ve oyunlar için.
- **HTML önizleme**

Tüm klipler kusursuz döngü yapar.

## Görüntüleyici

[web/viewer.html](web/viewer.html): Lottie `.json`, `.mascot.json` ya da Rive `.riv` dosyasını sürükle bırak, hemen oynasın. Kare kaydırıcı, hız ve arka plan seçimi var. Lottie'de görsellerin dosyaya gömülü olup olmadığını (eksiksiz mi) da gösterir. Çalıştırmak için `npm run web` komutunu kullan ve http://localhost:5173/web/viewer.html adresini aç.

## Flutter'da canlı maskot

```dart
final mascot = MascotController();
MascotView(asset: 'assets/mascot/brain.mascot.json', controller: mascot, followPointer: true, onTap: mascot.happy)

mascot.happy();            // zıpla
mascot.talkLevel = 0.7;    // ses seviyesiyle konuş
mascot.lookAt(const Offset(1, 0));
mascot.sleepy = true;
mascot.wave();             // el salla
mascot.cheer();            // tezahürat
mascot.run();              // koş (walk(), dance(), stop())
mascot.handPose = MascotHandPose.fist;   // yumruk; open, point, peace; null = otomatik
```

Örnek uygulama [flutter/mascot_flutter/example](flutter/mascot_flutter/example/lib/main.dart) klasöründe. İçinde beyin maskotu, butonlar ve ses seviyesi slider'ı var.

## Kurulum

### Claude Code (plugin)

```
/plugin marketplace add badirj/mascOT
/plugin install mascot@mascot
```

Plugin, MCP sunucusunu ve ajana iş akışını öğreten `mascot-animation` skill'ini birlikte kurar. İlk çalışmada bağımlılıkları kendisi yükler (Node 18+ gerekir).

### Codex CLI

`~/.codex/config.toml`:

```toml
[mcp_servers.mascot]
command = "npx"
args = ["-y", "github:badirj/mascOT"]
```

İstersen `skills/mascot-animation/SKILL.md` dosyasını `~/.codex/skills/mascot-animation/` altına kopyala.

### Cursor, Windsurf ve diğer MCP istemcileri

```json
{ "mcpServers": { "mascot": { "command": "npx", "args": ["-y", "github:badirj/mascOT"] } } }
```

Windows'ta `npx` doğrudan çalışmazsa `"command": "cmd", "args": ["/c", "npx", "-y", "github:badirj/mascOT"]` kullan.

## MCP araçları

| Araç | Ne yapar |
|---|---|
| `mascot_inspect` | Görseli 0.1'lik ızgarayla ajana gösterir; boyutu ve dolu alanı döner |
| `mascot_preview_regions` | Ajanın tahmin ettiği göz/ağız elipslerini görselin üstüne çizer, ajan düzeltir |
| `mascot_preview_parts` | Kol ve bacak çokgenlerini çizer, uzuvları keser; boşluk doldurulmuş hâli ve tezahürat/koşu pozlarını gösterir |
| `mascot_animate` | Lottie, `.mascot.json`, sprite ve HTML dosyalarını yazar; her klip için anahtar kare özeti döner |

## Nasıl çalışıyor

Gövde, ayak noktasından pivotlanan bir null layer'dır; nefes, sallanma, squash ve zıplama bunun üzerinden yapılır. Göz kapakları, göz elipsiyle maskelenmiş vektör şekillerdir ve renkleri görselden otomatik alınır. Bakınma, göz içeriğinin alpha matte ile kaydırılmış bir kopyasıdır. Ağız da maskelenmiş vektör şekillerden oluşur. Önizleme PNG'leri aynı rig'den SVG ile render edildiği için Lottie'nin birebir aynısını gösterir.

## Geliştirme

```powershell
npm install
```
```powershell
npm test
```

`npm test`, örnek bir maskot çizer, MCP sunucusunu başlatır, üç aracı bir ajan gibi çağırır ve çıktıları `examples/out/` klasörüne yazar.

`web/` klasöründe tarayıcıdan elle kullanılabilen bir editör de var (WebGL, mikrofonla dudak senkronu). Çalıştırmak için `npm run web` komutunu kullan ve http://localhost:5173/web/ adresini aç.

## Klasörler

- `core/animator.js`: döngülü animasyon eğrileri (editör ve MCP ortak kullanır)
- `mcp/`: MCP sunucusu, Lottie yazıcı, SVG render
- `flutter/mascot_flutter/`: canlı maskot paketi ve örnek uygulama
- `examples/brain/`: beyin maskotu, üretilmiş Lottie ve `.mascot.json` dosyaları
- `skills/mascot-animation/`: ajan için iş akışı ve Flutter/React entegrasyonu
- `.claude-plugin/`, `.mcp.json`: Claude Code plugin tanımı
- `web/`: elle kullanım için editör
