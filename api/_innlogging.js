// Felles sjekk for /api/-adresser som bruker betalte nøkler: bare innloggede og godkjente brukere slipper inn.
// Filer som starter med _ blir ikke egne adresser i Vercel.
// Adressen og nøkkelen er de samme offentlige («anon») som i index.html – ikke hemmelige.
const SUPABASE_URL = 'https://wlmeevxwzrxvvcpchfyh.supabase.co';
const SUPABASE_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndsbWVldnh3enJ4dnZjcGNoZnloIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTExMjY4MjQsImV4cCI6MjEwNjcwMjgyNH0.8DF7iBxqvKm0WNzmiVzwfSSLjS7XdYFwr5Aq4oKdOgE';

// Gir true når brukeren slipper inn. Ellers er svaret allerede sendt.
export async function kreverInnlogging(req, res) {
    const m = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || '');
    if (!m) { res.status(401).json({ error: 'Du må være innlogget.' }); return false; }
    try {
        // Databasen kontrollerer innloggingsbeviset og om brukeren er godkjent
        const svar = await fetch(SUPABASE_URL + '/rest/v1/rpc/er_godkjent', {
            method: 'POST',
            headers: { apikey: SUPABASE_ANON, Authorization: 'Bearer ' + m[1], 'Content-Type': 'application/json' },
            body: '{}',
            signal: AbortSignal.timeout(8000)
        });
        if (svar.status === 401) { res.status(401).json({ error: 'Innloggingen er utløpt. Logg inn på nytt.' }); return false; }
        if (!svar.ok) throw new Error('Supabase svarte ' + svar.status);
        if ((await svar.json()) !== true) { res.status(403).json({ error: 'Kontoen er ikke godkjent.' }); return false; }
        return true;
    } catch (e) {
        console.error('Innloggingssjekk feilet:', e);
        res.status(503).json({ error: 'Kunne ikke kontrollere innloggingen. Prøv igjen.' });
        return false;   // ved tvil slipper ingen inn
    }
}
