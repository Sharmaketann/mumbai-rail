# Commuter features: fares, nearest station, share my train, station pages

Date: 2026-12-14.

## What's new

| Feature | Where | How it works |
|---|---|---|
| **Fares** | Each route option shows "≈ ₹…" plus the breakdown when the trip mixes operators | Distance bands for Lines 2A/7/9 and Line 3 (₹10 for up to 3 km … ₹80 above 42 km). One fare per unbroken stretch on one operator. Line 9 is fared separately. Changing operator means a separate fare. Line 1 shows ₹40 above 8 km, otherwise a ₹10–30 range, because its station-to-station table isn't published officially. All fares are approximate single journeys before passes and card discounts. |
| **Nearest station** | 📍 button under the home button | The browser's location is used on the device only and never sent anywhere. Walking distance is the straight-line distance × 1.3 at 75 m/min. Outside the metro area it says how far away you are. A blue dot marks you. |
| **Share my train** | "Share" in the on-board strip | A link `?ride=<trip>&on=<date>` that opens the same scheduled train for someone else ("Shared train → …"). It uses the phone's share sheet, or copies the link. Old links show the same scheduled train today and say so. Finished trains say they've finished. |
| **Station pages** | "Photos & station info →" on every station card | A side panel (a full sheet on phones) with a photo slideshow (swipe, ← → keys, buttons), opening date, how often trains run now, first and last trains, next stations with distances, and Wikipedia and OpenStreetMap links. Every station has its own link: `?station=AND&about=1`. |

## Sources

- **Photos:** Wikimedia Commons, found through Wikidata (each station's main image, files tagged as depicting it,
  and its Commons category) by `pipeline/fetch_photos.py`. Only CC0, CC BY, CC BY-SA and public-domain photos are
  kept, and each is credited with author, licence and a link. Images aren't copied: browsers load Wikimedia's own
  thumbnails. Coverage: 50 of 73 stations have their own photos; the rest show their line's train photos.
- **Station facts:** this map's timetable plus Wikidata (opening dates, CC0).
- **Fares:** see the header of `app/src/fares.ts`. They were checked against the reported fares for Gundavali → Kashigaon (₹50),
  Aarey JVLR → Cuffe Parade (₹60) and Versova → Ghatkopar (₹40).

## Checks

- Performance: 60 fps with the CPU slowed 4×.
- Accessibility: 0 axe violations in 6 states, now including the About panel and the on-board strip with Share. The line-coloured buttons and links now pick readable text colours: dark text on Line 2A's yellow, darker or lighter link colours.
- Acceptance 7/7 (the last three runs; one earlier run reported 6/7 without a recorded cause). Offline 11/11.
- New features tested in headless Chrome:
  - A simulated location near S V Road finds Andheri, about 950 m and 13 min.
  - The share link opens the train for the receiver; old and finished links handled.
  - Fares in 7 journeys.

## Known limits

- Line 1 short-trip fares are a range until an official table is available.
- 23 stations have no photo of their own yet; anyone can add one on Wikimedia Commons, and rerunning the pipeline picks it up.
- Some photos show operator signs. They're real photos of the stations, credited to their authors, not the app's own branding.
