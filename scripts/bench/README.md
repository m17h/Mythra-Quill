# Benchmark

Measures the built app on generated documents of about 10, 100 and 400 pages (headings, lists, tables,
pictures, footnotes, comments, tabs). It starts the app with its own throwaway profile, drives it over the
DevTools protocol, and closes only what it started. No keyboard or mouse input is taken over.

```
npx electron-vite build
npm run bench                                   # everything, about 5 minutes
npm run bench -- --pages 100 --only typing      # one size, one part
npm run bench -- --app ../other-checkout --json before.json   # another build
```

| Option | Meaning |
| --- | --- |
| `--pages 10,100,400` | Document sizes |
| `--only start,open,typing,save` | Parts to run (open always runs for the documents) |
| `--keys 60`, `--starts 5` | Keys per position, number of cold starts |
| `--app <folder>` | A project folder with a built `out/`; default this one |
| `--json <file>` | Write all numbers |
| `--layout <folder>` | Write the page plan and the document HTML after opening and after typing |
| `--profile <folder>` | Write a CPU profile of the typing (open it in DevTools › Performance) |

What the numbers mean:

- **key to paint**: from the key event to the first task after the frame that shows it. **work**: main-thread
  time per key, including the pagination pass it causes. Median / 95th percentile, with keys every 90 ms.
- **pagination**: length of one pass. **Idle passes** in 2 s of doing nothing should be 0.
- **open**: until the document is shown, and until page breaks stop moving.
- **memory**: private memory of all processes of the app (resident memory on macOS).

To check that a change does not move page breaks, run both builds with `--layout` and compare the `.json`
files: page starts, and the kind and position of every break, must be the same. Sizes may differ by 0.1 px.

Files (documents, profiles) go to `.tmp/bench`, which git ignores. Close other heavy programs first, and compare
only numbers from the same machine and the same session.
