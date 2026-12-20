# CalisthenicsTracker

Een PWA om je progressie naar complexe calisthenics-skills bij te houden. Elk doel
(handstand push-up, muscle-up, L-sit, pistol squat) is opgeknipt in kleinere stappen die
je met progressive overload traint. De **skill tree** laat zien hoe die stappen samen naar
het einddoel leiden. Per oefening zie je **grafieken** van je beste set en je totale volume.

## Functies

- **Skill tree per doel.** Stappen hebben voorwaarden, en een stap gaat open zodra alle
  voorwaarden gehaald zijn. Jij bepaalt zelf wanneer een stap gehaald is (knop *Markeer als gehaald*).
- **Loggen.** Per set leg je reps of houdtijd vast, plus hulp (band of voetsteun) en extra
  gewicht. Het formulier neemt de instellingen van je vorige training over.
- **Grafieken.** Per oefening zie je je beste set en je totale volume per training, met de
  richtwaarde als stippellijn. Een 🎯-label verschijnt als je de richtwaarde zonder hulp haalt.
- **Ladders aanpassen.** Je kunt doelen en stappen toevoegen, wijzigen, verwijderen en van
  volgorde veranderen, en de voorwaarden zelf instellen.
- **Data.** Je kunt je data exporteren en importeren als JSON. De app werkt offline.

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
css/styles.css        styling (donker thema)
js/app.js             schermen en routing
js/store.js           opslag (lokaal + Firestore)
js/chart.js           SVG-grafieken
js/defaults.js        standaard progressieladders
js/firebase-config.js Firebase-config (invullen)
sw.js                 service worker (offline)
firestore.rules       beveiligingsregels Firestore
```
