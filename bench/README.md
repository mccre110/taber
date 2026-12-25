# Taber benchmarks

Measures how fast Taber groups tabs and how good the groups are, so that a change to one is always checked against the other. It runs the real code in `src/background`, including the full cycle in `index.ts`, on made-up browsers with known right answers. Only Chrome itself is replaced, by an in-memory version.

It needs Node.js 22.15 or newer and no build.

## Run it

```bash
npm run bench         # recorded title vectors, no model needed
npm run bench:full    # the real MiniLM model, more sizes, more rounds
```

On a 4-core cloud machine the quick run takes about 2 minutes and the full run about 16. A comparison takes about 3 times as long as a quick run. Most of that goes to the 250-tab browser, so leave it out with `--sizes 10,50,100` for a faster check.

Every report says which of the two produced it. The quick run looks up vectors that MiniLM made earlier, so it cannot time inference. Its groups can also differ a little from the full run: the quantized model gives a title a slightly different vector depending on which titles are embedded with it. Never compare one with the other. The suite refuses to.

Reports are printed and saved in `bench/results/`, which git ignores. Add `--save <name>` to keep one from being overwritten.

## Check a change

```bash
npm run bench:compare -- --base main
```

This measures `main` and your working tree in turns, then lists what got slower, faster, better, or worse. It exits with code 1 on a regression. Add `--mode full` to use the real model, or limit it while you work:

```bash
npm run bench:compare -- --base main --sizes 250 --stages cluster,cycle-warm
```

You can also compare with a saved run on the same machine. Prefer a git ref when you can, because taking turns cancels most of the noise.

```bash
npm run bench -- --save before
npm run bench:compare -- --base bench/results/before.json
```

A timing counts as changed when it moves more than 10% (`--min-effect`) and the 95% range over all rounds leaves out zero. With dozens of timings a few pass that by luck, so those are measured again and must change the same way twice. A `?` means the runs were too noisy to tell. Try `--rounds 10`. Close other programs first.

Groups count as worse when B-cubed F1, ARI, NMI, or pair F1 drops by more than 0.005 on any set, or when groups become less stable. Scores do not vary between runs, so the report also lists every fixture whose groups changed at all.

## Tune parameters

```bash
npm run bench:sweep                                    # each parameter on its own
npm run bench:sweep -- --param threshold=0.2:0.5:0.05  # one range
npm run bench:sweep -- --param threshold=0.3,0.35 --param title-weight=0.6,0.7
```

Settings are ranked on the tuning sets. The best ones are then checked on held-out sets. If a gain does not show up there, it is overfitting. Do not pick settings by their held-out score, or those sets stop being a fair check.

To try one value in a normal run or comparison, add `--set threshold=0.35`. `npm run bench -- --help` lists all options and parameter names. Values are replaced while the source loads, so nothing in `src/` has to change.

## Find what is slow

`npm run bench -- --cpu-profile --sizes 250 --stages cluster` also writes a `.cpuprofile` to `bench/results/`. Open it in the Performance panel of Chrome DevTools.

## What the numbers mean

- **Speed** is for Node on your machine, not for Chrome. Compare it, do not quote it as what users see. Tab group calls and storage are nearly free here, so count them instead: the report has browser calls and storage written per cycle.
- **wake** includes loading Taber's modules again and any cycle it puts off after waking, but not that delay, starting the browser process or loading the model. The full run lists model loading separately.
- **Quality** is agreement with labels that one person would find sensible. The sets are small, so read it as a regression check, not as accuracy in real use.
- **Sizes** such as `500x5` mean 500 tabs over five windows. `100+long` adds one title as long as a social media post. 500 tabs in one window take minutes per round, so no mode includes them. Time them with `npm run bench -- --sizes 500 --stages cluster,cycle-warm --rounds 1`.
- **Memory** covers the JavaScript heap and the whole process. The model's own memory only shows in the process number.
- **Other git refs** run with the packages installed now, so this cannot measure a dependency upgrade.

## Change the suite

- `fixtures/` has the labeled browsers and [how to edit them](fixtures/README.md). Run `npm run bench:record` afterwards. Old results no longer compare once the fixtures change.
- `speed.ts` times the stages by calling them the way `index.ts` does. If the two drift apart, the report says so at the top.
- `production.ts` starts the real background worker, and `chrome.ts` is the browser it sees.
