# Elijah's Truck Yard

A learn-to-read game for a young truck fan, built around real work vehicles: construction, rescue, airport, farm, road and snow machines. It runs in a browser and is laid out for a 10-inch iPad in landscape.

**Play it:** https://joshuarjs.github.io/elijahs-truck-yard/

## What is in it

| Area | What you do |
|---|---|
| Truck stories | Read a five-line story about one vehicle and spell the missing word. Finishing a story unlocks that vehicle. |
| Sorting yard | Tell look-alike letters apart (b, d, p and friends). |
| Road crew | Read whole sentences. |
| Hitch up | Match rhyming words to hitch trailers to a truck. |
| Convoy | Put words in order to build a sentence. |
| Parking lot | Match the trucks. |
| Weigh station | Math as short truck stories: counting, adding and taking away, in three levels (to 10, 20 and 30). |
| Science lab | Science questions on animals, plants, the body, space, weather, materials and machines. |
| Garage | Every vehicle with its facts, sorted into seven groups. |
| Workshop | Paint, horns, places, weather and setups (trailers, loads and attachments). |
| Build site | Nine plans to build step by step with a crew of three trucks: a house, a bridge, a road, a pool, a water pipe, a wind turbine, a road repair, a log cabin and a snowy runway. |
| Drive | A 3D yard where up to three unlocked vehicles can be driven and worked: dig and haul rocks, lift loads, tow, plow, pick up riders and more. |

At the moment there are 88 vehicles, 108 stories and 127 science questions. Vehicles unlock through three licence levels as stories are finished.

Everything is read aloud by a recorded voice, and there is a mute button in the top bar. A grown-up panel (hold the gear on the home screen) has the settings: speech speed, math level, play-time rules, try-out mode and progress.

## Put it on an iPad

1. Open the link above in Safari while on Wi-Fi.
2. Tap Share, then **Add to Home Screen**.
3. Open it from the new icon and leave it open for a few minutes while it saves its files (about 62 MB).
4. The grown-up panel shows "Offline: ready" when everything is saved. After that it works with no internet.

Progress is saved on the device only. Nothing is sent anywhere.

## What is in this repo

Plain web files, no build step:

- `index.html`: the app, games and interface
- `trucks3d.js`: the 3D vehicles and driving yard (uses `three.min.js`)
- `v/`: voice packs, `h/`: horn recordings, `fonts/`: typefaces
- `sw.js`, `manifest.json`, icons: offline support and the Home Screen app
- `pico.js`, `facefinder.bin`: on-device face detection for the optional camera check; no pictures leave the device

To host a copy elsewhere, put the files on any https web host. Opening `index.html` straight from a folder will not load the voices or the 3D yard.

Vehicles are generic models. No maker badges or company liveries are used.

Version 1.34.1
