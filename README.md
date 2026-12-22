# CalisthenicsTracker

Een PWA om je progressie naar complexe calisthenics-skills bij te houden. Elk doel
(handstand push-up, muscle-up, L-sit, pistol squat, front lever, eerste pull-up) is opgeknipt in kleinere stappen die
je met progressive overload traint. De **skill tree** laat zien hoe die stappen samen naar
het einddoel leiden. Per oefening zie je **grafieken** van je beste set en je totale volume.

## Functies

- **Skill tree per doel.** Stappen hebben voorwaarden, en een stap gaat open zodra alle
  voorwaarden gehaald zijn. Jij bepaalt zelf wanneer een stap gehaald is (knop *Markeer als gehaald*).
- **Loggen.** Per set leg je reps of houdtijd vast, plus hulp (band of voetsteun) en extra
  gewicht. Het formulier neemt de instellingen van je vorige training over.
- **Progressie binnen elke oefening (fases).** Elke stap heeft een reeks sets/reps- of houdtijddoelen,
  bijvoorbeeld 3×5 → 3×6 → 3×7 → 3×8. Haal je het doel van je huidige fase, dan stelt de app de volgende
  fase voor, maar jij beslist. Per stap staan de onderbouwing en de bronnen. Waar geen onderbouwing te
  vinden was, staat de progressie leeg en vul je die zelf in.
- **Uitvoering.** Per stap een voorbeeldvideo (YouTube wordt in de app afgespeeld, of een eigen foto- of
  videolink) en een omschrijving met cues die je zelf kunt aanpassen.
- **Verslepen.** Houd een stap in de boom of in de lijst (*Ladder aanpassen*) ingedrukt en sleep hem naar
  een andere plek. Dat verandert alleen de weergave, niet de voorwaarden. "Standaardindeling" zet de boom terug.
- **Ondersteunende oefeningen.** Oefeningen die spiergroepen voor een doel trainen, maar niet in de
  progressie zitten (bijv. ring rows, de ring pull-up ladder). Ze staan onder de boom op de pagina van
  het hoofddoel en tellen niet mee in het percentage. Dit zijn stappen die als *ondersteunend* gemarkeerd
  zijn, plus schema-oefeningen die aan het hoofddoel (algemeen) gekoppeld zijn.
- **Ondersteuning per oefening.** Elke oefening heeft alleen de keuzes die erbij passen, per set in te
  vullen: band (Band 1 = lichtst t/m 5 = zwaarst), box (15/30/45 cm + platen), verhoging (cm),
  gewicht (kg), zaktijd (s), apparaat (bijv. stang/ringen) en voetsteun. Instelbaar via *Stap aanpassen*.
  Per oefening laat een grafiek zien hoe de hulp afneemt (lichtere band, lagere box) of het gewicht stijgt.
  Een band of voetsteun telt als hulp voor het fasedoel, behalve bij oefeningen waar hulp bij hoort.
- **Ladders.** Een stap kan een ladder zijn (1-2-3-…-top-…-2-1). De fase is de top; het logformulier
  vult de treden vooraf in. Voorbeeld: de Ring pull-up ladder bij het muscle-up-doel.
- **Grafieken per hoofddoel.** Op de pagina van een hoofddoel staan het aantal gehaalde stappen in de tijd,
  de sets per week (laatste 12 weken) en per oefening je beste set en je zwaarste gewicht.
- **Grafieken.** Per oefening zie je je beste set en je totale volume per training, met de
  richtwaarde als stippellijn. Een 🎯-label verschijnt als je de richtwaarde zonder hulp haalt.
- **Trainingsschema.** Je weekschema per dag (sets × reps, rust), met oefeningen gekoppeld aan een stap
  of hoofddoel. Per dag kun je "Vandaag gedaan" afvinken. Een sjabloon voor een Push/Pull/Legs-schema
  van 5 dagen is meteen te laden.
- **Tijd.** Per oefening een schatting (sets × (werktijd + rust), ±3 s per herhaling) die je zelf kunt
  overschrijven, plus de tijd per dag en per doel. Kies "Tijd beschikbaar" bij een dag om te zien
  wat er past; oefeningen op *Extra* vallen als eerste af.
- **Belasting per doel.** Gepland per week (dagen, sets, minuten) en werkelijk, als gemiddelde over de
  laatste 4 weken, op basis van je logs en afgevinkte dagen.
- **Standaarddoelen toevoegen.** Nieuwe standaarddoelen (zoals *Eerste pull-up*) voeg je toe via
  Instellingen. Bestaande gebruikers krijgen ze dus niet automatisch.
- **Ladders aanpassen.** Je kunt doelen en stappen toevoegen, wijzigen, verwijderen en van
  volgorde veranderen, en de voorwaarden zelf instellen.
- **Data.** Je kunt je data exporteren en importeren als JSON. De app werkt offline.

## Drie versies

Rechtsonder zit de knop **Versie**. Daarmee wissel je tussen drie looks met dezelfde functies.
De keuze wordt per apparaat onthouden.

| Versie | Look | Doelen | Ladder | Grafieken | Schema |
|---|---|---|---|---|---|
| **Club** | zwart, vette koppen in hoofdletters, roze/lime | kaarten met balk | skill tree | lijn | alle dagen onder elkaar |
| **Notitieboek** | licht papier, schreefletter, lijnen | inhoudsopgave | genummerde tijdlijn per niveau | staafjes | tabel per dag |
| **Pulse** | licht lila, rond, kleurrijk | tegels met ring | kolommen per niveau (swipen) | vlak | dagkiezer, kaartjes |

## Onderbouwing van de standaardprogressies

- **Herhalingen:** dubbele progressie volgens de r/bodyweightfitness Recommended Routine. Begin op 3×5,
  voeg elke training een herhaling per set toe tot 3×8, en ga dan naar de volgende stap.
- **Houdtijden:** 3 sets van 10–30 s; ga door naar de volgende stap bij 30 s (RR L-sit en Skill Day).
- **Oefeningspecifiek:** waar een bron concrete getallen geeft, gaan die voor. Voorbeelden: pike push-ups
  van 5×5 naar 3×8–12 (Experience Life), HSPU-negatives 4–5 × 1–4 met 5 s zakken (Box Life),
  chest-to-wall 3 × 20–30 s vóór balanswerk (GMB).
- Elke stap is gelabeld als *Uit de bron*, *Algemeen principe toegepast* of leeg (*niets gevonden*).
- De video's zijn geselecteerd op titel en beschrijving. Controleer of ze passen bij hoe jij de oefening
  wilt uitvoeren, en vervang ze waar nodig.

## Opslag

- Zonder Firebase-config blijft alles lokaal (localStorage) op het apparaat.
- Met Firebase log je in met Google en wordt je data opgeslagen in Firestore:
  `users/{uid}` (ladders en gehaalde stappen) en `users/{uid}/logs/{id}` (trainingen).
  Bij je eerste login gaat je lokale data mee naar de cloud.

## Firebase koppelen

1. Maak een Firebase-project aan en voeg een **web-app** toe.
2. Zet **Authentication → Google** aan en voeg je GitHub Pages-domein toe
   (`reversedaan.github.io`) bij *Authorized domains*.
3. Maak een **Firestore-database** aan en plak de inhoud van `firestore.rules` bij *Rules*.
4. Vul `js/firebase-config.js` in met de web-config.

## Lokaal draaien

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

## Publiceren

Zet GitHub Pages aan via *Settings → Pages → Deploy from branch → main / (root)*.
Verhoog na elke release `VERSION` in `sw.js`, zodat telefoons de nieuwe versie ophalen.

## Structuur

```
index.html            app-shell
css/styles.css        styling
fonts/                Archivo, Barlow Condensed, Fraunces, Space Grotesk (zelf gehost, SIL OFL)
js/app.js             schermen en routing
js/store.js           opslag (lokaal + Firestore)
js/chart.js           SVG-grafieken
js/defaults.js        standaard progressieladders
js/firebase-config.js Firebase-config (invullen)
sw.js                 service worker (offline)
firestore.rules       beveiligingsregels Firestore
```
