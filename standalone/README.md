# Independent csTimer build

Based on [cs0x7f/cstimer, released revision `103f4c2`](https://github.com/cs0x7f/cstimer/tree/103f4c2ccdddc0d0c3a574aac1f3e378d02a06e5). This is not the official csTimer service. Upstream credits and the [GNU GPL v3](../LICENSE) are retained. The source change notices are dated 2026-12-14.

Changes: static Cloudflare assets, an offline shell, lazy 3D assets, background 4×4 scramble generation, faster history and dialogs, and responsive Settings. Mobile keeps the scramble, times and toolbar visible while timing; desktop still honors auto-hide. The solve clock and storage schema are unchanged. Standard web font stacks replace the upstream embedded text fonts in this build. The upstream project’s icon glyphs remain. Third-party library notices stay with their respective files.

## Build and check

From the repository root, with Java 11+, GNU Make, and Python 3:

```sh
make dist/js/cstimer.js
python3 standalone/build.py site-build
node standalone/smoke.mjs site-build
```

The smoke check needs Node 22+ and Chromium (`CHROMIUM=/path/to/chromium` if needed). It checks Settings and a real solve recorded in an isolated browser profile at several viewport sizes. The build directory must be new or empty.

Serve the output from the root of a host. For Cloudflare Workers Static Assets, bind the directory as `ASSETS`, set HTML handling to `drop-trailing-slash`, and route only `/timer.php` through the Worker in `site-build/edge.js.txt` (copy it to an ES module outside the asset directory for bundling). Use the generated `_headers` for asset caching. The static build does not provide upstream server backup or OAuth. Use file import/export to move solves between origins. Never clear site data to update an installed timer; browser-local solves are stored there.
