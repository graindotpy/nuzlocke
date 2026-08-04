# Nuzlock tracker

<a href="https://www.buymeacoffee.com/nuzlocketracker" target="_blank">
<img
    src="https://www.buymeacoffee.com/assets/img/custom_images/yellow_img.png" 
    alt="Buy Me A Coffee" 
    style="height: 41px !important;width: 174px !important;box-shadow: 0px 3px 2px 0px rgba(190, 190, 190, 0.5) !important;-webkit-box-shadow: 0px 3px 2px 0px rgba(190, 190, 190, 0.5) !important;" 
/>
</a>

This project is designed for tracking Nuzlocke runs, the Pokemon
you've encountered and their status. But it also provides information
and adivce for Bosses you face. 

### SoulLink mode

SoulLink connects two runs of the same game. Encounters at the same location
form a pair, the active party is shared by pair, and a death on either side is
applied to both players. Each run remains usable in the normal tracker while a
small background client synchronizes changes with PostgreSQL.

To enable SoulLink locally or on Render:

1. Copy `.env.example` to `.env` and provide an external PostgreSQL
   `DATABASE_URL`.
2. Run `yarn db:migrate` once to create the `soullink_sessions` table.
3. Build and start the Node deployment with `yarn build && yarn start`.

The supplied `render.yaml` configures the free Docker web service. Set its
`DATABASE_URL` and `SOULLINK_CREATE_KEY` secrets in Render before deploying.
Use a private random creation key of 16-128 non-space ASCII characters; only the
person starting a new session needs to enter it. This keeps the public create
endpoint from being used to fill a small personal database. The start command
runs the idempotent migration before accepting traffic, which is also safe on
free instances without shell access. `DATABASE_SSL` and
`DATABASE_SSL_REJECT_UNAUTHORIZED` can be adjusted to match the database
provider's TLS instructions.

On Render's free web plan, the service sleeps after 15 minutes without inbound
traffic and can take about a minute to wake. An open SoulLink client polls the
service and therefore keeps it awake during a play session. Keep using the
external PostgreSQL database for durable state; Render's own free PostgreSQL
instances expire after 30 days. See the
[current free-instance limits](https://render.com/docs/free).

SoulLink membership is protected by a device-local member token. The invite
code is used once by the second player; clearing browser data also clears that
device's ability to reconnect, so players should keep normal `.nzsav` exports
as backups.

### Native Pokémon save import

The save importer accepts a user-selected, decrypted Pokémon save and creates a
new local tracker run after an explicit encounter review. The first release is
limited to official Generation III-IX games that have a Nuzlocke.app tracker.
Party order is imported exactly;
ambiguous locations, duplicate encounter locations, eggs, and unmatched forms
must be mapped, placed at a custom location, or explicitly skipped.
Imported runs are marked local-only and are excluded from the site's tracker
analytics beacon.

Raw saves are sent as bounded `application/octet-stream` requests to a small
headless .NET worker in `tools/pkhex-parser`. The worker reads from stdin,
parses in memory with PKHeX.Core, emits a restricted JSON response, and does not
persist the source bytes. Node starts it without a shell and applies independent
input, output, concurrency, upload-deadline, and parser-timeout limits. The
worker intentionally receives only an allowlist of runtime environment values,
but it still runs as a process inside the web container rather than as a full
security sandbox. Deploy it as a separate constrained service if your threat
model requires process, filesystem, or network isolation. Public deployments
should also apply an edge or reverse-proxy rate limit to `/api/import/save`;
the application-level concurrency and deadlines are global resource bounds,
not per-client abuse prevention.

PKHeX.Core is GPL-3.0-or-later. The isolated worker, its exact dependency lock,
license, notices, and development instructions are in
[`tools/pkhex-parser`](tools/pkhex-parser/README.md). The rest of this repository
continues to use its existing license; consult qualified counsel before changing
the distribution boundary.

The production image builds both runtimes:

```sh
docker build -t nuzlocke-tracker .
```

For local development outside Docker, publish the worker as a self-contained
executable and set `PKHEX_PARSER_PATH`, or publish it as a framework-dependent
.NET 10 DLL and set `PKHEX_PARSER_DLL`. See `.env.example` for the remaining
bounded-import settings.

Render must run the supplied `Dockerfile`. Render treats a service runtime as
immutable, so an existing native Node service must be recreated as a Docker
service before applying `render.yaml`; retain its existing secrets and
environment values (including BigQuery analytics values, if used) and custom
domain during that migration.

### Contributing

Currently, I'm working through entering the data for all existing
games but this can easily be made to support mods or other game
formats.

If you want to contribute you will need to provide 2 files, the
`routes.txt` and `league.txt` which should be in the following format
below named after the generation, e.g. `oras.txt`

**League data**
```
--1|Gym Leader Name|Gym Leader Speciality|/image/path
pokemon|level|move1,move2,move3,move4|ability|held-item
pokemon|level|move1,move2,move3,move4|ability|held-item
pokemon|level|move1,move2,move3,move4|ability|held-item
```

**Route data**
```
Route 1
Route 2
--Gym battle|1|gym-leader
Route 3
```

**Patches**
Patches are needed by
[RomHacks](https://en.wikipedia.org/wiki/ROM_Hacking) as they often
make changes to abilities, moves, items, and stats.

To support a **RomHack** you will need to provide a patches file containing the following

```
--item
item name|item sprite|item description

--move
name|type*|power*|description 

--ability
name|description

--pokemon
hp,atk,def,spa,spd,spe*|name|type1,type2*
```

`*` denotes optional fields, you can leave these blank but you must
include the necessary number of `|`s, e.g. `cut||90` will just modify
the power of `cut`

Pokemon stats are a **comma** `,` separated list, but you should only
include the modifications, e.g. `,,100` will modify the defense to
`100`

You can find extensive examples of these in the [Nuzlocke.data](https://github.com/domtronn/nuzlocke.data) project.


### Alternatives

There are a lot of alternatives out there, and whilst they don't meet
the needs I personally was looking for, you should absolutely check
them out and thank their creators.

- [Nuzlock tracker](https://nuzlocke.netlify.app/) - An all in one nuzlocke manager (most similar) 
- [Nuzlocke tracker](https://ashenfactory.github.io/nuzlocke-tracker/) - A simple in order route tracker
- [Nuzlog](https://techyfatih.github.io/Nuzlog/) - A journal, team and item manager
- [Nuzlocke Generator](https://nuzlocke-generator.herokuapp.com/) - Image creator for runs 

### Useful links

- [Sentry](https://sentry.io/organizations/nuzlocke-tracker/issues/?project=6109144) - Sentry error tracking
- [Analytics](https://nuzlocke-analytics.vercel.app/) - Page views and click trackingc
- [Updates & Support](https://www.buymeacoffee.com/dashboard) - Follow feature updates and support me
- [PixelIt](https://giventofly.github.io/pixelit/#tryit) - A Pixelator for making custom assets
- [Usprited](https://github.com/linuxenko/usprited) - A sprite sheet editor & CSS generator

<!-- https://www.fiverr.com/kohari_nk/make-pixel-16x16-icon?context_referrer=search_gigs&source=top-bar&ref_ctx_id=cf16eab512166c55524582f57bd11493&pckg_id=1&pos=4&context_type=auto&funnel=cf16eab512166c55524582f57bd11493&imp_id=0d9b6187-ef6d-4936-b92e-b8ca99a75986 -->


<!--
Script for testing on webpagetest

window.localStorage.setItem('nuzlocke', '1')
window.localStorage.setItem('nuzlocke.1','{"__team":["Cerulean City","Route 20","Route 3","Mt. Ember"],"Starter":{"id":0,"pokemon":"cyndaquil","location":"Starter"},"Pallet Town":{"id":1,"pokemon":"clamperl","location":"Pallet Town"},"Route 1":{"id":3,"pokemon":"zigzagoon-galar","location":"Route 1"},"Viridian City":{"id":5,"pokemon":"spearow","location":"Viridian City"},"Route 22":{"id":6,"pokemon":"paras","location":"Route 22"},"Route 2":{"id":7,"pokemon":"zigzagoon","location":"Route 2"},"Viridian Forest":{"id":8,"pokemon":"surskit","location":"Viridian Forest"},"Pewter City":{"id":12,"pokemon":"espurr","location":"Pewter City"},"Route 3":{"id":13,"pokemon":"meowth-alola","location":"Route 3"},"Route 4":{"id":14,"pokemon":"magikarp","location":"Route 4"},"Mt. Moon":{"id":15,"pokemon":"zubat","location":"Mt. Moon"},"Route 24":{"id":17,"pokemon":"slakoth","location":"Route 24"},"Route 25":{"id":19,"pokemon":"mantyke","location":"Route 25"},"Cerulean City":{"id":21,"pokemon":"luvdisc","location":"Cerulean City"},"Route 5":{"id":23,"pokemon":"growlithe","location":"Route 5"},"Route 6":{"id":24,"pokemon":"qwilfish","location":"Route 6"},"Vermillion City":{"id":25,"pokemon":"farfetchd-galar","location":"Vermillion City"},"Digletts Cave":{"id":27,"pokemon":"diglett-alola","location":"Digletts Cave"},"S.S. Anne":{"id":28,"pokemon":"wimpod","location":"S.S. Anne"},"Route 11":{"id":30,"pokemon":"golett","location":"Route 11"},"Route 9":{"id":32,"pokemon":"shelmet","location":"Route 9"},"Rock Tunnel":{"id":33,"pokemon":"stunfisk-galar","location":"Rock Tunnel"},"Route 10":{"id":34,"pokemon":"tynamo","location":"Route 10"},"Pokémon Tower":{"id":36,"pokemon":"runerigus","location":"Pokémon Tower"},"Route 12":{"id":37,"pokemon":"dewgong","location":"Route 12"},"Route 8":{"id":38,"pokemon":"girafarig","location":"Route 8"},"Route 7":{"id":39,"pokemon":"inkay","location":"Route 7"},"Celadon City":{"id":40,"pokemon":"honedge","location":"Celadon City"},"Saffron City":{"id":43,"pokemon":"mudkip","location":"Saffron City"},"Route 16":{"id":49,"pokemon":"durant","location":"Route 16"},"Route 17":{"id":50,"pokemon":"muk-alola","location":"Route 17"},"Route 18":{"id":51,"pokemon":"altaria","location":"Route 18"},"Fuschia City":{"id":52,"pokemon":"poliwag","location":"Fuschia City"},"Safari Zone":{"id":55,"pokemon":"klefki","location":"Safari Zone"},"Route 15":{"id":56,"pokemon":"tsareena","location":"Route 15"},"Route 14":{"id":57,"pokemon":"charjabug","location":"Route 14"},"Route 13":{"id":58,"pokemon":"mantine","location":"Route 13"},"Power Plant":{"id":59,"pokemon":"manectric","location":"Power Plant"},"Route 19":{"id":60,"pokemon":"shellder","location":"Route 19"},"Route 20":{"id":61,"pokemon":"wailord","location":"Route 20"},"Seafoam Islands":{"id":62,"pokemon":"vanilluxe","location":"Seafoam Islands"},"Cinnabar Island":{"id":66,"pokemon":"dhelmise","location":"Cinnabar Island"},"Pokémon Mansion":{"id":71,"pokemon":"liepard","location":"Pokémon Mansion"},"Route 21":{"id":73,"pokemon":"qwilfish","location":"Route 21"},"Route 23":{"id":76,"pokemon":"fearow","location":"Route 23"},"Victory Road":{"id":77,"pokemon":"medicham","location":"Victory Road"},"Three Island":{"id":88,"pokemon":"smeargle","location":"Three Island"},"Mt. Ember":{"id":89,"pokemon":"coalossal","location":"Mt. Ember"},"Treasure Beach":{"id":90,"pokemon":"meltan","location":"Treasure Beach"},"Berry Forest":{"id":91,"pokemon":"durant","location":"Berry Forest"},"Bond Bridge":{"id":92,"pokemon":"hawlucha","location":"Bond Bridge"},"Cape Brink":{"id":93,"pokemon":"feebas","location":"Cape Brink"},"Kindle Road":{"id":94,"pokemon":"eelektross","location":"Kindle Road"},"Cerulean Cave":{"id":99,"pokemon":"machamp","location":"Cerulean Cave"}}')
window.localStorage.setItem('nuzlocke.consent', 'true')
window.localStorage.setItem('nuzlocke.saves', '1|1683021373039>1683185762250|Web Page Test Data|radred|01110100|1')
window.localStorage.setItem('nuzlocke.theme', 'dark')
-->
