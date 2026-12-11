# SEctOr Companion: local WordPress test kit

Runs the plugin on a throwaway WordPress in Docker and checks every route the way
SEctOr's WordPress connector calls it. Nothing here touches a real site, and the last
step deletes everything it created.

## Before you start

- Docker Desktop (Windows or Mac) or Docker Engine (Linux), running.

## Run it

From the repository root (or any folder):

```sh
plugins/wordpress/test-kit/run.sh                 # current WordPress (7.2)
WP_VERSION=6.4 plugins/wordpress/test-kit/run.sh  # oldest supported release
```

`run.sh` starts MariaDB and WordPress, installs WordPress, activates the plugin, creates an
admin and an editor Application Password, runs the checks below and the uninstall check, and
always deletes everything it created. CI runs it on both versions whenever
`plugins/wordpress/**` changes (`.github/workflows/wordpress-plugin.yml`).

The test site's address is `http://wordpress`, which only works between the kit's
containers, so it is not meant to be browsed from your machine.

## What it checks

`setup` first runs `php -l` on both plugin files.

| # | Check | Expected |
| - | ----- | -------- |
| 1 | `GET /wp-json/sector/v1/status` without a password | 401 |
| 2 | Same, with the admin Application Password | 200, version 0.3.0 |
| 3-4 | `GET` and `POST /schema` as an editor (no `manage_options`) | 403 |
| 5 | `GET /schema` on a fresh site | 200 and `jsonLd: null` |
| 6 | `POST /schema` without `expectedJsonLd` | 400 |
| 7 | `POST /schema` with a schema that has no `@type` | 400 |
| 8 | `POST /schema` over 64 KB | 413 |
| 9 | First `POST /schema` with `expectedJsonLd: null` | 200 |
| 10 | `GET /schema` returns what was saved | 200 and `@type: NGO` |
| 11-15 | Homepage `<head>` has one JSON-LD block; `</script>`, `<!--` and `&` in the data are `\u` escaped | escaped |
| 16 | Same `POST` again (stale `expectedJsonLd`) | 409 |
| 17 | Snapshot that differs only in type (`"1977"` vs `1977`) | 409 |
| 18-19 | Snapshot with the same keys in another order (as Postgres `jsonb` returns it) | 200, update saved |
| 20-22 | Restore to empty (`jsonLd: null`), then `GET` and homepage | 200, empty, no JSON-LD |
| 23 | Restore to empty again | 200 |
| - | `uninstall` service: `uninstall.php` removes the stored option | gone |

The test line prints `N passed, N failed`. Plugin 0.2.0 fails 12 of these, including
check 18, which means an undo from SEctOr (whose snapshot comes back from `jsonb`)
would have been refused on a real site.

## Testing on your own staging site

After the kit passes, install `../sector-companion` on a staging copy of a real site
(Plugins → Add New → Upload, after zipping the folder). Create an Application Password
under Users → Profile, connect it in SEctOr, and apply one schema fix. Then check the
page source for the `application/ld+json` block and use SEctOr's undo. Application
Passwords need https on a real site.

Last run: 2026-12-11, all checks pass on WordPress 7.2 and 6.4.3 (PHP 8.3).
