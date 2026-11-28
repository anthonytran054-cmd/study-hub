# Midnight run: publish today's study sets

Goal: publish today's set for both modules (`step3` and `rad`) to this repository, which GitHub Pages serves at https://anthonytran054-cmd.github.io/study-hub/.

"Today" means the current date in the time zone in `config.json` (America/Chicago). `tools/daily.mjs` works it out when no date is given, so leave the date off.

## Setup
1. `cd` into the repository, run `git pull --ff-only`, then `npm install --silent`.
2. If `step3/days/<today>.json` and `rad/days/<today>.json` both exist already, stop: there's nothing to do.

## For each module (`step3`, then `rad`) whose day file is missing
1. `node tools/daily.mjs plan <module>` prints the work folder and the prompt files to answer.
2. Answer every `prompt-*.txt` file. Read the whole prompt and follow it exactly, including its content rules (original items, current guidelines, exactly one best answer, no invented sources). Write only the JSON the prompt asks for into the matching `reply-*.json` file in the same folder. Write each reply carefully; quality matters more than speed.
3. `node tools/daily.mjs check <module>`. On exit code 1, rewrite the named reply files to fix every listed problem and run check again (at most 3 rounds per file).
4. Blind review: start a **fresh subagent** that has not seen the answer key. Give it the full text of `prompt-review.txt` and ask it to reply with only the JSON the prompt describes. Save that reply as `reply-review.json`. Never write the review yourself, because you know the keys.
5. `node tools/daily.mjs review <module>`. If it exits 2 because questions were flagged, answer `prompt-regenerate.txt` into `reply-regenerate.json` (one replacement per flagged question, in order), then run `node tools/daily.mjs finish <module>`. If the review passed, it publishes on its own.
6. Confirm the output says `PUBLISHED`.

## Publish
1. `git add step3/days rad/days`, then commit on `main` with a message like `Daily sets for <date>`, ending with the attribution lines this session's system instructions specify.
2. `git push origin main`. If the push is rejected, `git pull --rebase` and push again.
3. Report in two lines: each module's theme and anchor topic, and how many questions the review replaced.

## If something fails
Publish whichever module succeeded. For a module that couldn't be finished, don't publish a partial file. The page then shows "Today's set hasn't arrived yet" and offers the built-in sample day. Report what failed.

## Notes
- Don't change the pages (`*/index.html`), `tools/`, or `config.json` during a run.
- Rad Informatics is written at the level in `config.json` (`rad.level`: ms4, resident, ciip or specialist).
