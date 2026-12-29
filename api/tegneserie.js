// /api/tegneserie – slår opp tegneserieinfo hos Nasjonalbiblioteket (NB) og Grand Comics Database (GCD).
//
// POST { strekkode }                  → ISBN (978/979…) eller blad-EAN med ISSN (977…) slås opp hos NB
// POST { sokeord, nr?, aar? }         → tittel/bladserie søkes hos NB, og serie + nummer hos GCD
//
// Svar: { funnet, kilder: [...], tittel, bladserie, nr, aar, forfatter, oversatt_av, forlag,
//         opplag, spraak, land, antall_sider, isbn, issn, lenke }
//
// NB:  https://api.nb.no/catalog/v1/items  – åpen, ingen nøkkel, metadata er CC0.
// GCD: https://www.comics.org/api/         – åpen lesing, data er CC BY-SA 4.0 (krev kreditering i appen).
//      GCD har ikke søk på strekkode/ISBN, bare serie-navn + nummer (+ år).
//      Valgfritt: sett GCD_EMAIL og GCD_PASSWORD i Vercel hvis GCD krever innlogging.

const TIDSAVBRUDD_MS = 8000;
const USER_AGENT = 'Samlerbasen/1.0 (samlerapp; kontakt via appen)';

// ---------- små hjelpere ----------
// Siste feil per vert (vises i svaret, så vi ser hvorfor en kilde ikke ga treff)
const sisteFeil = {};
async function hentJson(url, ekstraHeaders = {}, forsok = 2) {
    const vert = new URL(url).hostname;
    for (let n = 1; n <= forsok; n++) {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), TIDSAVBRUDD_MS);
        try {
            const r = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': USER_AGENT, ...ekstraHeaders }, signal: ctrl.signal });
            if (r.ok) {
                const tekst = await r.text();
                try { return JSON.parse(tekst); }
                catch (e) { sisteFeil[vert] = 'ikke JSON (' + tekst.slice(0, 60).replace(/\s+/g, ' ') + ')'; return null; }
            }
            sisteFeil[vert] = 'HTTP ' + r.status;
            if (r.status === 404) return null;                       // fins ikke – ikke prøv igjen
            if (n < forsok && (r.status === 429 || r.status >= 500)) { await new Promise(ok => setTimeout(ok, 1200)); continue; }
            return null;
        } catch (e) {
            sisteFeil[vert] = e.name === 'AbortError' ? 'tidsavbrudd' : String(e.message || e);
            if (n < forsok) continue;
            return null;
        } finally {
            clearTimeout(t);
        }
    }
    return null;
}

// Finner første verdi for en av nøklene, uansett hvor dypt den ligger (NB-svaret varierer litt)
function finn(obj, nokler, dybde = 0) {
    if (!obj || typeof obj !== 'object' || dybde > 6) return undefined;
    for (const k of nokler) if (obj[k] !== undefined && obj[k] !== null && obj[k] !== '') return obj[k];
    for (const v of Object.values(obj)) {
        if (v && typeof v === 'object') {
            const f = finn(v, nokler, dybde + 1);
            if (f !== undefined) return f;
        }
    }
    return undefined;
}
const somTekst = v => {
    if (v == null) return '';
    if (Array.isArray(v)) return v.map(somTekst).filter(Boolean).join(', ');
    if (typeof v === 'object') return somTekst(v.name || v.navn || v.value || v.title || v.code || '');
    return String(v).trim();
};
const fireSiffer = v => { const m = String(v || '').match(/\b(1[89]\d\d|20\d\d)\b/); return m ? m[1] : ''; };
// "Falk, Lee (1911-1999)" → "Lee Falk"
const vendNavn = n => {
    n = String(n || '').replace(/\(.*?\)/g, '').trim();
    const d = n.split(',').map(s => s.trim()).filter(Boolean);
    return d.length === 2 ? d[1] + ' ' + d[0] : n;
};

const SPRAAK = {
    nob: 'Norsk', nno: 'Nynorsk', nor: 'Norsk', no: 'Norsk', nb: 'Norsk', nn: 'Nynorsk',
    swe: 'Svensk', sv: 'Svensk', dan: 'Dansk', da: 'Dansk', fin: 'Finsk', fi: 'Finsk',
    eng: 'Engelsk', en: 'Engelsk', ger: 'Tysk', deu: 'Tysk', de: 'Tysk', fre: 'Fransk', fra: 'Fransk', fr: 'Fransk',
    ita: 'Italiensk', it: 'Italiensk', spa: 'Spansk', es: 'Spansk', jpn: 'Japansk', ja: 'Japansk', dut: 'Nederlandsk', nld: 'Nederlandsk', nl: 'Nederlandsk'
};
const LAND = {
    no: 'Norge', se: 'Sverige', dk: 'Danmark', fi: 'Finland', is: 'Island', us: 'USA', gb: 'Storbritannia', uk: 'Storbritannia',
    fr: 'Frankrike', be: 'Belgia', de: 'Tyskland', it: 'Italia', es: 'Spania', nl: 'Nederland', jp: 'Japan', ca: 'Canada'
};

// ---------- strekkode → ISBN / ISSN ----------
function tolkStrekkode(raa) {
    const s = String(raa || '').replace(/[^0-9Xx]/g, '').toUpperCase();
    if (/^97[89]\d{10}$/.test(s)) return { isbn: s };
    if (/^\d{9}[\dX]$/.test(s)) return { isbn: s };
    // Blad-EAN: 977 + 7 første sifre i ISSN + 2 sifre + kontrollsiffer
    if (/^977\d{10}$/.test(s)) {
        const sju = s.slice(3, 10);
        let sum = 0;
        for (let i = 0; i < 7; i++) sum += Number(sju[i]) * (8 - i);
        const k = (11 - (sum % 11)) % 11;
        const issn = sju.slice(0, 4) + '-' + sju.slice(4) + (k === 10 ? 'X' : String(k));
        return { issn };
    }
    return {};
}

// ---------- Nasjonalbiblioteket ----------
function nbTilFelt(item) {
    const md = item.metadata || item;
    const ut = { kilde: 'Nasjonalbiblioteket' };
    ut.tittel = somTekst(finn(md, ['title', 'mainTitle']));
    const serie = finn(md, ['series', 'seriesTitle']);
    const serieTekst = serie ? somTekst(Array.isArray(serie) ? serie[0] : serie) : '';
    if (serieTekst) ut.bladserie = serieTekst.replace(/\s*;.*$/, '');
    const del = finn(md, ['partNumber', 'seriesNumber', 'volume']);
    if (del) ut.nr = somTekst(del);
    else { const m = serieTekst.match(/;\s*(?:nr\.?\s*)?(\d+[a-z]?)/i); if (m) ut.nr = m[1]; }   // "Fantomet ; 7"
    const oi = finn(md, ['originInfo']) || md;
    ut.forlag = somTekst(finn(oi, ['publisher', 'publishers']));
    ut.aar = fireSiffer(somTekst(finn(oi, ['issued', 'dateIssued', 'publicationYear', 'year'])));
    const ed = somTekst(finn(oi, ['edition']));
    if (/opplag|utg|print|uppl/i.test(ed)) ut.opplag = ed;

    // Personer med roller (expand=metadata gir people[] med MARC-roller: aut, ill, art, trl ...)
    const folk = finn(md, ['people', 'persons', 'contributors']);
    const forfattere = [], oversettere = [];
    if (Array.isArray(folk)) {
        folk.forEach(p => {
            const navn = vendNavn(somTekst(p.name || p.navn || p.displayName || p));
            const roller = JSON.stringify(p.roles || p.role || p.relator || p.relators || '').toLowerCase();
            if (!navn) return;
            if (/trl|oversett|translat/.test(roller)) oversettere.push(navn);
            else forfattere.push(navn);
        });
    }
    if (!forfattere.length) {
        const cr = finn(md, ['creators', 'creator', 'authors']);
        (Array.isArray(cr) ? cr : cr ? [cr] : []).forEach(c => { const n = vendNavn(somTekst(c)); if (n) forfattere.push(n); });
    }
    ut.forfatter = [...new Set(forfattere)].join(', ');
    ut.oversatt_av = [...new Set(oversettere)].join(', ');

    const spr = finn(md, ['languages', 'language']);
    const kode = somTekst(Array.isArray(spr) ? spr[0] : spr).toLowerCase();
    ut.spraak = SPRAAK[kode] || (kode.length > 3 ? kode.charAt(0).toUpperCase() + kode.slice(1) : '');
    // NB samler norske utgivelser (pliktavlevering) – norsk språk ⇒ gitt ut i Norge
    if (/norsk|nynorsk/i.test(ut.spraak)) ut.land = 'Norge';
    const sider = somTekst(finn(md, ['extent', 'physicalDescription', 'pageCount']));
    const ms = sider.match(/(\d+)\s*(s\b|sider|bl\.|p\b|pages)/i);
    if (ms) ut.antall_sider = ms[1];
    const id = item.id || finn(item, ['id', 'sesamId']);
    if (id) ut.lenke = 'https://www.nb.no/items/' + id;
    return ut;
}

async function sokNb(q, ekstra = '') {
    const url = 'https://api.nb.no/catalog/v1/items?q=' + encodeURIComponent(q) + '&size=5&expand=metadata' + ekstra;
    const data = await hentJson(url);
    const liste = data && (finn(data, ['items']) || []);
    return Array.isArray(liste) ? liste : [];
}

async function nbFraKode({ isbn, issn }) {
    if (isbn) {
        const t = await sokNb('isbn:' + isbn);
        if (t.length) return { ...nbTilFelt(t[0]), isbn };
    }
    if (issn) {
        let t = await sokNb('issn:' + issn);
        if (!t.length) t = await sokNb(issn);
        if (t.length) {
            const f = nbTilFelt(t[0]);
            // Et ISSN gjelder hele bladserien, ikke ett nummer
            return { kilde: f.kilde, bladserie: f.bladserie || f.tittel, forlag: f.forlag, spraak: f.spraak, land: f.land, issn, lenke: f.lenke };
        }
    }
    return null;
}

async function nbFraTittel(sokeord) {
    const t = await sokNb(sokeord, '&searchType=FIELD_RESTRICTED_SEARCH');
    if (!t.length) return null;
    const ord = sokeord.toLowerCase().split(/\s+/).filter(o => o.length > 2);
    const passer = t.filter(i => { const tit = somTekst(finn(i.metadata || i, ['title'])).toLowerCase(); return ord.every(o => tit.includes(o)); });
    // Norske utgaver først – «Donald pocket (engelsk)» skal ikke vinne over den norske
    const poeng = i => {
        const tit = somTekst(finn(i.metadata || i, ['title'])).toLowerCase();
        const spr = somTekst(finn(i.metadata || i, ['languages', 'language'])).toLowerCase();
        if (/\((engelsk|svensk|dansk|finsk|tysk)\)/.test(tit)) return 2;
        return /nob|nno|nor/.test(spr) || /\(norsk\)/.test(tit) ? 0 : 1;
    };
    const best = passer.sort((a, b) => poeng(a) - poeng(b))[0];
    if (!best) return null;
    const ut = nbTilFelt(best);
    // Blader/tidsskrift er katalogisert per årgang, ikke per nummer
    ut._tidsskrift = /tidsskrift|periodical|serial/i.test(JSON.stringify(finn(best.metadata || best, ['mediaTypes', 'mediaType']) || best.mediaTypes || ''));
    return ut;
}

// ---------- Grand Comics Database ----------
function gcdHeaders() {
    const { GCD_EMAIL, GCD_PASSWORD } = process.env;
    return GCD_EMAIL && GCD_PASSWORD ? { Authorization: 'Basic ' + Buffer.from(GCD_EMAIL + ':' + GCD_PASSWORD).toString('base64') } : {};
}
const gcd = url => hentJson(url.includes('format=json') ? url : url + (url.includes('?') ? '&' : '?') + 'format=json', gcdHeaders());

// Bøker/album uten nummer («The Essential Calvin and Hobbes»): GCD har dem som egne serier der nummeret er tomt
// (beskrivelse "" for førsteutgaven, "[49th Printing]" for senere opplag). Finn serien på navnet og ta riktig utgave.
async function gcdUtenNummer(serie, aar) {
    const rensNavn = t => String(t || '').replace(/\s*\[[^\]]*\]/g, '').replace(/\s*\(\d{4}\s+series\)\s*$/i, '').toLowerCase().replace(/&/g, 'and').replace(/^the\s+/, '').replace(/[^a-z0-9æøå]/g, '');
    const navn = encodeURIComponent(String(serie).replace(/^the\s+/i, '')).replace(/%2F/g, '/');
    const d = await gcd(`https://www.comics.org/api/series/name/${navn}/`);
    const liste = d ? (Array.isArray(d) ? d : (d.results || [])) : [];
    const eksakte = liste.filter(sr => rensNavn(sr.name) === rensNavn(serie));
    if (!eksakte.length) return null;
    // Norsk først, så eldste
    eksakte.sort((a, b) => (String(b.country || '').toLowerCase() === 'no') - (String(a.country || '').toLowerCase() === 'no') || (a.year_began || 9999) - (b.year_began || 9999));
    for (const sr of eksakte.slice(0, 3)) {
        const besk = Array.isArray(sr.issue_descriptors) ? sr.issue_descriptors.map(somTekst) : [];
        const ider = Array.isArray(sr.active_issues) ? sr.active_issues : [];
        if (!ider.length || besk.length !== ider.length) continue;
        // Bare serier der numrene mangler (ettbindsverk) – ellers trengs et nummer
        const utenNr = besk.map((b, i) => ({ b, i })).filter(x => !x.b || /^\s*\[[^\]]*\]\s*$/.test(x.b));
        if (!utenNr.length) continue;
        let valgt = utenNr[0];
        if (aar && utenNr.length > 1) {
            const utgaver = await Promise.all(utenNr.slice(0, 6).map(x => gcd(ider[x.i])));
            const k = utgaver.findIndex(u => u && fireSiffer(u.key_date || u.publication_date || u.on_sale_date) === String(aar));
            if (k >= 0) return { utgave: utgaver[k], beskrivelse: utenNr[k].b };
        }
        return { utgave: ider[valgt.i], beskrivelse: valgt.b };
    }
    return null;
}

async function gcdFraSerie(serie, nr, aar) {
    if (!serie) return null;
    if (!nr) {
        const funn = await gcdUtenNummer(serie, aar);
        if (!funn) return null;
        return gcdUtgaveTilInfo(funn.utgave, funn.beskrivelse, '');
    }
    const navn = encodeURIComponent(serie).replace(/%2F/g, '/');
    const forsok = [];
    if (aar) forsok.push(`https://www.comics.org/api/series/name/${navn}/issue/${encodeURIComponent(nr)}/year/${aar}/`);
    forsok.push(`https://www.comics.org/api/series/name/${navn}/issue/${encodeURIComponent(nr)}/`);

    let utgave = null;
    for (const url of forsok) {
        const d = await gcd(url);
        if (!d) continue;
        const liste = Array.isArray(d) ? d : (d.results || (d.api_url ? [d] : []));
        if (!liste.length) continue;
        // Flere serier med samme navn (f.eks. norsk og nederlandsk): foretrekk norsk
        const serieUrler = [...new Set(liste.map(i => typeof i.series === 'string' ? i.series : '').filter(Boolean))].slice(0, 4);
        const norske = new Set();
        if (serieUrler.length > 1) {
            const serier = await Promise.all(serieUrler.map(u => gcd(u)));
            serier.forEach((sr, n) => { if (sr && String(sr.country || '').toLowerCase() === 'no') norske.add(serieUrler[n]); });
        }
        let kandidater = norske.size ? liste.filter(i => norske.has(i.series)) : liste;
        // GCD søker på starten av navnet («Fantomet» gir også «Fantomet De beste historiene»): eksakt navn først
        const rensNavn = t => String(t || '').replace(/\s*\(\d{4}\s+series\)\s*$/i, '').toLowerCase().replace(/&/g, 'og').replace(/[^a-z0-9æøå]/g, '');
        // Bare serier med nøyaktig det navnet – ellers er det en annen serie (f.eks. Disney når du søkte «Alvefolket»)
        const eksakte = kandidater.filter(i => rensNavn(i.series_name) === rensNavn(serie) || rensNavn(somTekst(i.series_name).replace(/^the\s+/i, '')) === rensNavn(String(serie).replace(/^the\s+/i, '')));
        if (!eksakte.length) continue;
        kandidater = eksakte;
        // Samme år hvis det er oppgitt, ellers første trykk (eldste)
        const aarFor = i => fireSiffer(i.key_date || i.publication_date || i.on_sale_date);
        const sortert = kandidater.slice().sort((a, b) => (aarFor(a) || '9999').localeCompare(aarFor(b) || '9999'));
        utgave = (aar && sortert.find(i => aarFor(i) === String(aar))) || sortert[0];
        if (utgave) break;
    }
    if (!utgave) return null;
    return gcdUtgaveTilInfo(utgave, somTekst(utgave.descriptor || ''), nr);
}

// Gjør et GCD-nummer (objekt eller api-url) om til appens felt
async function gcdUtgaveTilInfo(utgave, beskrivelse, nr) {
    // «184 - Donald Duck Med luft under vingene [1. opplag]» → tittel og opplag
    if (typeof utgave === 'string') utgave = await gcd(utgave);
    else if (utgave.api_url && !utgave.story_set) utgave = (await gcd(utgave.api_url)) || utgave;
    if (!utgave) return null;

    const ut = { kilde: 'Grand Comics Database' };
    const gid = (somTekst(utgave.api_url).match(/\/issue\/(\d+)/) || [])[1] || (utgave.id ? String(utgave.id) : '');
    if (gid) ut.gcd_id = gid;   // entydig id for utgaven i GCD
    const nummer = somTekst(utgave.number);
    ut.nr = /^\[?nn\]?$/i.test(nummer) ? '' : (nummer || String(nr || ''));
    const besk = beskrivelse || somTekst(utgave.descriptor || '');
    const bm = besk.match(/^\s*[^-]+?\s+-\s+(.+?)\s*(?:\[(.+?)\])?\s*$/);
    if (bm) {
        if (bm[1]) ut.tittel = bm[1].trim();
        if (bm[2] && /opplag|utgave|print|uppl/i.test(bm[2])) ut.opplag = bm[2].replace(/\s+bc\s+[\d ]+$/i, '').trim();
    }
    const bare = besk.match(/^\s*\[([^\]]+)\]\s*$/);   // «[49th Printing]»
    if (bare && /opplag|utgave|print|uppl/i.test(bare[1])) ut.opplag = bare[1].trim();
    ut.aar = fireSiffer(utgave.key_date || utgave.publication_date || utgave.on_sale_date);
    const sider = parseInt(utgave.page_count, 10);
    if (sider > 0) ut.antall_sider = String(sider);
    if (utgave.isbn) ut.isbn = String(utgave.isbn).replace(/-/g, '');
    if (utgave.indicia_publisher) ut.forlag = somTekst(utgave.indicia_publisher);

    // Kreditter fra historiene (manus / tegner / oversetter står ofte i notater eller egne felt)
    const manus = new Set(), tegnere = new Set(), oversettere = new Set();
    (Array.isArray(utgave.story_set) ? utgave.story_set : []).forEach(st => {
        const rydd = s => somTekst(s).split(/[;,]/).map(x => x.replace(/\[.*?\]|\(.*?\)|\?/g, '').trim()).filter(x => x && !/^none$/i.test(x));
        rydd(st.script || st.writer).forEach(n => manus.add(n));
        rydd(st.pencils).forEach(n => tegnere.add(n));
        const tekst = somTekst(st.notes) + ' ' + somTekst(st.translation || '');
        const m = tekst.match(/(?:oversatt av|oversettelse|translated by|translation)[:\s]+([^.;\n]+)/i);
        if (m) oversettere.add(m[1].trim());
    });
    const deler = [];
    if (manus.size) deler.push((tegnere.size ? 'Manus: ' : '') + [...manus].slice(0, 4).join(', '));
    if (tegnere.size) deler.push('Tegner: ' + [...tegnere].slice(0, 4).join(', '));
    ut.forfatter = deler.join(', ');
    ut.oversatt_av = [...oversettere].join(', ');

    // Historiene i bladet → kapitler («Tittel (Feature)»), og underserien = feature på første historie
    const historier = (Array.isArray(utgave.story_set) ? utgave.story_set : [])
        .filter(st => !/cover|omslag|forside|advert|reklame|annonse|letters|brev|in-house|insides? cover/i.test(somTekst(st.type)));
    const kap = historier.map(st => {
        const t = somTekst(st.title).replace(/^\[|\]$/g, '').trim(), f = somTekst(st.feature).trim();
        return t && f && t.toLowerCase() !== f.toLowerCase() ? t + ' (' + f + ')' : (t || f);
    }).filter(Boolean);
    if (kap.length) ut.kapitler = [...new Set(kap)].slice(0, 40);
    const forsteFeature = historier.map(st => somTekst(st.feature).trim()).find(Boolean);
    if (forsteFeature) ut.underserie = forsteFeature;
    const pris = gcdPris(utgave.price);
    if (pris) ut.cover_pris = pris;
    const forside = gcdForside(utgave);
    if (forside) ut.forside_url = forside;

    // Serie: navn, land, språk, forlag
    const serieUrl = typeof utgave.series === 'string' ? utgave.series : (utgave.series && utgave.series.api_url);
    const s = serieUrl ? await gcd(serieUrl) : null;
    if (s) {
        ut.bladserie = rensGcdNavn(s.name);
        ut.format = gcdFormat(s, parseInt(utgave.page_count, 10) || 0);
        ut.land = LAND[String(s.country || '').toLowerCase()] || '';
        ut.spraak = SPRAAK[String(s.language || '').toLowerCase()] || '';
        if (!ut.forlag && s.publisher) {
            const p = typeof s.publisher === 'string' ? await gcd(s.publisher) : s.publisher;
            if (p) ut.forlag = somTekst(p.name || p);
        }
    }
    const id = utgave.id || String(utgave.api_url || '').match(/issue\/(\d+)/)?.[1];
    if (id) ut.lenke = 'https://www.comics.org/issue/' + id + '/';
    return ut;
}

// GCD-navn som «Tommy og Tigern julehefte [Tommy & Tigern julehefte]» → «Tommy og Tigern julehefte»
const rensGcdNavn = t => somTekst(t).replace(/\s*\[[^\]]*\]/g, '').trim();

// GCD har format på SERIEN (innbinding, størrelse, publiseringsformat) – oversatt til appens formater. Et anslag.
function gcdFormat(serie, sider) {
    if (!serie) return '';
    const navn = somTekst(serie.name).toLowerCase();
    const bind = (somTekst(serie.binding) + ' ' + somTekst(serie.publishing_format)).toLowerCase();
    if (/julehefte/.test(navn)) return 'Julehefte';
    if (/sommerhefte/.test(navn)) return 'Sommerhefte';
    if (/årsalbum|arsalbum/.test(navn)) return 'Årsalbum';
    if (/manga/.test(bind)) return 'Manga';
    // «21 x 28,5cm» / «130 x 185 mm» → største mål i cm
    const tall = (somTekst(serie.dimensions).replace(/,/g, '.').match(/\d+(?:\.\d+)?/g) || []).map(Number).filter(n => n > 0);
    let mal = tall.length ? Math.max(...tall.slice(0, 2)) : 0;
    if (/"|”|″|inch|\bin\b/i.test(somTekst(serie.dimensions))) mal = mal * 2.54;   // amerikanske mål i tommer (8.5" x 11")
    else if (mal > 60) mal = mal / 10;   // mm
    const liten = mal && mal <= 20;
    if (/hard|innbundet|indbundet|inbunden|gebunden|cartonn/.test(bind)) return liten ? 'Hardcover (HC)' : 'Seriealbum (innbundet)';
    if (/pocket|lomme/.test(bind + ' ' + navn) || (liten && sider >= 100)) return 'Pocket';
    if (/stift|stapl|saddle|hæftet|häftad/.test(bind)) return 'Hefte';
    if (/trade paperback|\btpb\b/.test(bind)) return liten ? 'Pocket' : 'Trade Paperback (TPB)';
    if (/softcover|paperback|squarebound|limbund|heftet|trade/.test(bind)) return liten ? 'Pocket' : (mal >= 26 ? 'Album' : 'Trade Paperback (TPB)');
    return '';
}
// Forsidebilde fra GCD (ca. 400 px bredt) – bare ekte skann, ikke «mangler bilde»-plassholdere
function gcdForside(utgave) {
    const u = somTekst(utgave && utgave.cover);
    return /^https:\/\/files\d*\.comics\.org\//.test(u) && !/nocover|no_cover|placeholder/i.test(u) ? u : '';
}
// «44,50 NOK» → 44.5 (bare norske kroner)
function gcdPris(pris) {
    const m = somTekst(pris).match(/(\d+(?:[.,]\d+)?)\s*(?:NOK|kr)\b/i);
    return m ? Number(m[1].replace(',', '.')) : null;
}

// NB søker i fritekst og kan gi en helt annen bok. Treffet må ha navnet du søkte på i bladserie eller tittel
// (store/små bokstaver, «&»/«og», «The» foran og tegnsetting spiller ingen rolle; navnet kan være starten på tittelen).
const navnNokkel = t => somTekst(t).replace(/\s*\[[^\]]*\]/g, '').toLowerCase().replace(/&/g, ' og ').replace(/\band\b/g, ' og ').replace(/^\s*the\s+/, '').replace(/[^a-z0-9æøå]/g, '');
function nbStemmer(nb, sokt) {
    if (!nb) return false;
    const y = navnNokkel(sokt);
    if (!y) return true;
    return [nb.bladserie, nb.tittel].some(t => { const x = navnNokkel(t); return x && (x === y || x.startsWith(y) || (x.length >= 4 && y.startsWith(x))); });
}

// Første kilde vinner; senere kilder fyller bare tomme felt
function slaaSammen(...treff) {
    const ut = { funnet: false, kilder: [] };
    treff.filter(Boolean).forEach(t => {
        ut.funnet = true;
        ut.kilder.push(t.kilde);
        Object.entries(t).forEach(([k, v]) => { if (k !== 'kilde' && v && !ut[k]) ut[k] = v; });
    });
    return ut;
}

export default async function handler(req, res) {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Kun POST er tillatt' });
    const { strekkode, sokeord, nr, aar, tittel, serieSok, serieId, forsideId } = req.body || {};

    Object.keys(sisteFeil).forEach(k => delete sisteFeil[k]);
    try {
        if (strekkode) {
            const kode = tolkStrekkode(strekkode);
            if (!kode.isbn && !kode.issn) return res.status(200).json({ funnet: false, kilder: [], grunn: 'Strekkoden er verken ISBN eller blad-EAN (977)' });
            const nb = await nbFraKode(kode);
            // Har vi bladserie og nummer, kan GCD fylle ut kreditter
            const g = nb && nb.bladserie && (nr || nb.nr) ? await gcdFraSerie(nb.bladserie, nr || nb.nr, aar || nb.aar) : null;
            return res.status(200).json({ ...slaaSammen(nb, g), ...kode });
        }
        // Hele serien: finn serier med navnet (kandidater å velge mellom)
        if (serieSok) {
            const navn = encodeURIComponent(String(serieSok).replace(/["#]/g, ' ').replace(/\s+/g, ' ').trim());
            const kandidater = [];
            let url = `https://www.comics.org/api/series/name/${navn}/`;
            for (let side = 0; url && side < 3; side++) {
                const d = await gcd(url);
                if (!d) break;
                (d.results || []).forEach(sr => {
                    const id = (String(sr.api_url || '').match(/series\/(\d+)/) || [])[1];
                    if (!id) return;
                    kandidater.push({ id, navn: somTekst(sr.name), fra: sr.year_began || '', til: sr.year_ended || '',
                        land: String(sr.country || '').toLowerCase(), spraak: String(sr.language || '').toLowerCase(),
                        antall: Array.isArray(sr.active_issues) ? sr.active_issues.length : 0, format: somTekst(sr.publishing_format || '') });
                });
                url = d.next || null;
            }
            // Norske først, så eksakt navn, så flest utgaver
            const rens = t => String(t || '').toLowerCase().replace(/&/g, 'og').replace(/[^a-z0-9æøå]/g, '');
            const mal = rens(serieSok);
            kandidater.sort((a, b) => ((b.land === 'no') - (a.land === 'no')) || ((rens(b.navn) === mal) - (rens(a.navn) === mal)) || (b.antall - a.antall));
            if (!kandidater.length && sisteFeil['www.comics.org']) return res.status(200).json({ funnet: false, kandidater: [], gcd_feil: sisteFeil['www.comics.org'] });
            return res.status(200).json({ funnet: kandidater.length > 0, kandidater: kandidater.slice(0, 40) });
        }
        // Hele serien: alle nummer i én serie (fra GCD sin liste over utgaver)
        // Forsidebilde for ett GCD-nummer (brukes av ønskelisten og «Hele serien»)
        if (forsideId) {
            const id = String(forsideId).replace(/\D/g, '');
            const ut = id ? await gcd(`https://www.comics.org/api/issue/${id}/`) : null;
            res.setHeader('Cache-Control', 's-maxage=604800, stale-while-revalidate=86400');
            return res.status(200).json({ id, forside: ut ? gcdForside(ut) : '', gcd_feil: ut ? undefined : (sisteFeil['www.comics.org'] || 'ikke funnet') });
        }
        if (serieId) {
            const sr = await gcd(`https://www.comics.org/api/series/${encodeURIComponent(String(serieId).replace(/\D/g, ''))}/`);
            if (!sr) return res.status(200).json({ funnet: false, gcd_feil: sisteFeil['www.comics.org'] || 'ikke funnet' });
            const besk = Array.isArray(sr.issue_descriptors) ? sr.issue_descriptors : [];
            // active_issues står i samme rekkefølge som issue_descriptors → GCD-id per nummer (for forsidebilder)
            const ider = Array.isArray(sr.active_issues) && sr.active_issues.length === besk.length ? sr.active_issues.map(u => (String(u).match(/\/issue\/(\d+)/) || [])[1] || '') : [];
            const perNr = new Map();
            besk.forEach((b, i) => {
                // «184 - Donald Duck Med luft under vingene [1. opplag]»
                if (!String(b).trim() || /^\s*\[[^\]]*\]\s*$/.test(String(b))) {   // bok uten nummer: "" eller «[49th Printing]»
                    const opp = (String(b).match(/\[([^\]]+)\]/) || [])[1] || '';
                    if (!perNr.has('')) perNr.set('', { nr: '', tittel: '', opplag: [], gid: ider[i] || '' });
                    if (opp && !perNr.get('').opplag.includes(opp)) perNr.get('').opplag.push(opp);
                    return;
                }
                const m = String(b).match(/^\s*([^\s\-–]+(?:\s*\/\s*\d+)?)\s*(?:[-–]\s*(.*?))?\s*(?:\[(.+?)\])?\s*$/);
                if (!m) return;
                const nrT = m[1].replace(/[\[\]]/g, '').trim(), tit = (m[2] || '').trim(), opp = (m[3] || '').trim();   // «[2]» = samme nummer uten trykt nummer
                if (!perNr.has(nrT)) perNr.set(nrT, { nr: nrT, tittel: tit, opplag: [], gid: ider[i] || '' });
                const e = perNr.get(nrT);
                if (!e.gid && ider[i]) e.gid = ider[i];
                if (!e.tittel && tit) e.tittel = tit;
                if (opp && !e.opplag.includes(opp)) e.opplag.push(opp);
            });
            return res.status(200).json({ funnet: true, id: String(serieId), navn: somTekst(sr.name), fra: sr.year_began || '', til: sr.year_ended || '',
                land: String(sr.country || '').toLowerCase(), lenke: 'https://www.comics.org/series/' + String(serieId).replace(/\D/g, '') + '/',
                utgaver: [...perNr.values()] });
        }
        // Søk på cover-tittel (album, bøker): bare NB, og bare treff som er en bok – ikke en bladårgang
        if (tittel) {
            const ren = String(tittel).replace(/["#]/g, ' ').replace(/\s+/g, ' ').trim();
            const [nb0, g] = ren.length > 2 ? await Promise.all([nbFraTittel(ren), gcdUtenNummer(ren, fireSiffer(aar)).then(f => f ? gcdUtgaveTilInfo(f.utgave, f.beskrivelse, '') : null)]) : [null, null];
            const nb = nb0 && !nb0._tidsskrift && nbStemmer(nb0, ren) ? nb0 : null;
            if (nb) delete nb._tidsskrift;
            if (!nb && !g) return res.status(200).json({ funnet: false, kilder: [], gcd_feil: sisteFeil['www.comics.org'] || undefined });
            return res.status(200).json(slaaSammen(nb, g));   // NB først for norske bøker, GCD fyller hull (format, forside, historier)
        }
        if (sokeord) {
            let ren = String(sokeord).replace(/["#]/g, ' ').replace(/\s+/g, ' ').trim();
            let rentNr = String(nr || '').replace(/^\s*(?:nr|no|nummer)\.?\s*/i, '').replace(/[#\s]/g, '').trim();
            // «Donald pocket 184» / «Donald pocket nr 184» uten eget nummer → del opp
            if (!rentNr) {
                const m = ren.match(/^(.*?)\s+(?:nr\.?|no\.?|nummer)?\s*(\d{1,4}[a-z]?)$/i);
                if (m && m[1].length > 2) { ren = m[1].trim(); rentNr = m[2]; }
            }
            const rentAar = fireSiffer(aar);
            let [nb, g] = await Promise.all([nbFraTittel(ren), gcdFraSerie(ren, rentNr, rentAar)]);
            if (nb && !nbStemmer(nb, ren)) nb = null;   // NB fant noe annet enn serien du søkte på
            // NB katalogiserer blader per årgang – med nummer brukes bare det som gjelder hele serien
            if (nb && (rentNr || nb._tidsskrift)) nb = { kilde: nb.kilde, bladserie: nb.bladserie || ren, forlag: nb.forlag, spraak: nb.spraak, land: nb.land };
            else if (nb) delete nb._tidsskrift;
            // Med nummer: GCD (per hefte) først, NB (per årgang) fyller hull
            const svar = rentNr ? slaaSammen(g, nb) : slaaSammen(nb, g);
            if (rentNr && !g && sisteFeil['www.comics.org']) svar.gcd_feil = sisteFeil['www.comics.org'];
            return res.status(200).json(svar);
        }
        return res.status(400).json({ error: 'Send strekkode eller sokeord' });
    } catch (err) {
        console.error('Tegneserie-oppslag feilet:', err);
        return res.status(500).json({ error: 'Serverfeil ved tegneserie-oppslag' });
    }
}
