# DFSRADAR

What the weather does to MLB, NFL, college football, golf and NASCAR, live at
[dfsradar.com](https://dfsradar.com). The forecasts are free; the PRO boards put our
number for each prop beside the books' price, and every call is graded in public.
Part of the DFS Kitchen family.

| Path | What it is |
|---|---|
| `/` `/weather/` | What matters today, and every sport's forecast |
| `/mlb/` `/nfl/` `/cfb/` `/pga/` `/nascar/` | Each sport's games: the forecast and what weather like it does |
| `/props/` and `/props/<sport>/` | The boards: the top call free, the rest PRO |
| `/atlas/` | Every venue in 3D with its weather history |
| `/record/` | Every graded call, wins and losses |
| `/pro/` | Membership ($15/mo, or DFS Kitchen All-Access) |
| `/posts/` | Posts for X, written from the live numbers. Not linked or listed for search |
| `/privacy/` `/terms/` | What is specific to DFSRADAR, on top of DFS Kitchen's own policies. Linked in the footer, under Get PRO and in the sign-up window |

Static GitHub Pages: plain HTML, one stylesheet (`site/assets/dr.css`) and a few shared
scripts (`dr.js` shell and helpers, `feeds.js` one shape for every feed, `props.js` boards
and cards, `hub.js` cross-sport summaries). `site/pro/gate.js` is the membership check.

## How the numbers are made

Python 3.12, no third-party packages except numpy in the yearly MLB fit.

- **`scripts/effects.py`** is what weather is worth: one tested effect per league for
  football, and heat plus park-by-park wind for baseball. Averages of a few similar games
  and players' own weather splits were tested against it and dropped.
- **MLB** `scripts/daily_build.py` (free slate) and `scripts/pro/build.py` (home run
  chances, strikeout projections), on the models in `scripts/mlb/`.
- **NFL** `scripts/nfl/weekly_build.py`, `scripts/nfl/ourline.py` (our number for a player
  in this weather) and `scripts/pro/nfl_build.py` (the calls).
- **College** `scripts/cfb/`, `scripts/pro/cfb_build.py` (trench board) and
  `scripts/pro/cfb_totals.py` (weather totals).
- **Golf and NASCAR** `scripts/pga/`, `scripts/nascar/` and their builders in `scripts/pro/`.

Each model file says how it was tested and what failed. Calls are archived when they post
(`data/pro/*_predictions/`), never change afterwards, and are graded by `scripts/pro/*_grade.py`.

## The 3D models

`site/assets/venue3d.js` draws every venue (three.js, loaded only when a model is shown).
What we know to be true of a place sits in a few tables there: real fence distances
(`PARKS`), what stands beyond the wall (`LANDMARK`), tracks (`TRACKS`), golf courses
(`COURSES`) and team colors. Everything else is generic, and the captions say so. The road
courses are drawn from OpenStreetMap: outline, pit lane and grandstands are in
`scripts/nascar/schedule.py`. Wind is only drawn when the forecast has its direction;
otherwise it shows in a flag.

## What runs when

- **`clock.yml`** starts everything else at Eastern times (`scripts/ci/clock.py` holds the
  timetable), because GitHub delivers scheduled triggers hours late. It keeps its own time on
  two GitHub wait timers: the environments `clock-60-minutes` and `clock-10-minutes` in the
  repository's settings. Don't delete them.
- **`daily.yml`** MLB, four times a day. Its four files (`site/data.json`, `accuracy.json`,
  `pro/data.json`, `pro/record.json`) are deployed but not committed.
- **`nfl-weekly.yml` `cfb-weekly.yml` `pga-weekly.yml` `nascar-weekly.yml`** daily.
- A sport build that fails starts itself again on another machine, twice at most.
- Forecasts come from the National Weather Service, six to seven days ahead, and from MET
  Norway (nine days) for venues abroad, for games further out, and whenever the first doesn't
  answer (`scripts/wx.py`). Both are free for a site that sells a subscription; Open-Meteo's
  free service is not. A game neither answers for keeps its last forecast.
- **`publish.yml`** redeploys after a build commits or a page changes, carrying the live MLB
  files forward. `scripts/ci/prepare_site.py` stamps versions, the sitemap and the forecast
  text into the pages on the way out.
- **`build-history.yml`** each January: Retrosheet's new season, then the MLB models are
  refitted and tested. `nfl-history.yml` and `cfb-history.yml` do the same for football.
- **`atlas.yml`** rebuilds the venue pages.

Secrets: `ODDS_API_KEY`, `CFBD_API_KEY`, and optionally `OPEN_METEO_API_KEY`: a paid
Open-Meteo key, only for adding a finished season's weather to the history files. Without it
those rebuilds leave the files as they are.

## Each year

- Season dates in `site/assets/dr.js` (`SEASON`).
- Golf and NASCAR schedules in `scripts/pga/schedule.py` and `scripts/nascar/schedule.py`.
- Ballpark or stadium moves in `scripts/parks.py`, `scripts/nfl/stadiums.py`.

## Known limits

- Retrosheet doesn't record roof position, so past roofs are inferred with the rule the
  live page uses (closed at 95° or above, 48° or below, or 45% rain).
- Past ballpark weather is taken at 1 PM or 7 PM local by day or night game.
- The current MLB season joins the history once Retrosheet publishes it.
