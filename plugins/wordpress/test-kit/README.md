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
docker compose run --rm test        # run the 18 checks below
docker compose down -v              # stop and delete everything
```

The test site's address is `http://wordpress`, which only works between the kit's
containers, so it is not meant to be browsed from your machine.

## What `test` checks

| # | Check | Expected |
| - | ----- | -------- |
Setup creates a `sector` user with the plugin's **SEctOr Connector** role and an Application
Password for it, plus one for `admin` that is only used to prove administrators are refused.

| # | Check | Expected |
| - | ----- | -------- |
| 1 | `GET /wp-json/sector/v1/status` without a password | 401 |
| 2 | Same, as the SEctOr Connector user | 200 |
| 3 | Status says the user is not an administrator | `admin: false` |
| 4 | Status reports the plugin version | `0.3.0` |
| 5 | Status as an administrator | 403 |
| 6 | Connector user lists users | 403 |
| 7 | Connector user changes site settings | 403 |
| 8 | `GET /schema` on a fresh site | 200 and `jsonLd: null` |
| 9 | `POST /schema` without `expectedJsonLd` | 400 |
| 10 | `POST /schema` with a schema that has no `@type` | 400 |
| 11 | First `POST /schema` with `expectedJsonLd: null` | 200 |
| 12 | `GET /schema` returns what was saved | 200 and `@type: NGO` |
| 13 | Homepage `<head>` contains the JSON-LD | 1 block |
| 14 | No raw `<` from the data reaches the page | none |
| 15 | `<` in the data is written as `\u003C` | escaped |
| 16 | Same `POST` again (stale `expectedJsonLd`) | 409 |
| 17 | Restore to empty (`jsonLd: null`) | 200 |
| 18 | Homepage no longer contains the JSON-LD | gone |

The last line prints `N passed, N failed`.

## Testing on your own staging site

After the kit passes, install `../sector-companion` on a staging copy of a real site
(Plugins → Add New → Upload, after zipping the folder). Add a new user with the
**SEctOr Connector** role (Users → Add New), sign in as that user, create an Application
Password under Users → Profile, connect it in SEctOr, and apply one schema fix. Also try it
with the site's page cache plugin and its SEO plugin (Yoast or Rank Math) active. Then check the
page source for the `application/ld+json` block and use SEctOr's undo. Application
Passwords need https on a real site.

CI runs this kit on every pull request (`.github/workflows/ci.yml`, job `wordpress-plugin`).
If a check fails, read the failing line before assuming the plugin is at fault.
