// Called from make-pages.js. Builds static translated copies of the home page, the tool pages and the tools hub,
// at /hindi/, /bengali/, /odia/, /kannada/, /malayalam/, /telugu/, /tamil/ (+ /<lang>/<slug>), using the same
// dictionary as the on-page language switcher (public/i18n-data.js). Anything not in the dictionary stays English.
const fs = require('fs'), path = require('path'), vm = require('vm');
const LANGS = [['hindi', 'hi', 0, 'हिन्दी'], ['bengali', 'bn', 1, 'বাংলা'], ['odia', 'or', 2, 'ଓଡ଼ିଆ'], ['tamil', 'ta', 6, 'தமிழ்']];
const HOME = require('./lang-home.js'), EXTRA = require('./lang-extra.js');
module.exports = function (pagesList, H) {
  const { SITE, PUB } = H;
  const sb = { window: {} }; vm.createContext(sb); vm.runInContext(fs.readFileSync(path.join(PUB, 'i18n-data.js'), 'utf8'), sb);
  const { dict: D, gloss: G } = sb.window.I18N_DATA;
  const dec = s => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ');
  const enc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const encA = s => enc(s).replace(/"/g, '&quot;');
  const CODES = ['hi', 'bn', 'or', 'kn', 'ml', 'te', 'ta'];  // dictionary column order
  const tx = (s, k) => {
    const key = s.trim().replace(/\s+/g, ' '); if (!key) return null;
    const x = EXTRA[key]; if (x && x[CODES[k]]) return x[CODES[k]];
    const e = D[key]; if (e && e[k]) return e[k];
    if (key.length <= 70) { const tok = key.match(/[A-Za-z]+/g); if (tok && tok.every(w => G[w])) return key.replace(/[A-Za-z]+/g, w => G[w][k]); }
    return null;
  };
  const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/i;
  const SKIPT = /^(script|style|textarea|noscript|option)$/i;
  const stats = { t: 0, ok: 0 };
  function translate(html, k, prefix, withStats) {
    const parts = html.match(/<!--[\s\S]*?-->|<[^>]*>|[^<]+/g) || [], out = []; const stack = [];
    for (const part of parts) {
      if (part[0] === '<' && part.slice(0, 4) !== '<!--') {
        let t = part; const m = /^<(\/?)([a-zA-Z0-9]+)/.exec(t);
        if (m) {
          const name = m[2].toLowerCase();
          if (m[1]) { for (let i = stack.length - 1; i >= 0; i--) if (stack[i].n === name) { stack.length = i; break; } }
          else {
            const skipAttr = /\sdata-noi18n(\s|=|>|\/)/.test(t);
            if (!skipAttr) t = t.replace(/\b(placeholder|title|aria-label)="([^"]*)"/g, (a, n, v) => { const r = tx(dec(v), k); return r ? `${n}="${encA(r)}"` : a; });
            if (!VOID.test(name) && !/\/>$/.test(part)) stack.push({ n: name, skip: skipAttr || SKIPT.test(name) });
          }
        }
        out.push(t);
      } else if (part.slice(0, 4) === '<!--') out.push(part);
      else {
        if (stack.some(x => x.skip)) { out.push(part); continue; }
        const raw = dec(part), r = tx(raw, k);
        if (withStats && raw.trim().length > 1 && /[A-Za-z]/.test(raw)) { stats.t++; if (r) stats.ok++; }
        out.push(r ? enc(raw.slice(0, raw.length - raw.trimStart().length) + r + raw.slice(raw.trimEnd().length)) : part);
      }
    }
    return out.join('');
  }
  // clean old hreflang blocks everywhere
  const files = fs.readdirSync(PUB).filter(f => f.endsWith('.html'));
  const strip = h => h.replace(/<!--hl-->[\s\S]*?<!--\/hl-->\n?/g, '');
  files.forEach(f => { const p = path.join(PUB, f), h = fs.readFileSync(p, 'utf8'); if (h.includes('<!--hl-->')) fs.writeFileSync(p, strip(h)); });

  // pages that get translated copies: [english file, url slug ('' for home)]
  const SRC = [['index.html', '']].concat(pagesList.map(p => [p.slug + '.html', p.slug]), [['free-tools.html', 'free-tools']]);
  const urlOf = (lg, slug) => SITE + '/' + lg[0] + '/' + slug;
  const enUrl = slug => SITE + (slug ? '/' + slug : '/');
  const block = slug => '<!--hl-->' + [`<link rel="alternate" hreflang="en" href="${enUrl(slug)}">`].concat(LANGS.map(lg => `<link rel="alternate" hreflang="${lg[1]}" href="${urlOf(lg, slug)}">`), `<link rel="alternate" hreflang="x-default" href="${enUrl(slug)}">`).join('\n') + '<!--/hl-->\n';
  const translated = new Set(SRC.map(x => x[1]));
  const urls = [];
  // English side: add hreflang
  SRC.forEach(([f, slug]) => { const p = path.join(PUB, f), h = strip(fs.readFileSync(p, 'utf8')); fs.writeFileSync(p, h.replace('</head>', block(slug) + '</head>')); });
  LANGS.forEach(lg => {
    const [dir, code, k] = lg; fs.mkdirSync(path.join(PUB, dir), { recursive: true });
    SRC.forEach(([f, slug]) => {
      let h = strip(fs.readFileSync(path.join(PUB, f), 'utf8'));
      const own = urlOf(lg, slug);
      // absolute asset + internal links
      h = h.replace(/\b(src|href)="([^"#:][^"]*)"/g, (m, a, v) => {
        if (v[0] === '/') {
          if (v === '/') return `${a}="/${dir}/"`;
          const s = v.slice(1); if (a === 'href' && translated.has(s)) return `${a}="/${dir}/${s}"`; return m;
        }
        if (/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(v)) return m;
        return `${a}="/${v}"`;
      });
      h = translate(h, k, dir, true);
      const meta = slug === '' ? HOME[code] : null;
      const nav = slug && (pagesList.find(p => p.slug === slug) || {}).nav;
      let title = (h.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '', desc = (h.match(/<meta name="description" content="([^"]*)"/) || [])[1] || '';
      if (meta) { title = meta.title; desc = meta.desc; }
      else if (tx(dec(title), k)) title = tx(dec(title), k);
      else { const tn = nav && tx(nav, k); if (tn) title = tn + ' – AstroSarangi'; else if (slug === 'free-tools') title = (tx('All Tools', k) || 'All Tools') + ' – AstroSarangi'; }
      h = h.replace(/<html lang="[^"]*"/, `<html lang="${code}" data-lp="${dir}"`)
        .replace(/<title>[\s\S]*?<\/title>/, '<title>' + enc(dec(title)) + '</title>')
        .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${encA(dec(desc))}">`)
        .replace(/<link rel="canonical" href="[^"]*">/, `<link rel="canonical" href="${own}">`)
        .replace(/<meta property="og:url" content="[^"]*">/, `<meta property="og:url" content="${own}">`)
        .replace(/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${encA(dec(title))}">`)
        .replace(/<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${encA(dec(desc))}">`)
        .replace(/<meta property="og:locale" content="[^"]*">/, `<meta property="og:locale" content="${code}">`)
        .replace('</head>', block(slug) + '</head>');
      fs.writeFileSync(path.join(PUB, dir, (slug || 'index') + '.html'), h);
      urls.push(['/' + dir + '/' + slug, slug === '' ? '0.8' : '0.6']);
    });
  });
  // list for the switcher
  fs.writeFileSync(path.join(PUB, 'lang-pages.js'), '/* generated by make-lang.js */\n(function(){var L=' + JSON.stringify(Object.fromEntries(LANGS.map(l => [l[1], l[0]]))) + ',B=' + JSON.stringify([...translated]) + ';window.LANG_PAGES={dirs:L,bases:B};var p=document.documentElement.getAttribute("data-lp");if(p){var pre="/"+p;if(window.PAGE_URL)for(var k in window.PAGE_URL)window.PAGE_URL[k]=pre+window.PAGE_URL[k];if(window.PAGE_LIST)window.PAGE_LIST.forEach(function(x){x.u=pre+x.u})}})();\n');
  console.log('lang pages: ' + urls.length + ' | text coverage ' + Math.round(100 * stats.ok / Math.max(1, stats.t)) + '% of ' + stats.t + ' text nodes');
  return urls;
};
module.exports.LANGS = LANGS;
