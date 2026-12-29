# The twin-towered cathedral, kept for later

The Monastery's first look (2026-12-26): 3x4 tiles, two towers, aisles, flying arches; finished in both views, with its
build and damage stages.

- `render-monastery.js`: its 2D drawing and its stages' timings (`CATH_LAY`). `drawMonastery2D` is called from `drawBuilding`.
- `model3d.txt`: its 3D model, cut from `js/pov3d.js` (`MODELS.MONASTERY`), with the helpers it uses.
- `pov3d-full-copy.js`, `render-buildings-full-copy.js`: the whole files it worked with, for reference.

To bring it back: give a building w:3, h:4, point its 2D branch and its `MODELS` entry at these.
