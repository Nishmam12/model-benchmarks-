# model-benchmarks

Benchmarking how well different language models **write real code**, using a stronger model as a supervisor.

The idea: one model (the **worker**) writes *all* of the code for a real project. A second model (the **supervisor**, Claude Opus 5.5) plans the work, writes the specs, reviews every output, runs and screenshots the result, and tells the worker what is wrong. The supervisor **never writes or edits solution code**, so everything in a project is the worker's own work, and every fix it needed is on record.

That makes the benchmark about something closer to day-to-day use than a puzzle score: *can this model build and fix a non-trivial project, and how much hand-holding does it need?*

## What is in this repo

| Path | What it is |
|---|---|
| [`scene-5-sakura-pavilion/`](scene-5-sakura-pavilion/) | The first benchmark project: an interactive isometric Three.js diorama (cherry trees, pavilion, pond, falling petals, post-processing, live control panel). Every line of `src/` was written by the worker model. |
| [`bench-results/`](bench-results/) | The full log of how it went: every unit, every correction round, issue categories, tokens and time. Plus the failed one-shot baseline and a curated set of progress screenshots. |
| [`harness/`](harness/) | The tooling used to run it: the supervisor skill (the rules), and the small bridge that lets Claude Code call a locally hosted model. |

Start with [`bench-results/2026-11-29-isometric-dioramas.md`](bench-results/2026-11-29-isometric-dioramas.md) if you want the findings, or `scene-5-sakura-pavilion/` if you want to run the result.

## Quick start (run the scene)

```bash
cd scene-5-sakura-pavilion
npm install
npm run dev          # opens on http://localhost:5173 (Vite prints the URL)
```

Needs Node 18+ and a GPU/browser with WebGL2. See the [scene README](scene-5-sakura-pavilion/README.md) for URL options (`?q=low|med|high`, `?look=golden|natural|moody`) and the controls.

## How the benchmark works

**Roles**

- **Worker** (the model being measured): writes all code. First run: *Inkling-2-Mini* (Q3_K_XL GGUF) served locally by Unsloth Studio / llama.cpp, 64K context, all layers on one 16 GB GPU, server-default sampling.
- **Supervisor** (Claude Opus 5.5): writes the spec for each unit, reads every output, loads the page, checks the console, takes screenshots, and writes feedback. It is not allowed to write or edit solution code, not even a one-character typo.

**Rules** (full text in [`harness/supervisor-SKILL.md`](harness/supervisor-SKILL.md))

- **Units.** The project is split into small units (one file or one bounded feature) with an architecture contract, instead of "build the whole thing".
- **Planning help levels.** `L0` = the task passed through as-is in one shot; `L1` = decomposed into units by the supervisor. Both are recorded.
- **Feedback hint levels.** `H0` = raw error output only; `H1` = numbered issues with location and what is wrong, no solution; `H2` = H1 plus how to fix it **in words** (never code). The first run used H2.
- **Round limit.** At most 5 correction rounds per unit, then the unit is marked **FAIL** and left as the worker wrote it.
- **Grading criteria are fixed before any worker output**: the build passes, only real APIs are used, the architecture contract is followed, the page loads with 0 console errors, the screenshot matches the reference, no placeholders or scope creep.
- **Everything is logged**: per unit, the rounds used, PASS/FAIL, each issue found with a category (`logic`, `edge-case`, `invented-api`, `syntax/compile`, `scope-creep`, `deleted-code`, `style`, `truncation`, `ignored-feedback`), plus tokens, time and reasoning effort from the call receipts.

## First results (Inkling-2-Mini, scene 5, pilot)

These are from one model on one project, so read them as a data point, not a ranking.

- **One-shot (L0) failed outright.** With the whole spec in one prompt, the worker never produced a runnable project: one attempt spent its entire output budget on reasoning and returned no code; the other produced 12 files, no entry point, stub files, and invented package versions that do not exist. Kept in [`bench-results/scene-5-oneshot/`](bench-results/scene-5-oneshot/).
- **Decomposed (L1) worked.** Built unit by unit, the scene runs with 0 console errors across the whole project (dozens of units in the log, from terrain and grass to water, trees, roof, post-processing and the control panel).
- **Where it was strong:** exact edits (colour, material and parameter changes across several files at once, usually right first try); non-trivial geometry and placement logic from a plain-English description (farthest-point clump sampling, planar rock cuts, tile orientation from a roof surface, grass tuft placement).
- **Where it slipped:** shader stage order and coordinate spaces, GLSL reserved words, an invented library call (`lil-gui` has no `addButton`), applying "list of pairs" edits to the wrong slots, occasionally skipping one numbered item, and running out of output budget when it over-thinks a long file.
- **Supervisor mistakes are logged too.** Several rounds were caused by errors in the supervisor's own specs or review (wrong data, a wrong claim about an API, a missed bug). The log marks which is which, so the worker is not blamed for them.

Full per-unit tables, issue categories, and timings are in the log.

## Reproducing or extending this

1. Serve a model with an OpenAI-compatible `/v1` API (Unsloth Studio, llama.cpp, Ollama, LM Studio, vLLM...).
2. Copy [`harness/endpoints.example.json`](harness/endpoints.example.json) to `endpoints.json` next to `local-llm-bridge.mjs` and fill in your endpoint (this file is git-ignored; never commit API keys).
3. Register `local-llm-bridge.mjs` as an MCP server in Claude Code (it speaks MCP over stdio and has no dependencies). It is locked down by default, because it reads files and writes model output to disk:
   - **Local endpoints only.** Non-loopback URLs are refused unless you set `LOCAL_LLM_ALLOW_REMOTE=1` (your files and API key would then be sent to that host).
   - **Allowed folders only.** File reads and writes are limited to the folder you start it from, the OS temp dir, and anything in `LOCAL_LLM_ROOTS` (separate several with `;` on Windows, `:` elsewhere). Set this to your project and scratch folders. Paths are resolved to their real location first (symlinks, junctions and Windows short names do not bypass the check). Dotfiles and dot-folders (`.ssh`, `.env`, `.git`...) are never read or overwritten, files the model names in a multi-file reply get the same check, and the bridge cannot overwrite its own script, config or log.
   - **Keys stay with their URL.** Changing an endpoint's URL drops its stored API key unless you pass a new one.
4. Install [`harness/supervisor-SKILL.md`](harness/supervisor-SKILL.md) as a Claude Code skill named `supervisor`, and run it in bench mode (`/supervisor bench`).
5. Put your results in `bench-results/<date>-<task>.md` in the same format, and add the project as a new top-level folder (`scene-1-…`, `scene-2-…`, or a different kind of task).

To benchmark another model, change the worker model in the endpoint (and record the exact model id from the call receipt) and keep everything else fixed.

## Scenes 1–4 and the day/night follow-up

The other four scenes from the same brief are now in sibling folders. Each one was built by adapting the worker's own scene-5 code unit by unit, so these numbers measure *extending an existing codebase*, not building from scratch.

| Folder | Scene | Port used by the launcher |
|---|---|---|
| [`scene-1-japanese-house/`](scene-1-japanese-house/) | Two-storey house on stilts, pond, waterfall, koi | 5170 |
| [`scene-2-koi-zen-garden/`](scene-2-koi-zen-garden/) | Raked sand, koi pond, waterfall, cloud pines | 5172 |
| [`scene-3-sakura-river-park/`](scene-3-sakura-river-park/) | River, brick promenade, benches, lamp posts | 5171 |
| [`scene-4-torii-shrine/`](scene-4-torii-shrine/) | Torii gate with paper lanterns, kneeling figure | 5174 |
| [`scene-5-sakura-pavilion/`](scene-5-sakura-pavilion/) | The original pilot scene | 5175 |

All five scenes also have a **day/night cycle** (Time of day panel, `N` toggles day and night) and **lit lanterns with per-lantern controls** (Lanterns panel). On Windows, `Launch Scenes.bat` gives a menu to start any scene; each folder also has a `Run Scene.bat`. Elsewhere use `npm install && npm run dev` in a scene folder.

Results: scenes 1–4 took 34 units, 32 passing first try, 36 rounds. The follow-up (waterfall fix, lanterns, day/night across all five scenes) took 13 units, 12 first try, 14 rounds; the day/night module also passes a grader test written before the worker's code (`bench-results/test-daynight.mjs`, 259 checks). Full log: [`bench-results/2026-11-30-scenes-1-4.md`](bench-results/2026-11-30-scenes-1-4.md).

## Notes

- Textures and the HDRI in each scene's `public/` folder are CC0-style PBR assets chosen per the project spec (Poly Haven / ambientCG libraries); no per-file licence record was kept, so check their sources before redistributing them beyond this repo.
- Progress screenshots in `bench-results/shots/` are a curated subset; the filenames `s5-pN` follow the build phases in the log.
