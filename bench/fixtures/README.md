# Benchmark fixtures

Everything here is made up. No real browsing data was used, and none should be added.

| File                                    | Used for                                                                     |
| --------------------------------------- | ---------------------------------------------------------------------------- |
| `sessions-tune.txt`                     | Hand-labeled sessions to tune against                                        |
| `sessions-heldout.txt`                  | Hand-labeled sessions to check a tuned setting. Do not tune against these.   |
| `projects-tune.txt`                     | Projects spread over several sites, in the same format, to tune against      |
| `projects-heldout.txt`                  | The same kind of sessions to check a tuned setting. Do not tune on these.    |
| `topics-tune.txt`, `topics-heldout.txt` | Subjects for generated tab sets of any size. The two files share no subject. |
| `minilm-vectors.json`                   | MiniLM vectors recorded for every title in the fixtures                      |

## Sessions

Each line is one tab: `label | minute opened | how opened | url | title`.

- **label**: the task the tab belongs to. `-` means it belongs with no other open tab and should stay ungrouped.
- **how opened**: `t` typed in a new tab, `<n` opened from tab n of the session (1-based), `x` opened from another application.
- **`#` lines** start a session: `# id | category | what is going on`.

Two tabs share a label when a person would want them in one tab group because they serve one goal. Sharing a site, a language, or a topic is not enough. Mail, calendar, chat, and music are `-` unless they were opened for the task.

## Projects

`projects-*.txt` has sessions in which a site name says little about what belongs together: two repos on one code host, each with its own tickets on another site. The categories are:

- **`project`**: a repo or client name, a ticket key or a word ties the sites together.
- **`project-unlinked`**: nothing in the titles or addresses says which ticket belongs to which repo. Expect mistakes here.
- **`same-host`**: tabs on one site that have nothing to do with each other.

## Topics

Each line is one task: `kind | name | phrase; phrase; ...`. `fixtures.ts` puts the phrases into page titles from typical sites for that kind. Lines starting with `single` become tabs that should stay ungrouped.

After you change any fixture, run `npm run bench:record` to record vectors for the new titles.
