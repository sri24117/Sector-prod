# SEctOr Companion: local WordPress test kit

Runs the plugin on a throwaway WordPress in Docker and checks every route the way
SEctOr's WordPress connector calls it. Nothing here touches a real site, and the last
step deletes everything it created.

## Before you start

- Docker Desktop (Windows or Mac) or Docker Engine (Linux), running.

## Run it

From this folder (`plugins/wordpress/test-kit`):

```sh
docker compose up -d db wordpress   # start MariaDB and WordPress (first run downloads images)
docker compose run --rm setup       # install WordPress, activate the plugin, create an Application Password
docker compose run --rm test        # run the 12 checks below
docker compose down -v              # stop and delete everything
```

The test site's address is `http://wordpress`, which only works between the kit's
containers, so it is not meant to be browsed from your machine.

## What `test` checks

| # | Check | Expected |
| - | ----- | -------- |
| 1 | `GET /wp-json/sector/v1/status` without a password | 401 |
| 2 | Same, with the Application Password | 200 |
| 3 | `GET /schema` on a fresh site | 200 and `jsonLd: null` |
| 4 | `POST /schema` without `expectedJsonLd` | 400 |
| 5 | `POST /schema` with a schema that has no `@type` | 400 |
| 6 | First `POST /schema` with `expectedJsonLd: null` | 200 |
| 7 | `GET /schema` returns what was saved | 200 and `@type: NGO` |
| 8 | Homepage `<head>` contains the JSON-LD | 1 block |
| 9 | `</script>` inside the data is escaped | escaped |
| 10 | Same `POST` again (stale `expectedJsonLd`) | 409 |
| 11 | Restore to empty (`jsonLd: null`) | 200 |
| 12 | Homepage no longer contains the JSON-LD | gone |

The last line prints `N passed, N failed`.

## Testing on your own staging site

After the kit passes, install `../sector-companion` on a staging copy of a real site
(Plugins → Add New → Upload, after zipping the folder). Create an Application Password
under Users → Profile, connect it in SEctOr, and apply one schema fix. Then check the
page source for the `application/ld+json` block and use SEctOr's undo. Application
Passwords need https on a real site.

This kit was written without a Docker daemon to run it on, so if a check fails, read the
failing line before assuming the plugin is at fault.
