const fs = require('fs');

const URL_ = 'https://metaforge.app/rob-run/servers?region=eu';
const SEKMELER = ['First-timers', 'Veterans'];
const DOSYA = 'seen.json';

// Sayfa metninden acik EU serverlarini cikarir
function ayikla(metin) {
  const acik = metin.split(/Closed servers/i)[0];
  const re = /\bEU\s*(\d{3,6})\s+([^\n\t]+?)\s+([A-Za-z]+)\s+((?:\d+\s*[dhm]\b[ \t]*)+)/g;
  return [...acik.matchAll(re)].map(m => ({
    id: m[1], ad: m[2].trim(), doluluk: m[3], sure: m[4].trim(),
  }));
}

// Bir serverin acilan detayindaki "Opened" degerini bulur
function acilisBul(metin, id) {
  const i = metin.search(new RegExp(`\\bEU\\s*${id}\\b`));
  if (i < 0) return null;
  const parca = metin.slice(i + 4).split(/\bEU\s*\d{3,6}\b/)[0];
  const m = parca.match(/Opened\s+(\d{1,2}\s+\p{L}+\.?\s+\d{1,2}:\d{2})/u);
  return m ? m[1] : null;
}

// Detay okunamazsa acik kalma suresinden tahmini saat
function tahmin(sure, simdi = Date.now()) {
  let dk = 0;
  for (const [, n, b] of sure.matchAll(/(\d+)\s*([dhm])/g)) dk += n * { d: 1440, h: 60, m: 1 }[b];
  return '~' + new Date(simdi - dk * 60000).toLocaleString('tr-TR', {
    timeZone: 'Europe/Istanbul', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  });
}

async function gonder(webhook, icerik) {
  for (let deneme = 0; deneme < 5; deneme++) {
    const r = await fetch(webhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: icerik, allowed_mentions: { parse: [] } }),
    });
    if (r.ok) return;
    if (r.status !== 429) throw new Error('Discord hatasi: ' + r.status);
    const bekle = (await r.json()).retry_after || 2;
    await new Promise(s => setTimeout(s, bekle * 1000 + 500));
  }
  throw new Error('Discord surekli 429 dondu');
}

async function main() {
  const webhook = process.env.DISCORD_WEBHOOK;
  if (!webhook) throw new Error('DISCORD_WEBHOOK secret tanimli degil');

  const { chromium } = require('playwright');
  const tarayici = await chromium.launch();
  const page = await tarayici.newPage({
    locale: 'tr-TR', timezoneId: 'Europe/Istanbul', viewport: { width: 1280, height: 900 },
  });
  const metinAl = () => page.locator('body').innerText();

  const ilk = !fs.existsSync(DOSYA);
  const gorulen = new Set(ilk ? [] : JSON.parse(fs.readFileSync(DOSYA, 'utf8')));
  let toplam = 0;

  try {
    await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(8000);

    for (const sekme of SEKMELER) {
      if (sekme !== SEKMELER[0]) {
        await page.getByText(sekme, { exact: true }).first().click();
        await page.waitForTimeout(4000);
      }
      const liste = ayikla(await metinAl());
      console.log(`${sekme}: ${liste.length} server okundu`);
      toplam += liste.length;

      for (const s of liste.reverse()) {
        if (gorulen.has(s.id)) continue;
        if (!ilk) {
          let acilis = acilisBul(await metinAl(), s.id);
          if (!acilis) {
            try {
              await page.getByText(new RegExp(`^\\s*EU\\s*${s.id}\\s*$`)).first().click({ timeout: 5000 });
              await page.waitForTimeout(1000);
              acilis = acilisBul(await metinAl(), s.id);
            } catch (e) {
              console.log(`EU ${s.id} detayi acilamadi`);
            }
          }
          await gonder(webhook, [
            '🆕 **Yeni sunucu açıldı!**',
            `**ID:** EU ${s.id}`,
            `**Ad:** ${s.ad}`,
            `**Liste:** ${sekme}`,
            `**Açılış:** ${acilis || tahmin(s.sure)}`,
            `**Doluluk:** ${s.doluluk}`,
            '',
            "- Metaforge'dan bu bilgi alınmıştır. <https://metaforge.app/rob-run>",
          ].join('\n'));
          await new Promise(r => setTimeout(r, 1000));
        }
        gorulen.add(s.id);
        fs.writeFileSync(DOSYA, JSON.stringify([...gorulen]));
      }
    }

    if (!toplam) throw new Error('Hic server okunamadi, sayfa yapisi farkli olabilir');
    if (ilk) await gonder(webhook, `✅ Bot çalışıyor. ${toplam} mevcut sunucu kaydedildi, bundan sonra yeni açılanları yazacağım.`);
  } catch (e) {
    console.log('--- SAYFA METNI (ilk 3000 karakter) ---');
    console.log((await metinAl().catch(() => '')).slice(0, 3000));
    throw e;
  } finally {
    await tarayici.close();
  }
}

module.exports = { ayikla, acilisBul, tahmin };
if (require.main === module) main().catch(e => { console.error(e.message); process.exit(1); });
