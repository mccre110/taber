# Benchmark fixtures

Everything here is made up. No real browsing data was used, and none should be added.

| File                                    | Used for                                                                     |
| --------------------------------------- | ---------------------------------------------------------------------------- |
| `sessions-tune.txt`                     | Hand-labeled sessions to tune against                                        |
| `sessions-heldout.txt`                  | Hand-labeled sessions to check a tuned setting. Do not tune against these.   |
| `topics-tune.txt`, `topics-heldout.txt` | Subjects for generated tab sets of any size. The two files share no subject. |
| `minilm-vectors.json`                   | MiniLM vectors recorded for every title in the fixtures                      |

## Sessions

Each line is one tab: `label | minute opened | how opened | url | title`.

- **label**: the task the tab belongs to. `-` means it belongs with no other open tab and should stay ungrouped.
- **how opened**: `t` typed in a new tab, `<n` opened from tab n of the session (1-based), `x` opened from another application.
- **`#` lines** start a session: `# id | category | what is going on`.

Two tabs share a label when a person would want them in one tab group because they serve one goal. Sharing a site, a language, or a topic is not enough. Mail, calendar, chat, and music are `-` unless they were opened for the task.

Sessions in the `project` category cover one task spread across a code host and a tracker: two repos with tickets for each, the same mix with docs, CI or a local server, tickets whose titles share few words with the repo name, and unrelated tabs on one host that should stay apart. Some of those sessions are held out.

## Topics

Each line is one task: `kind | name | phrase; phrase; ...`. `fixtures.ts` puts the phrases into page titles from typical sites for that kind. Lines starting with `single` become tabs that should stay ungrouped.

After you change any fixture, run `npm run bench:record` to record vectors for the new titles.
