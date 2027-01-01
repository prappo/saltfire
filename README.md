# Saltfire

**Play it here: https://prappo.github.io/saltfire/**

Drive, fly, sail and explore a volcanic island city. An original open-world adventure that runs in the browser, built with [three.js](https://threejs.org). Every name, place, character and song in it is made up, and every model and texture is made by the code. Most sounds are recordings of real engines, boats, planes, animals and weather. [CREDITS.md](CREDITS.md) names the people who made them.

## Play

**On a computer:** open https://prappo.github.io/saltfire/

**Start the story** plays the nine jobs in order. **Free roam** opens everything at once, with no jobs to do.

**On an iPad, as an app that works without the internet:**

1. Open https://prappo.github.io/saltfire/ in Safari.
2. Tap the Share button at the top right, the square with an arrow pointing up.
3. Tap **View More** or scroll down, then choose **Add to Home Screen**.
4. Leave **Open as Web App** switched on and tap **Add**.
5. Start Saltfire once from its new icon while the iPad is online, and wait for the title. From then on it starts without the internet.

The app keeps its own saved game, so add it before starting a story. When a newer version is online, the app fetches it the next time it is connected and uses it from the start after that.

The same address can be saved as an app on a Mac (Safari: **File > Add to Dock**; Chrome: the install icon in the address bar), on Windows and on Android. **Save as an app** on the title screen shows the steps for the device it runs on.

**Tested** in Google Chrome on a Mac, and in Safari and as a Home Screen app on a simulated iPad (iPadOS 26.5). It has not been tried on a real iPad yet.

## What there is to do

- **Drive** cars, a bus, a tow truck, a motorbike, a monster truck that flattens junk cars, a beach buggy, go-karts and an ice cream van.
- **Fly** a propeller plane, a seaplane, a jet, a helicopter, a hot-air balloon and a glider that opens whenever you are high up.
- **Sail** speedboats, water scooters, a skiff and a hovercraft that also runs on land.
- **Explore** 30 postcard places, 20 treasure chests with riddles, 14 hats and 10 lost cats. Biscuit the dog comes along and sniffs things out.
- **Play** on the giant slide, trampolines, big wheel, big swing and zip lines, kick a giant football, ride steam geysers into the air, and win five races, a hoop course in the sky and a buoy course at sea.

Planes wait at the airfield, boats at the jetties, and most games are on the beach. The map (`M`) shows them all, and picking a postcard you have found takes you straight there.

## Controls

The full list is on the **Controls** page in the game. It also covers gamepads and touch screens.

| | |
|---|---|
| Walk, drive | `W` `A` `S` `D` |
| Look around | Mouse or arrow keys |
| Run | `Shift` |
| Jump or climb, handbrake | `Space` |
| Get in or out | `F` |
| Use, open, stroke a pet | `E` |
| Fly up, fly down | `Space`, `Shift` |
| Glider | `Space` in the air |
| Map, postcards | `M` |
| Skip a scene | `T` |
| Pause | `Esc` |

## For parents

- There is no romance, no nudity and no blood. Everyone is fully dressed, and people who are knocked out sit down and see cartoon stars.
- It is still an action game in the style of a city crime adventure: there are cartoon fights and guns, cars can be taken, the police give chase, and one story job robs a bank. **Free roam** can be enjoyed without any of that.
- **Easy** is the normal setting: more health, longer timers, slower rivals and calmer police. A vehicle that gets stuck, or leaves the road in a race, is put back by itself. After one failed try, the game offers to skip that part. **Settings > Difficulty** has a harder choice.
- No accounts, adverts, purchases or chat. Progress is saved only in the browser it is played in.

## Battery and speed

- **Settings > Pictures a second** is 30 or 60. Tablets start with 30, which needs the least power.
- Low and Medium graphics use a light way of drawing made for tablets: simpler shadows, no mirror images on wet streets, and fewer things drawn far away. Tablets start with Medium.
- The game draws next to nothing while a menu or the map is open, and stops completely in a hidden tab or when nobody has touched anything for a while.
- **Settings > Graphics** goes from Low to Ultra. "Keep it smooth automatically" lowers the sharpness when the device is struggling.

## Working on the game

With [Node.js](https://nodejs.org) installed:

```bash
npm install
npm run dev      # then open http://localhost:5173
npm run build    # makes a new dist folder
```

Everything that is pushed to `main` is built and put online by GitHub on its own (`.github/workflows/pages.yml`). It takes about a minute.

**As one file:** `npm run build` puts the whole game into `dist/index.html`. It runs when double-clicked, without the internet. For another web host, upload everything inside `dist`. The address has to start with `https`, or browsers will not store the game for playing offline.

| Folder | What it holds |
|---|---|
| `src/core` | Input, sound, radio music, saving, battery use, the app on the Home Screen, shared helpers |
| `src/assets/sounds` | The recordings, cut and looped, and the list of who made them |
| `src/app` | The part that keeps a copy on the device for playing offline |
| `public` | App icons and the app's name card for the device |
| `src/gfx` | Materials, sky and weather, water, particles, picture effects |
| `src/world` | The island: terrain, streets, buildings, plants, places to discover |
| `src/entities` | People, vehicles, pets, hats, the player and the camera |
| `src/game` | Rules, traffic, police, races, rides, exploring and the story engine |
| `src/game/jobs` | The nine story jobs |
| `src/ui` | Screens, map, on-screen display and touch controls |
