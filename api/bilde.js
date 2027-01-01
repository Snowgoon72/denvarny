import { kreverInnlogging } from './_innlogging.js';

export const config = {
    api: { bodyParser: { sizeLimit: '4mb' } }
};

// Forside: tittel slik den står på coveret (= "Cover tittel" i appen), format, utgave og type.
const PROMPT_FORSIDE = `Du er en ekspert på filmer, TV-serier og tegneserier. Se på dette bildet av en FORSIDE.
Returner ALLTID et JSON-objekt med disse feltene:
- "tittel": hovedtittelen NØYAKTIG slik den står på coveret (ikke oversett, ikke rett på den).
  Er det en SAMLEBOKS med flere filmer (f.eks. "2 filmer", "Double Feature", "Trilogy", "Collection", "Box Set", eller flere titler side om side), skal "tittel" være boksens navn hvis den har et, ellers den FØRSTE filmen.
- "boks_navn": navnet på samleboksen hvis det er en samleboks med eget navn, f.eks. "Ultimate Collection James Bond", "Harry Potter – The Complete 8-Film Collection". Ellers "".
- "titler": en LISTE med tittelen til HVER film som står på coveret, i rekkefølge, f.eks. ["Down to You","Boys and Girls"]. Maks 50.
  Er det bare én film, returner en liste med én tittel. Ikke ta med samlenavnet som en egen film. Står ikke filmene på forsiden, returner [].
  Er det en TV-SERIE (f.eks. "Season 1", "Sesong 2", "The Complete Series", "Miniserie"), er episoder og sesonger IKKE egne filmer: returner da "titler": [] og "boks_navn": "", og bruk seriens navn som "tittel".
  Står det episodenavn på coveret, list dem i "episoder": en LISTE med episodenavnene NØYAKTIG slik de står (ta med "S01E03", "1x03" e.l. hvis det står). Ellers "episoder": [].
- "tittel_orig": originaltittel hvis den står på coveret, ellers "".
- "aar": utgivelsesår hvis det står tydelig på coveret, ellers "".
- "format": f.eks. "Blu-ray", "4K UHD", "DVD", "Blu-ray 3D", "HD DVD", "LaserDisc", "VHS", "Betamax", "Manga", "Pocket", "Hardcover". Står både 4K og Blu-ray på en kombipakke, svar "4K UHD".
  Svar "LaserDisc" hvis ordet "Laser" står noe sted (f.eks. "LaserDisc", "Laser Disc", "LaserVision", "Pioneer Laser"), hvis det står "LD", "CAV" eller "CLV", eller hvis coveret er et stort, kvadratisk LP-lignende omslag (ca. 30 cm) uten DVD- eller Blu-ray-logo.
- "utgave": KUN hvis coveret tydelig sier en spesiell utgave, f.eks. "Director's Cut", "Extended Edition", "Theatrical Cut", "Unrated", "Special Edition", "Collector's Edition", "Limited Edition", "Steelbook", "Anniversary Edition", "Remastered", "Criterion Collection". Ellers "".
- "mediatype": "Serie" hvis det står Season, Sesong, Series, Complete Series, Miniserie e.l., ellers "Film".
- "antall_disker": antall disker hvis det står på coveret (f.eks. "2-Disc", "2 disker", "3 Disc Set"), som et tall. Ellers "".
- "sone": regionkoden KUN hvis den tydelig står på forsiden (f.eks. et lite "B"-merke på Blu-ray, "Region 2" eller "PAL"). DVD: tall 0–8, Blu-ray/4K: A, B, C (flere → "A/B", alle → "ABC"), VHS/LaserDisc: PAL/NTSC/SECAM. Ellers "".
- "pris": kun tall hvis du ser en cover-pris, ellers "".
VIKTIG: Ikke gjett. Står noe ikke tydelig på bildet, svar "".`;

// Bakside: tekniske spesifikasjoner (bildeformat, alle språk), alder og utgave.
const PROMPT_BAKSIDE = `Dette er et bilde av BAKSIDEN av et filmcover, en TV-serie eller en tegneserie.
Returner ALLTID et JSON-objekt med disse feltene:
- "alder": aldersgrense, f.eks. "15", "18", "A", ellers "".
- "tekst": en LISTE med ALLE undertekstspråk som står oppført, f.eks. ["Norsk","Svensk","Dansk","Finsk"]. Tom liste [] hvis ingen.
- "lyd": en LISTE med ALLE lydspor inkludert lydformat, f.eks. ["Engelsk DTS-HD MA 5.1","Norsk Dolby Digital 2.0"]. Tom liste [] hvis ingen.
- "bildeformat": skjermformatet NØYAKTIG slik det er trykt, f.eks. "2.35:1", "1.85:1", "2.40:1", "16:9 Anamorphic Widescreen", "4:3".
  Les den lille tekniske teksten nøye – den står oftest i en boks/stripe nederst på baksiden, ved siden av lyd, undertekster, spilletid og region.
  Se etter ord som "Bildeformat", "Bilde", "Picture format", "Aspect ratio", "Screen format", "Format", "Widescreen", eller tall som "x.xx:1" og "16:9".
  Ikke forveksle med lydformat (5.1, 7.1, 2.0) eller oppløsning (1080p, 2160p). Står det ikke, svar "".
- "utgave": KUN hvis baksiden tydelig sier en spesiell utgave (Director's Cut, Extended Edition, Unrated, Steelbook o.l.). Ellers "".
- "format": f.eks. "Blu-ray", "4K UHD", "DVD", "Blu-ray 3D", "HD DVD", "LaserDisc", "VHS", "Betamax", "Hardcover" hvis det står på baksiden, ellers "".
  Svar "LaserDisc" hvis ordet "Laser" står noe sted (f.eks. "LaserDisc", "LaserVision"), hvis det står "LD", "CAV", "CLV", "Side 1 / Side 2" for platesider, eller hvis det står PAL eller NTSC uten noen DVD-, Blu-ray- eller VHS-logo.
- "mediatype": "Serie" hvis det står episoder, sesong, season e.l., ellers "Film".
- "antall_disker": antall disker hvis det står (f.eks. "2 disker", "Disc 1 + Disc 2", "3-Disc"), som et tall. Ellers "".
- "sone": regionkoden (sonen) hvis den er merket på baksiden. Den står oftest som et lite ikon i den tekniske stripa nederst, ved siden av aldersgrense, spilletid og lyd.
  DVD: et tall 0–8, ofte et tall inni en liten jordklode, eller "Region 2", "Sone 2", "Zone 2". Flere tall, f.eks. 2 og 4 → "2/4". "ALL", "Region 0" eller "Region free" → "0".
  Blu-ray / 4K UHD: bokstaven A, B eller C, ofte inni en liten sekskant eller sirkel. Flere bokstaver, f.eks. A og B → "A/B". Alle tre, eller "Region free" → "ABC".
  VHS / Betamax / LaserDisc: "PAL", "NTSC" eller "SECAM" hvis det står. HD DVD: som regel regionfri → "0".
  Ikke forveksle med aldersgrensen (f.eks. "15", "18", "A" for alle aldre i aldersmerket) eller disk-nummer. Står det ikke tydelig, svar "".
- "beskrivelse": 1–3 korte setninger på NORSK om hva filmen eller serien handler om, skrevet med egne ord ut fra handlingsteksten på bildet. Ikke avslør slutten, og ikke ta med reklame eller sitater fra anmeldelser. Står det ingen tekst om handlingen, svar "".
- "tittel_orig": originaltittel hvis den er nevnt, ellers "".
- "boks_navn": navnet på samleboksen hvis baksiden viser at det er en samleboks, ellers "".
- "titler": er det en SAMLEBOKS, en LISTE med ALLE filmtitlene som står oppført på baksiden, i rekkefølge (f.eks. ["Dr. No","From Russia with Love","Goldfinger"]). Maks 50. Står det disknummer, skriv det som "Disk 3: Goldfinger". Er det bare én film, returner [].
  Er det en TV-SERIE (sesong, komplett serie, miniserie), er episodelisten IKKE en samleboks: returner da "titler": [] og "boks_navn": "". Svar "mediatype": "Serie" hvis baksiden viser at det er en serie.
  List i stedet episodenavnene i "episoder": en LISTE med hvert episodenavn NØYAKTIG slik det står (ta med "S01E03", "1x03", "Episode 3" e.l. hvis det står). Maks 200. Ingen episoder → [].
VIKTIG: Ikke gjett. Ta bare med det som faktisk står på bildet.`;

// Tegneserier: samme felt for forside, bakside og "extra bilde" (typisk siden med utgivelsesinfo / kolofon).
const SIDEBESKRIVELSE = {
    forside: 'FORSIDEN (coveret)',
    bakside: 'BAKSIDEN',
    ekstra: 'en INNSIDE-side med utgivelsesinformasjon (kolofon/impressum, ofte innsiden av coveret eller første side)'
};
const promptTegneserie = (bildeType) => `Du er en ekspert på tegneserier og tegneserieblader, særlig norske og nordiske utgivelser.
Bildet viser ${SIDEBESKRIVELSE[bildeType] || SIDEBESKRIVELSE.forside} av en tegneserie.
Returner ALLTID et JSON-objekt med disse feltene:
- "tittel": tittelen slik den står på coveret (bare hvis det er forsiden), ellers "".
- "bladserie": UTGIVELSESSERIEN – bladet/serien som har nummeret, f.eks. "Donald Pocket", "Donald Duck & Co", "Pocket serien", "Fantomet", "Tex Willer", "Asterix", "Pondus Eliteserien". Ellers "".
- "hovedserie": hovedfiguren/tegneserien bladet hører til, f.eks. "Donald Duck" for Donald Pocket og Skrue Pocket, "Spider-Man" for Spider-Man-blader. Ofte det samme som bladserie (f.eks. "Pondus", "Fantomet"). For "Pocket serien" med Conan: "Conan". Ellers "".
- "univers": universet/rettighetshaveren hvis det er tydelig, f.eks. "Disney", "Marvel", "DC". Ellers "".
- "underserie": FIGUREN/temaet dette nummeret handler om, f.eks. "Onkel Skrue" i en Donald Pocket, "Conan" i Pocket serien. ALDRI navnet på selve utgivelsen/bladet (f.eks. ikke "Donald Ducks julehistorier", "Donald Pocket", "Julehefte") – det er bladserie. Ellers "".
- "nr": nummeret i serien, f.eks. "12" eller "12/1987" (bare nummeret hvis året står separat). Ellers "".
- "aar": utgivelsesåret for DETTE bladet/boka (4 siffer), ellers "".
- "opplag": opplag hvis det står, f.eks. "1. opplag", "2. opplag 1991".
  Står det FLERE opplag (f.eks. "1. opplag 1985, 2. opplag 1991, 3. opplag 1996" eller "1.–4. opplag"), svar bare med det SISTE/høyeste, f.eks. "3. opplag 1996".
  Står det ingenting om opplag, svar "". Står det bare en liste over tidligere utgivelser (se neste felt), svar også "".
- "tidligere_utgitt": står det en liste over TIDLIGERE utgivelser av samme innhold, f.eks. "Tidligere utgitt: 1969, 1975, 1985, 1995, 2005 (luksusutgave)",
  "Tidligere utgitt i Donald Pocket 12 (1972) og 120 (1990)" eller "Først utgitt 1969", svar med én tekst per tidligere utgivelse, slik den står,
  f.eks. ["1969", "1975", "1985", "1995", "2005 (luksusutgave)"]. Ta ikke med året for DETTE bladet. Ellers [].
- "forfatter": hvem som har skrevet (manus/tekst). Står både manus og tegner, ta med begge slik: "Manus: X, Tegner: Y". Ellers "".
- "oversatt_av": oversetter, f.eks. fra "Oversatt av", "Oversettelse", "Norsk tekst", "Översättning". Ellers "".
- "forlag": utgiveren/forlaget, f.eks. "Egmont", "Hjemmet", "Semic", "Bladkompaniet", "Serieforlaget", "Cappelen Damm". Ellers "".
- "spraak": språket bladet er skrevet på, på norsk, f.eks. "Norsk", "Svensk", "Engelsk".
- "land": landet bladet er gitt ut i, på norsk, f.eks. "Norge", "Sverige", "USA". Bruk forlagets adresse eller pris-valuta (kr/NOK = Norge) hvis det ikke står direkte. Ellers "".
- "format": f.eks. "Norsk hefte", "Julehefte", "Pocket", "Album", "Hardcover", "Manga", hvis det tydelig fremgår. Ellers "".
- "pris": kun tall hvis du ser en cover-pris, ellers "".
- "beskrivelse": 1–3 korte setninger på NORSK om hva bladet eller boka handler om, skrevet med egne ord ut fra handlingsteksten på bildet. Ikke avslør slutten, og ikke ta med reklame eller sitater fra anmeldelser. Står det ingen tekst om handlingen, svar "".
- "antall_sider": antall sider hvis det står, ellers "".
VIKTIG: Ikke gjett navn. Ta bare med det som faktisk står på bildet (unntak: språk og land kan utledes av teksten og prisen).`;

// Tegneserier: bilde av innholdsfortegnelsen / sidene som lister historiene
const PROMPT_KAPITLER = `Du er en ekspert på tegneserier, særlig norske og nordiske utgivelser (Donald Pocket, Donald Duck & Co, Fantomet, Tex, album).
Bildet viser innholdsfortegnelsen, eller en side som lister historiene/kapitlene i en tegneserie.
Returner ALLTID et JSON-objekt med disse feltene:
- "kapitler": en LISTE med hver historie/kapittel i rekkefølge, som tekst NØYAKTIG slik tittelen står.
  Står det hovedperson/serie foran tittelen (f.eks. "Donald Duck", "Onkel Skrue"), ta den med slik: "Donald Duck: Tittel".
  Står det sidetall, legg det til bak: "Tittel (s. 5)". Står det manus/tegner, legg det til bak: "Tittel – manus: X, tegner: Y".
  Ikke ta med annonser, leserbrev, kryssord, forsider eller tomme linjer. Maks 100. Ingen kapitler synlige → [].
- "forfatter": hvis én og samme person har skrevet alt, f.eks. "Carl Barks", ellers "".
- "bladserie": navnet på bladet/serien som utgis (f.eks. "Donald Pocket") hvis det står, ellers "".
- "hovedserie": hovedfiguren/tegneserien (f.eks. "Donald Duck") hvis det er tydelig, ellers "".
- "underserie": figuren/temaet på coveret (f.eks. "Onkel Skrue") hvis det er tydelig, ellers "".
- "univers": f.eks. "Disney", "Marvel", "DC" hvis det er tydelig, ellers "".
- "nr": nummeret hvis det står, ellers "".
VIKTIG: Ikke gjett. Ta bare med det som faktisk står på bildet.`;

// Tegneserier: bilde av en LISTE over numre i en serie (nettside, katalog, bok, egen liste) – brukes til ønskelisten
const PROMPT_SERIELISTE = `Du er en ekspert på tegneserier, særlig norske og nordiske utgivelser.
Bildet viser en LISTE over utgivelser/numre i en tegneserieserie, f.eks. fra en nettside, en katalog, baksiden av et blad, en bok eller en håndskrevet liste.
Returner ALLTID et JSON-objekt med disse feltene:
- "serie": navnet på serien/bladet hvis det står (f.eks. "Donald Pocket", "Pondus Eliteserien"), ellers "".
- "utgaver": en LISTE med ett objekt per nummer som står på bildet, i rekkefølge: {"nr": "12", "tittel": "Tittel slik den står", "aar": "1985"}.
  "nr" er bare nummeret som tekst (f.eks. "12", "12A", "2/1985"). Står det ikke noe nummer, men titlene er nummerert i rekkefølge, bruk plassen i listen.
  "tittel" og "aar" settes til "" hvis de ikke står. Ta med ALLE linjene, også de som er krysset av eller markert. Ikke ta med overskrifter, priser eller annonser. Maks 400.
VIKTIG: Ikke gjett. Ta bare med det som faktisk står på bildet.`;

// Brettspill: samme felt for forside, bakside og ekstra bilde
const SPILLTYPER = ['Brettspill', 'Kortspill', 'Samlekortspill', 'Terningspill', 'Brikkespill', 'Partyspill', 'Quizspill', 'Ordspill', 'Ferdighetsspill', 'Escape- og mysteriespill', 'Rollespill', 'Miniatyrspill', 'Puslespill', 'Annet'];   // samme liste som i index.html
const promptBrettspill = (bildeType) => `Du er en ekspert på brettspill, kortspill og familiespill.
Bildet viser ${bildeType === 'bakside' ? 'BAKSIDEN av spillesken' : bildeType === 'ekstra' ? 'en annen del av spillet (f.eks. siden av esken, reglene eller innholdet)' : 'FORSIDEN av spillesken'}.
Returner ALLTID et JSON-objekt med disse feltene:
- "tittel": spillets navn NØYAKTIG slik det står (ikke oversett). Er det en utvidelse, skal BÅDE grunnspillets navn og utvidelsens eget navn med, også når de står på hver sin linje eller i ulik størrelse: "CATAN" med "Sjøfarere" under → "Catan: Sjøfarere". Tittelen på en utvidelse skal aldri være bare grunnspillets navn hvis utvidelsens navn står på esken. Ikke ta med slagord, forlag eller priser (Spiel des Jahres o.l.). Ser du ikke navnet, svar "".
- "tittel_orig": originaltittelen hvis den står i tillegg, ellers "".
- "er_utvidelse": true bare hvis det tydelig står at det er en utvidelse eller tilleggspakke (Expansion, Utvidelse, Erweiterung, "krever grunnspillet"), ellers false.
- "grunnspill": navnet på grunnspillet hvis det er en utvidelse, ellers "".
- "spillserie": navnet på serien spillet hører til, KUN når det går fram av esken, f.eks. "Exit" på "Exit: Den glemte øya", "Ticket to Ride" på "Ticket to Ride: Norden", "Catan" på "Catan: Sjøfarere". Ellers "".
- "spilltype": hva slags spill det er, NØYAKTIG en av disse: ${SPILLTYPER.join(', ')}. Velg ut fra teksten og bildet på esken:
  spillebrett = Brettspill, bare kort = Kortspill, kort som samles og byttes (Pokémon, Magic) = Samlekortspill, mest terninger = Terningspill, brikker uten brett (domino, Rummikub) = Brikkespill, lek for en gruppe = Partyspill, spørsmål og svar = Quizspill, bokstaver og ord = Ordspill, stable eller knipse = Ferdighetsspill. Er du usikker, svar "".
- "beskrivelse": 1–2 korte setninger på NORSK om hva spillet går ut på, skrevet med egne ord ut fra teksten på esken. Ingen reklame («morsomt for hele familien»). Ikke gjenta antall spillere, tid eller alder. Står det ingen tekst om hva man gjør i spillet, svar "".
- "utgave": KUN hvis det tydelig står en spesiell utgave, f.eks. "Jubileumsutgave", "Deluxe", "Junior", "Reiseutgave", "2nd Edition". Ellers "".
- "spillere_min" og "spillere_maks": antall spillere som tall. "2-4" → 2 og 4. Bare "2 spillere" → 2 og 2. "3+" → 3 og null. Står det ikke, svar null.
- "spilletid_min" og "spilletid_maks": spilletid i MINUTTER som tall. "30-60 min" → 30 og 60. "45 min" → 45 og 45. "1-2 timer" → 60 og 120. Står det ikke, svar null.
- "alder": laveste alder som tall, f.eks. 10 for "10+" eller "fra 10 år". Står det ikke, svar null.
  Tallene står ofte i små ikoner: hoder/personer = spillere, klokke/timeglass = tid, tall med pluss eller ansikt = alder. Ikke bland dem. Advarselen "ikke for barn under 3 år" (0-3-merket) er IKKE alderen.
- "aar": utgivelsesåret (4 siffer) hvis det står, f.eks. ved ©. Ellers "".
- "designer": spillets opphavsperson(er), f.eks. "Klaus Teuber". Ikke illustratøren. Ellers "".
- "forlag": utgiveren, lest fra logo eller tekst, f.eks. "Ravensburger", "Egmont", "Asmodee". Står det flere, velg den norske/nordiske. Ellers "".
- "spraak": språket teksten på esken er skrevet på, på norsk, f.eks. "Norsk", "Engelsk". Er samme tekst trykt på flere språk, list dem med komma, f.eks. "Norsk, Svensk, Dansk". Er det bare et navn og ingen annen tekst, svar "".
- "strekkode": sifrene under strekkoden hvis ALLE er tydelige, ellers "".
VIKTIG: Ikke gjett, og ikke bruk det du vet om spillet fra før. Ta bare med det som faktisk står på bildet.`;

export default async function handler(req, res) {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Kun POST er tillatt' });
    if (!(await kreverInnlogging(req, res))) return;

    const { bildeBase64, erBakside, kategori, bildeType } = req.body;
    if (!bildeBase64) return res.status(400).json({ error: 'Mangler bilde' });

    const aiPrompt = kategori === 'tegneserie'
        ? (bildeType === 'kapitler' ? PROMPT_KAPITLER : bildeType === 'serieliste' ? PROMPT_SERIELISTE : promptTegneserie(bildeType || (erBakside ? 'bakside' : 'forside')))
        : kategori === 'brettspill' ? promptBrettspill(bildeType)
        : (erBakside ? PROMPT_BAKSIDE : PROMPT_FORSIDE);

    try {
        const response = await fetch("https://api.openai.com/v1/chat/completions", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`
            },
            body: JSON.stringify({
                model: "gpt-4o-mini",
                response_format: { type: "json_object" },
                temperature: 0,          // mindre gjetting
                messages: [
                    {
                        role: "user",
                        content: [
                            { type: "text", text: aiPrompt },
                            { type: "image_url", image_url: { url: bildeBase64, detail: "high" } }
                        ]
                    }
                ],
                max_tokens: bildeType === 'serieliste' ? 8000 : 3000   // nok til lange språk-, film- og episodelister (serielister: opptil 400 numre)
            })
        });

        const data = await response.json();
        if (!response.ok || !data.choices) {
            console.error("OpenAI feil:", data);
            return res.status(502).json({ error: (data.error && data.error.message) || 'Feil fra OpenAI' });
        }

        let aiSvar;
        try {
            aiSvar = JSON.parse(data.choices[0].message.content.trim());
        } catch (e) {
            console.error("Klarte ikke tolke AI-svar:", data.choices[0].message.content);
            return res.status(502).json({ error: 'AI-svaret var ikke gyldig JSON.' });
        }

        res.status(200).json(aiSvar);

    } catch (error) {
        console.error("OpenAI feil:", error);
        res.status(500).json({ error: 'Klarte ikke analysere bildet.' });
    }
}
