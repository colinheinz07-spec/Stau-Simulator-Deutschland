# Verkehrsmengen und Kapazitäten ab Version 0.10.50

## Was die Karte anzeigt

Ein Tipp auf eine Hauptfahrbahn öffnet die Streckendetails. Unter **Verkehr im Jahresmittel** steht der durchschnittliche tägliche Verkehr (DTV) in beiden Fahrtrichtungen zusammen. Daneben zeigt die App den Anteil in der gewählten Fahrtrichtung und den Schwerverkehrsanteil am Querschnitt. Der aktuell simulierte Verkehrsfluss und die aufnehmbare Fahrzeugmenge sind dagegen Stundenwerte in Kfz/h.

Die Standardkarte enthält 3.394 Hauptfahrbahnabschnitte auf 21 Autobahnen (Version 0.10.53). Der bundesweite Datenbestand kann auch weitere Kartenausschnitte versorgen. Eine Zählstelle erweitert das befahrbare Straßennetz nicht.

Fehlt die lokale Datei mit den Zählstellen, verwendet die Simulation regionale Schätzwerte. Auf der A1 sinkt die geschätzte Spitzenbelastung vom Kölner Ring in Richtung Blankenheim. Die A4 erhält an der Kölner Stadtzufahrt einen eigenen Ansatz, da der Verkehr von der A3 erst am Kreuz dazukommt. An der A3 nimmt in diesem Ersatzmodell nachts auch der Anteil der freiwilligen Abbieger an Autobahnkreuzen ab. Diese Annahmen ersetzen keine gemessenen Abbiegeströme.

## Quellen und Bearbeitung

© Bundesanstalt für Straßen- und Verkehrswesen (BASt), Automatische Zählstellen auf Autobahnen und Bundesstraßen. Die folgenden Daten wurden ausgewählt, gefiltert, zusammengefasst und für die Simulation umgerechnet. Für die Zähldaten gilt [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

- [Jahresauswertung 2025, CSV](https://www.bast.de/DE/Themen/Digitales/HF_1/Massnahmen/verkehrszaehlung/Daten/2025_1/Jawe2025.csv?view=renderTcDataExportCSV)
- [Jahresauswertung 2024, CSV](https://www.bast.de/DE/Themen/Digitales/HF_1/Massnahmen/verkehrszaehlung/Daten/2024_1/Jawe2024.csv?view=renderTcDataExportCSV)
- [Stundenwerte der Autobahnen 2025, ZIP](https://www.bast.de/videos/2025_A_S.zip)

Der Import übernimmt 953 Autobahnzählstellen aus 2025 und ergänzt 110 fehlende Stationsnummern aus 2024. Er prüft unter anderem die Koordinaten, die Zahl der Fahrstreifen, den Gesamtverkehr, die Richtungssummen und den Schwerverkehr. Einzelne Abbiegebeziehungen sind ausgeschlossen. Die beiden Richtungswerte ergeben zusammen den veröffentlichten DTV. Kleine Rundungsdifferenzen werden in der zweiten Richtung ausgeglichen.

947 Zählstellen liefern für jede der 168 Wochenstunden in beiden Richtungen mindestens zwölf verwendbare Werte mit Kennzeichen `-` oder `u`. Der mittlere Tageswert jeder Richtung muss innerhalb von 20 Prozent des Jahreswerts liegen. Die App normiert den Wochengang je Richtung auf diesen Jahreswert. Bei hinreichend vollständigen Monaten kommt ein Monatsfaktor hinzu. Die Interpolation zwischen Stundenmitten erfolgt in deutscher Ortszeit. Feiertage verwenden das Sonntagsprofil. Für die drei Bundesländer der Standardkarte gelten zusätzlich die hinterlegten Ferienanpassungen.

## Zuordnung zur Strecke

| Anzeige | Berechnung |
| --- | --- |
| Zählstelle | Maximal 250 m Abstand auf derselben Autobahn. Beide Richtungsfahrbahnen können denselben Querschnitt verwenden. |
| Interpoliert | Zwei räumlich gegenüberliegende Zählstellen auf derselben Autobahn, höchstens 32 km je Seite und zusammen höchstens 45 km entfernt. Die nähere Station hat mehr Gewicht. |
| Näherung | Eine Zählstelle auf derselben Autobahn innerhalb von 32 km. |
| Schätzung | Regionaler Ansatz für Ahrtal-Zubringer, sonst Median der Autobahn oder vergleichbarer Autobahnnummern. |

Die Standardkarte ordnet die Werte jeder einzelnen Fahrbahnzelle zu. Sie ermittelt die Richtung über den zusammenhängenden Streckenverlauf. Der Abstand ist die Luftlinie. Besonders an großen Kreuzen und in engen Kurven können die Übergänge deshalb vom tatsächlichen Verkehr abweichen. Fehlt der Wochengang, verwendet die App gemittelte Stundenanteile von zwölf Zählstellen mit ähnlichen Tagesmengen und Schwerverkehrsanteilen. Fehlende Schwerverkehrsanteile werden aus derselben Autobahn oder einem Modellansatz ergänzt und mit „ca.“ gekennzeichnet.

## Zuflüsse und Kapazität

Der Startbestand beruht auf der typischen Stundenmenge, der freien Geschwindigkeit und der Länge der jeweiligen Zelle. Danach kommen neue Fahrzeuge ausschließlich über Netzgrenzen und öffentliche Zufahrten ins Modell. Der Regler skaliert diese Nachfrage. Anschlussstellen erhalten einen Anteil der Nachfrage an der tatsächlichen Einmündung. Mehrere Zufahrtszweige teilen sich ihr gemeinsames Budget. Bei angeschnittenen Zubringern werden bereits über andere Autobahnen einfahrende Fahrzeuge berücksichtigt. Die Anteile an Anschlussstellen und Kreuzen bleiben Schätzungen. Der tatsächliche Durchfluss hängt auch von Stau, Abfahrten, Umleitungen und umliegenden Zuflüssen ab.

Das Modell setzt 1.800 Kfz/h je Fahrstreifen bei 15 Prozent Schwerverkehr an. Für den Schwerverkehr gilt als Modellannahme ein Pkw-Gleichwert von 1,8. Die Kapazität je Fahrstreifen ergibt sich aus `round(1800 × 1,12 / (1 + 0,8 × SV-Anteil))`, bei mehr als drei Fahrstreifen mit dem Faktor 0,985 vor der Rundung. Das ist eine Schätzung für die Simulation. Die BASt-Zählstellen messen die Verkehrsstärke. Fahrstreifensperrungen und Verkehrsdichte senken die momentan nutzbare Kapazität. Für Rampen gelten weiterhin eigene Grenzen für die Auf- und Abfahrt.

## Datenstand erneuern

Der GitHub-Workflow „BASt-Verkehrsprofile aufbereiten“ erzeugt ein prüfbares Archiv mit Jahresdateien und `profiles.json`. Eine Aktualisierung ist auch mit lokal gespeicherten Originaldateien möglich.

```sh
python3 scripts/import-bast.py Jawe2024.csv Jawe2025.csv --hours 2025_A_S.zip --output profiles.json
node scripts/package-bast.mjs profiles.json
npm run check
```

Die Tests prüfen den freigegebenen Datenstand einschließlich Referenzwerten in Dernbach und Koblenz. Bei einem neuen Jahr die Werte mit den Quelldateien abgleichen und die Prüfungen aktualisieren. Die fertige Datei `web/data/bast-profiles.js` wird gemeinsam mit der Karte ausgeliefert. Im Betrieb ist kein Abruf bei der BASt erforderlich.
