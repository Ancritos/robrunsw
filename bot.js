const fs = require('fs');

const API = 'https://metaforge.app/api/rob-run/servers?region=eu&sort=id&desc=1';
const LISTELER = [['first-timers', 'First-timers'], ['veterans', 'Veterans']];
const DOSYA = 'seen.json';
const bekle = ms => new Promise(s => setTimeout(s, ms));

async function sayfaAl(tip, sayfa) {
  const basliklar = { Accept: 'application/json', 'User-Agent': 'robrun-discord-bildirim/1.0' };
  if (process.env.METAFORGE_API_KEY) basliklar['X-API-Key'] = process.env.METAFORGE_API_KEY;
  const r = await fetch(`${API}&type=${tip}&page=${sayfa}`, { headers: basliklar, signal: AbortSignal.timeout(30000) });
  const metin = await r.text();
  if (!r.ok) throw new Error(`MetaForge hatasi ${r.status}: ${metin.slice(0, 300)}`);
  const veri = JSON.parse(metin);
  if (!Array.isArray(veri.servers)) throw new Error('Cevapta server listesi yok: ' + metin.slice(0, 300));
  if (veri.type !== tip) throw new Error(`"${tip}" istendi ama "${veri.type}" geldi`);
  return veri.servers;
}

// butun sayfalari oku: yeni server gelmeyen sayfada dur
async function listeAl(tip) {
  const hepsi = new Map();
  for (let sayfa = 1; sayfa <= 50; sayfa++) {
    const yeni = (await sayfaAl(tip, sayfa)).filter(s => !hepsi.has(s.id));
    if (!yeni.length) break;
    for (const s of yeni) hepsi.set(s.id, s);
    await bekle(500);
  }
  return [...hepsi.values()];
}

function mesaj(s, liste) {
  const saat = new Date(s.startTs).toLocaleString('tr-TR', {
    timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
  return [
    '🆕 **Yeni sunucu açıldı!**',
    `**ID:** EU ${s.id}`,
    `**Ad:** ${s.name}`,
    `**Liste:** ${liste}`,
    `**Açılış:** ${saat} (TSİ)`,
    `**Sebep:** ${s.scheduled ? 'Günlük planlı açılış' : 'Diğerleri dolunca açıldı'}`,
    '',
    "- Metaforge'dan bu bilgi alınmıştır. <https://metaforge.app/rob-run>",
  ].join('\n');
}

async function gonder(icerik) {
  for (let deneme = 0; deneme < 5; deneme++) {
    const r = await fetch(process.env.DISCORD_WEBHOOK, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: icerik, allowed_mentions: { parse: [] } }),
    });
    if (r.ok) return;
    if (r.status !== 429) throw new Error('Discord hatasi: ' + r.status);
    await bekle(((await r.json()).retry_after || 2) * 1000 + 500);
  }
  throw new Error('Discord surekli 429 dondu');
}

async function main() {
  if (!process.env.DISCORD_WEBHOOK) throw new Error('DISCORD_WEBHOOK secret tanimli degil');
  const gorulen = new Set(fs.existsSync(DOSYA) ? JSON.parse(fs.readFileSync(DOSYA, 'utf8')) : []);
  const kaydet = () => fs.writeFileSync(DOSYA, JSON.stringify([...gorulen]));
  let kaydedilen = 0;
  const hatalar = [];

  for (const [tip, ad] of LISTELER) {
    try {
      const servers = await listeAl(tip);
      console.log(`${ad}: ${servers.length} server okundu`);
      // bu liste icin kayit yoksa (ilk calisma / eski format) mevcutlari sessizce kaydet
      const ilk = ![...gorulen].some(k => String(k).startsWith(`${tip}:`));
      // eskiden yeniye; henuz acilmamis olanlari atla
      const acik = servers.filter(s => s.startTs <= Date.now()).sort((a, b) => a.startTs - b.startTs);
      for (const s of acik) {
        const anahtar = `${tip}:${s.id}`; // iki listede ayni ID olabilir
        if (gorulen.has(anahtar)) continue;
        if (ilk) kaydedilen++;
        else { await gonder(mesaj(s, ad)); await bekle(1000); }
        gorulen.add(anahtar);
        kaydet();
      }
    } catch (e) {
      hatalar.push(`${ad}: ${e.message}`);
    }
  }

  if (kaydedilen) await gonder(`✅ Bot çalışıyor. ${kaydedilen} mevcut sunucu kaydedildi, bundan sonra yeni açılanları yazacağım.`);
  if (hatalar.length) throw new Error(hatalar.join('\n'));
}

main().catch(e => { console.error(e.message); process.exit(1); });
