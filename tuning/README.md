# Taber tuning pipeline

Turns weekly usage totals into a few settings worth testing, tests them on the [benchmarks](../bench/README.md), and writes a proposal for a person to approve. Most runs should end with "no change".

Taber does not send usage data, and there is no collector yet. Until there is, the pipeline only has made-up totals to work with. It never uses the network and never merges anything.

## Run it

It needs Node.js 22.15 or newer and no build.

```bash
npm run tune:synthetic                    # every made-up case, checked, about 2 minutes
npm run tune -- --synthetic too-loose     # one case with its full report
npm run tune -- --totals totals.json      # real totals, later
npm run tune -- --help
```

Reports are printed and saved in `tuning/results/`, which git ignores.

Real totals are always tested with the real MiniLM model, so run `bash scripts/fetch-minilm.sh` once before. Synthetic cases use recorded title vectors, which are faster but score a little differently. Real totals also need a working tree without uncommitted changes.

A run with real totals and a passing candidate also saves the exact settings diff as `<name>.patch`. `--apply` writes the same change to the working tree. Synthetic totals never produce a diff, and `--apply` refuses them.

## Steps

1. **Check the file.** Anything that is not in the format below stops the run.
2. **Leave out weeks** that hit the collector's cap, were not over, are older than 12 months, have more reports than half of the weekly users, or have over 3 times more or fewer reports per user than the median week.
3. **Pool the rest** by tuning version. Nothing based on fewer than 50 reports is shown or used.
4. **Compute rates** with a 95% range: the share of reports with at least one correction, out of the reports in which Taber grouped a tab.
5. **Pick candidates** with the fixed rules below.
6. **Test them** on the tuning sets, then the best one once on the held-out sets.
7. **Report** the result.

One person can send a report every week, and nothing shows which reports belong together. The ranges assume the worst case, that everyone says the same each week. So they depend on the average reports per week, and more weeks do not make them narrower.

## From signals to candidates

A correction is **common** when the low end of its range is at least 10%.

| Signal                                                     | Candidates                                                             |
| ---------------------------------------------------------- | ---------------------------------------------------------------------- |
| Moving out is common and clearly above moving in           | Threshold up by 0.025 and 0.05                                         |
| Moving in is common and clearly above moving out           | Threshold down by 0.025 and 0.05                                       |
| Both are common, or undoing whole groups is                | 0.05 of weight moved from one signal to another, in all six directions |
| Slow stages, renaming, or ungrouping everything are common | None. The report suggests an issue or a closer look                    |

"Clearly above" means that the two ranges do not overlap. The threshold stays from 0.3 to 0.6, which is what Settings allows. Weights move in pairs because raising one alone would raise every score, which works like a lower threshold.

There are no candidates with fewer than 4 usable weeks, when over 25% of reports used keyword titles because the model failed, or when over half come from people who chose another threshold. The totals cannot tell whose corrections are whose, so in those cases they say too little about the default settings.

## Pass rule

On the tuning sets, compared with the current settings, a candidate must:

1. put no more tabs in wrong groups. There is no tolerance.
2. gain more than 0.005 in B-cubed F1.
3. not get worse on B-cubed F1, ARI, NMI or pair F1 by more than 0.005, or on stability by more than 0.02.
4. help more browsers than it hurts.

The candidate with the largest gain wins. If others are within 0.005 of it, the smallest step wins.

The winner must then meet the same four rules on the held-out sets. A grouping cycle must also not be more than 10% slower, measured twice. If it fails, the result is no change and no other candidate is tried, because that would turn the held-out sets into tuning sets.

The tolerances and the timing check are the suite's own. Scores do not vary between runs, so the tolerance is there to ignore changes too small to matter.

If users and benchmarks disagree, add sessions to the benchmarks. Do not relax the rule.

## Totals format, version 1

One JSON file. A shortened example:

```json
{
  "format": "taber-usage-totals",
  "formatVersion": 1,
  "source": "collector",
  "exportedAt": "2027-06-07",
  "weeks": [
    {
      "weekStart": "2027-05-31",
      "capReached": false,
      "weeklyUsers": 1200,
      "versions": [
        {
          "tuning": 1,
          "reports": 180,
          "extension": { "1.1.0": 180 },
          "fields": {
            "tabsMovedOut": {
              "0": 150,
              "1-2": 20,
              "3-5": 7,
              "6-10": 2,
              "11+": 1
            }
          },
          "pairs": {
            "tabsMovedOutByTabsGrouped": {
              "0": { "0": 30, "1-9": 60, "10-29": 40, "30-99": 15, "100+": 5 }
            }
          }
        }
      ]
    }
  ]
}
```

- **`weekStart`** is a Monday, and all dates are UTC. Weeks are in order without repeats.
- **`weeklyUsers`** comes from the store dashboards. The collector cannot know it, so the export has to add it.
- **`versions`** has one entry per tuning version seen that week, lowest first.
- **`extension`** counts reports by extension version, up to 50 versions.
- **`fields`** has a counter for every value of the 13 remaining report fields. `schema` is not counted, because this format covers report schema 1 only.
- **`pairs`** has a counter for every combination of two fields: `tabsMovedOut`, `tabsMovedIn` and `groupsUngrouped`, each by `tabsGrouped`, and `groups` by `tabs`.

Zeros are written out and unknown fields are refused, so there is no place for a single report. Every field must add up to `reports`, and every pair must match its two fields. Error messages name the place but never quote the value.

`npm run tune -- --synthetic noise` saves a complete example in `tuning/results/`. `countReport` in `totals.ts` adds one report to the counters, and a collector can use it. Raise `FORMAT_VERSION` for any change to the format.

Weekly totals can hold counts below 50. Do not commit, upload or print them. Reports are safe to share.

## Synthetic cases

| Case                   | Problem                                       | Result                                                                    |
| ---------------------- | --------------------------------------------- | ------------------------------------------------------------------------- |
| `too-loose`            | Threshold too loose at 0.3                    | **Passes:** threshold 0.325                                               |
| `too-tight`            | Threshold too tight at 0.4                    | Tries lower ones. 0.35 wins on tuning, fails on held-out                  |
| `too-tight-wrong-tabs` | Threshold too tight at 0.45                   | Tries lower ones. Each puts more tabs in wrong groups                     |
| `site-weight-too-high` | Site weight far too high at 0.4               | **Passes:** site weight 0.35, switch weight 0.15                          |
| `wrong-groups`         | The same corrections, with the real settings  | Tries six weight changes. None is clearly better                          |
| `worse-release`        | Version 2 has more corrections than version 1 | Reports it as more common, so consider a rollback. Threshold 0.325 passes |
| `noise`                | A few corrections without a pattern           | No candidates                                                             |
| `too-few-reports`      | A strong pattern in fewer than 50 reports     | Shows no numbers, no candidates                                           |
| `poisoned-weeks`       | Three weeks flooded with fake reports         | Leaves those weeks out, no candidates                                     |
| `poisoned-slowly`      | Fake reports every week, too few to stand out | Is fooled into trying 0.3, and the benchmarks refuse it                   |
| `edited-counters`      | One counter raised by hand                    | Refuses the file                                                          |

Cases with a problem that Taber does not have pretend that a setting has another value. The report says so.

Synthetic totals say so in the file, in the file name and at the top of the report. Their weeks are in 2001, and the format refuses `"source": "collector"` for any week before 21 December 2026, so relabeling a file does not make it real.

## Approve and roll out

1. Read the report. Check that the evidence and the benchmarks point the same way.
2. Apply the change with `git apply tuning/results/<name>.patch`, or run again with `--apply`. It sets the value everywhere it is written, including tests and the README, and raises `TUNING_VERSION` in `src/lib/usage-data.ts`.
3. Open a pull request with the report as its description. A person reviews and merges it.
4. Release it as a normal version. Settings are part of the package, never fetched. Thresholds that people chose themselves stay as they are.

### Compare versions

Once the new and the previous version both have 50 usable reports, the report compares them. It lists each correction as more common, less common or unclear, with a 95% range for the change. Telling 15% from 20% takes about 900 independent reports per version, so expect "unclear" for a long time.

This is not a controlled experiment. The two versions ran at different times, and people who update quickly may differ from those who do not.

### Roll back

A rollback is a new version with the old values. Version numbers are never reused, because the totals of both would be mixed.

```bash
npm run tune:set -- threshold=0.325
```

This writes the old value and raises `TUNING_VERSION` from, say, 2 to 3. Then open a pull request and release it. It does not need to pass the benchmarks. Do not use `git revert` alone, because it brings back the old number. If totals from a higher version show up later, the pipeline stops and says so.

## GitHub workflow

**Tuning** in the Actions tab runs one synthetic case or all of them. It only starts by hand, can only read the repository, and has no secrets. Ticking **Ask for a settings change** makes the run fail with a refusal, since all its data is synthetic.

A weekly run with automatic pull requests would need all of this first:

1. **A collector and an export** in the format above, with a read-only token stored as a secret of a GitHub environment. Keep the raw totals out of logs and artifacts, which are public here.
2. **A schedule.** Add `schedule` to the triggers. It runs from the default branch only, and GitHub turns it off after 60 days without activity in a public repository.
3. **A second job that opens the pull request.** It runs the pipeline with `--apply`, pushes a branch and calls `gh pr create`. Give only that job `contents: write` and `pull-requests: write`.
4. **A repository setting.** Settings > Actions > General > Workflow permissions > **Allow GitHub Actions to create and approve pull requests**. It also lets workflows approve pull requests, so keep a human approval as a merge requirement.
5. **Someone to start CI.** Checks on a pull request opened with `GITHUB_TOKEN` wait until a person with write access selects **Approve workflows to run**.

Do not add automatic merging.

## Limits

- **The rule favors tighter groups.** A lower threshold nearly always puts a few more tabs in wrong groups, so it rarely passes, even if people ask for it.
- **The held-out sets hardly tell nearby thresholds apart.** The tuning sets clearly prefer 0.325 to 0.3, the held-out sets do not. Small threshold changes are unlikely to pass both until there are more sessions.
- **The held-out sets wear out.** Each time one decides a proposal, it says less about the next. Add new sessions now and then.
- **Slow poisoning is not detected.** The benchmarks and the reviewer have to stop it.
- **Few corrections do not mean good groups.** Many people ignore a bad group, and people who share data may differ from those who do not.
- **Old versions need care in the collector.** `parseReport` only accepts the current `TUNING_VERSION`. After a release, a collector must keep accepting reports from the version before, or there is nothing to compare.
