"""Public Dutch privacy policy and support pages (used as App Store Privacy/Support URLs)."""
from fastapi import APIRouter
from fastapi.responses import HTMLResponse

CONTACT = "maximverwaal553@gmail.com"
router = APIRouter()

PAGE = """<!DOCTYPE html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title} · Horeca Checklijst</title>
<style>body{{font-family:-apple-system,Helvetica,Arial,sans-serif;max-width:720px;margin:0 auto;padding:24px 20px 48px;color:#1C1C1A;background:#F7F5F1;line-height:1.6}}
h1{{color:#2E4F3B;font-size:28px;line-height:1.25}}h2{{color:#2E4F3B;font-size:19px;margin-top:28px}}a{{color:#2E4F3B}}li{{margin:4px 0}}
.muted{{color:#6B6B66;font-size:14px}}</style></head><body>{body}</body></html>"""

PRIVACY = f"""<h1>Privacybeleid Horeca Checklijst</h1>
<p class="muted">Laatst bijgewerkt: december 2026</p>
<p>Horeca Checklijst helpt horecazaken om de inwerkvoortgang van hun personeel bij te houden. In dit privacybeleid lees je welke gegevens we bewaren, waarom, en hoe je ze verwijdert.</p>
<h2>Welke gegevens bewaren we?</h2>
<ul>
<li><strong>Accounts van leidinggevenden:</strong> naam, e-mailadres, een versleuteld wachtwoord en de rol (eigenaar of leidinggevende).</li>
<li><strong>Bedrijfsgegevens:</strong> bedrijfsnaam, afdelingen, taken en notities bij afdelingen.</li>
<li><strong>Personeel:</strong> namen van medewerkers, hun afdeling, welke taken zijn afgetekend, door wie en wanneer, en korte notities bij aftekeningen.</li>
<li><strong>Foto's:</strong> de achtergrondfoto en het logo die je zelf uploadt.</li>
<li><strong>Pushmeldingen:</strong> een apparaattoken, alleen als je herinneringen aanzet, om je herinneringen te sturen.</li>
</ul>
<h2>Waarvoor gebruiken we ze?</h2>
<p>Alleen om de app te laten werken: inloggen, checklijsten en voortgang tonen, certificaten maken, herinneringen sturen en wachtwoord-herstelmails versturen. Gegevens van een bedrijf zijn alleen zichtbaar voor de leidinggevenden van dat bedrijf.</p>
<h2>Waar worden ze opgeslagen?</h2>
<p>De gegevens worden beveiligd opgeslagen bij onze hostingpartner Emergent (servers en bestandsopslag). Verbindingen zijn altijd versleuteld (HTTPS).</p>
<h2>Hoe lang bewaren we ze?</h2>
<ul>
<li>Zolang je account bestaat.</li>
<li>Verwijderde medewerkers en leidinggevenden staan 30 dagen in "Recent verwijderd" en worden daarna definitief verwijderd.</li>
<li>Als je je account verwijdert, worden je gegevens direct verwijderd.</li>
</ul>
<h2>Geen tracking, geen advertenties</h2>
<p>We gebruiken geen advertenties en geen tracking of analysediensten van derden. We verkopen of delen je gegevens niet met anderen.</p>
<h2>Gegevens verwijderen</h2>
<p>In de app: <strong>Instellingen → Account verwijderen</strong>. De eigenaar verwijdert zo het hele bedrijf met alle gegevens; een leidinggevende verwijdert zo alleen de eigen login. Je kunt ons ook mailen met een verzoek tot inzage of verwijdering.</p>
<h2>Contact</h2>
<p>Vragen over privacy? Mail naar <a href="mailto:{CONTACT}">{CONTACT}</a>.</p>"""

SUPPORT = f"""<h1>Hulp &amp; contact</h1>
<p>Heb je een vraag over Horeca Checklijst, gaat er iets mis of heb je een idee? We helpen je graag.</p>
<p>Mail naar <a href="mailto:{CONTACT}">{CONTACT}</a>. We reageren meestal binnen twee werkdagen.</p>
<h2>Veelgestelde vragen</h2>
<ul>
<li><strong>Wachtwoord vergeten?</strong> Tik op het inlogscherm op "Wachtwoord vergeten" en volg de stappen in de e-mail.</li>
<li><strong>Collega toevoegen?</strong> Deel de uitnodigingscode uit Instellingen → Leidinggevenden.</li>
<li><strong>Account verwijderen?</strong> Instellingen → Account verwijderen.</li>
</ul>
<p><a href="/api/privacy">Privacybeleid</a></p>"""


@router.get("/privacy", response_class=HTMLResponse, include_in_schema=False)
async def privacy() -> HTMLResponse:
    return HTMLResponse(PAGE.format(title="Privacybeleid", body=PRIVACY))


@router.get("/support", response_class=HTMLResponse, include_in_schema=False)
async def support() -> HTMLResponse:
    return HTMLResponse(PAGE.format(title="Hulp & contact", body=SUPPORT))
