# Daily Study Hub

Live site: https://anthonytran054-cmd.github.io/study-hub/

- `index.html`: the hub, which shows each module's progress for today
- `step3/`: Step 3 Daily (10 questions, a CCS case and an article each day)
- `rad/`: Rad Informatics Daily (8 questions, an interactive lab and an article each day)
- `<module>/days/<date>.json`: each day's set, written by a scheduled Claude task every morning
- `tools/daily.mjs`: the morning pipeline (plan, check, review, finish). It reuses each page's own prompts and validators.
- `config.json`: time zone, and the level Rad Informatics sets are written at

Progress is saved in the browser on each device. Nothing personal is stored in this repository.
