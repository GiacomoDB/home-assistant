# Packages

`packages/` holds one HA [package](https://www.home-assistant.io/docs/configuration/packages/)
per feature: the automation plus any helper entity it needs, in one file so
neither can be installed without the other. Each file's header explains the
details; this is the overview.

They deploy on every push to `main` (HA pulls them; see
[SETUP.md](SETUP.md#automatic-deploys)). `ha.py validate` checks them first:
YAML syntax, required automation fields, and the filename rule that
`!include_dir_named` imposes (letters, digits, underscores).

## Alerts

| Package | Alerts when |
|---|---|
| `water_leak.yaml` | Any `device_class: moisture` sensor is wet. Repeats every 5 minutes for up to an hour at high priority, with an all-clear when it dries. The only alert where minutes matter, so the loudest. |
| `bath_humidity.yaml` | The bathroom stays above 70% for two hours *and* 10+ points above the hall: sustained damp, not the spike after a shower. |
| `cat_water_anomaly.yaml` | Yesterday's fountain intake is 35%+ off the trailing 7-day average, either way. Ships the statistics sensor it depends on. |
| `bedroom_air.yaml` | Bedroom CO₂ at 1200 ppm for 10 minutes (open a window; every 3 h at most), PM2.5 at 20 for 5 minutes (with a "Run purifier 1 h" button; hourly at most), and at 07:30 a note on last night's CO₂ and PM2.5 peaks and the purifier's running time, only when there's something in it. The two alerts are quiet 23:00–07:00. |
| `bedroom_purifier.yaml` | The purifier is on but not running, or its filter is due (see below). |
| `heating.yaml` | The thermostat is unreachable for 30 minutes, tado ignores HA's setpoint for 30 minutes, or the bedroom stays 2° short for 2 hours (see below). |

All of them push to `notify.mobile_app_pixel_8_pro` and also raise a persistent
notification, so an alert survives an undelivered push. `notify_target` at the
top of each automation's `variables:` is the one place to change that
(`python3 scripts/ha.py entities 'notify.*'` lists the alternatives). Each
carries a `tag`, so a repeat replaces the previous notification instead of
stacking, and a `channel`, so Android can tune each alert type.

Each also goes to **ntfy**, a second path to the phone that needs neither
Google's push service nor the companion app: `rest_command.ntfy_home`, from
`ntfy.yaml`, posts to the topic `home` on the self-hosted ntfy server. The
water leak goes at ntfy's top priority, the rest at the default. The
server's address and the token are secrets on HA
([SETUP.md](SETUP.md#secrets-on-ha)). ntfy has no `tag`, so repeats stack
there.

## Heating — `heating.yaml`

HA owns the heating schedule and drives tado **locally over HomeKit**: tado's
cloud API allows 100 calls a day without Auto-Assist, too few to schedule
through. Every target is the bedroom's, measured by its own sensor at all
hours, and tado is sent `target + (tado reading − bedroom reading)`.

Controlled from the dashboard's **Heating** view: a slider holds a temperature
until the next block, plus Boost / Cancel / Resume. Changes from the tado dial
or app pause it until the next block; a boost ends the pause. It starts in
shadow mode, and needs the HomeKit thermostat renamed to `climate.heating`;
see the file header. Turning Live off after it has written leaves tado on the
last setpoint until "resume schedule" in the tado app.

Boiler time comes from the one figure HomeKit gives: tado's `hvac_action`,
`heating` while it calls for heat. `binary_sensor.heating_boiler` holds it,
and two `history_stats` sensors add up hours today (kept per day long-term)
and over the last 7 days.

## Sensors for the dashboards

- **`appliances.yaml`**: the numbers behind the **Appliances** view. A status
  line per SmartThings device, cycle counters for the washer, dryer and vacuum
  (with long-term statistics, so they chart per week and month; SmartThings
  has no counter of its own), the last wash's and dry's length and energy, and
  when each machine last finished and the vacuum last ran. Also a watchdog:
  SmartThings only pushes, over one cloud connection that dies silently every
  day or two, so after an hour with no update from any of its entities (the
  vacuum dock alone reports every 15 minutes) it reloads the integration, at
  most once an hour, and logs it in the logbook.
- **`litter_box.yaml`**: gives the litter box occupancy sensor a 10-minute
  cooldown, so a cat holding still mid-visit doesn't count twice, and counts
  today's visits with `history_stats`, since the occupancy sensor alone has no
  statistics to chart.
- **`energy.yaml`**: the electricity unit rate, set from the laptop
  dashboard's Energy page and kept across restarts, so measured kWh can show
  in pounds. There's no smart meter to read a tariff from.

## The server — `vps.yaml`

The VPS that runs the website and Jellyfin, read from the house. Its public
status payload gives `sensor.vps_disk`, `sensor.vps_memory` and
`sensor.vps_containers_down`; `binary_sensor.vps_problem` turns on after ten
minutes of it not answering, a container being down, or the disk at 85%, and
shows in the attention card and the tablet's warnings. It stays off while
the router says the house's own line is down. Nothing here notifies: the
server alerts the phone by itself.

The same package reads the Met Office's notes for today from the server's
API (`sensor.met_office_alerts`), which the tablet shows under the
temperature. It needs an API key, one of three secrets
([SETUP.md](SETUP.md#secrets-on-ha)).

## Bedroom purifier — `bedroom_purifier.yaml`

The purifier is powered through a GRILLPLATS plug. By hand, every dashboard
runs it for 30 minutes, 1 hour or 2 hours (`timer.bedroom_purifier`), on with
no timer, or off, through `script.bedroom_purifier_run` (`minutes`, 0 = no
timer) and `script.bedroom_purifier_stop`.

By itself:

- **At night, 22:00–07:00**: on when the Alpstuga reads PM2.5 at 10 µg/m³ or
  more for 2 minutes (or at 22:00 if it's already that bad), off at 3 or less
  for 10 minutes or at 07:00. A timer that ends at night with the air still
  bad hands the purifier to the automation instead of switching it off.
- **Before bed, 21:30**: 30 minutes if PM2.5 averaged 5 or more over the last
  two hours. Part of "Auto at night", which is the night automation's on/off.
- **With the vacuum**: on while the robot vacuum cleans, and 30 minutes after
  it stops, if the purifier was off when it started.

Each automation only turns off what it turned on itself (two flags,
`input_boolean.bedroom_purifier_auto_on` and `..._vacuum_on`), so a run
started by hand, from a dashboard or the plug's button, is left alone.

It also checks itself. `binary_sensor.bedroom_purifier_not_running` is on
when the plug is on but draws under 3 W, which is the purifier in standby with
its own button off. `sensor.bedroom_purifier_filter_hours` counts the hours it
really runs on the current filter, and the filter is due at 4000 hours or 12
months; "New filter" on the dashboards starts the count again. Either one
shows in every dashboard's warnings (`binary_sensor.bedroom_purifier_attention`)
and sends an alert, pushed 07:00–23:00 only.

It ignores the monitor's "air quality" sensor, which reads poor most nights
because of CO₂, and a purifier doesn't lower CO₂. The purifier itself has to
be left switched on, so it starts when the plug restores power.

## Christmas tree — `christmas_tree.yaml`

The tree's lights are on a GRILLPLATS plug in the living room
(`switch.living_room_grillplats_tree`). `schedule.christmas_tree` has it on
17:00–02:00 and 05:00–07:00 every day, and
`automation.christmas_tree_schedule` switches the plug at each edge of a block
and at no other time.

A single press of button 1 on the BILRESA dual button by the tree toggles it;
so do the dashboards and the plug's own button. A change by hand holds until
the next edge, then the schedule takes over again. A double press turns it on
for an hour (`timer.christmas_tree`) and then hands it back to the schedule:
on if a block is running, off if not. The schedule doesn't switch the plug
while that hour runs, so a double press at 01:30 lasts until 02:30. Button 2
and the long press are unassigned.

If the plug was offline at an edge, it's set to the schedule as soon as it's
back. The schedule's on/off is the dashboards' "Schedule" switch: off when the
tree comes down. `sensor.christmas_tree_status` says it in one line; changing
the times means changing the blocks and the `edges` list in that sensor.

The tree's own lights must be left on at their controller, so they light when
the plug restores power. If the plug is on but the tree draws under 1.5 W for
5 minutes (lit, it draws about 3.3 W), `binary_sensor.christmas_tree_lights_off`
turns on: it shows in every dashboard's warnings and sends an alert, pushed
07:00–23:00, at most every 12 hours.

## Thread flight recorder — `thread_log.yaml`

Every 15 minutes, and whenever a Matter device drops out or comes back,
`scripts/thread_snapshot.py` appends one line to
`/config/thread_log/YYYY-MM.jsonl`: every router's neighbour and route tables
(so each battery device's parent and signal), roles, partition and leader,
reboot counts and boot reasons, plus which nodes are unreachable and whether
they answer a ping. It only reads; battery devices are never queried, their
link comes from their parent's table. About 20 MB a month at most; finished
months are gzipped and only the last three are kept.

Nothing acts on it. It's there for the next time a sensor drops: what the mesh
looked like before, and the moment it happened. How to read it is in the
[investigations toolbox](investigations/README.md#reading-the-thread-log).
It also adds `sensor.matter_devices_unavailable`, the count of offline Matter
devices with their names in `devices`, which is what triggers the extra
snapshots.

The script lives in `scripts/` and `pull_packages.py` copies it to
`/config/deploy/`. A deploy that changes `pull_packages.py` only takes effect
from the next one, so the first deploy of this package needs a rerun
(`gh run rerun <id>`) before the script is there.

## Deploy plumbing — `deploy.yaml`

Two shell commands, `pull_packages` and `rollback_packages`, that CI calls to
deploy this folder (and the custom cards in `www/`). See [SETUP.md](SETUP.md#automatic-deploys).
