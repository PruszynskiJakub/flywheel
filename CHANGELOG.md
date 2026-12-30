# Changelog

## 0.5.0

- `flywheel init` finishes the setup. It asks what it cannot find out, shows what it is about to do, and after one yes makes
  the label, opens a PR with `.agents/flywheel.yaml` and adds the repo to `~/.flywheel/config.yaml`. Merging the PR is the
  last step. It leaves your checkout alone, and another run does only what is missing.
- Every answer can be a flag: `--check`, `--no-checks`, `--builder`, `--reviewer`, `--ci`, `--no-ci`, `--public`. **Without a
  terminal `flywheel init` now needs `--yes`**, and changes nothing without it.
- A label that GitHub refuses now ends `flywheel init`. Before, the rest went on without it.
- `flywheel status` and `flywheel doctor` say that a repo waits for its setup PR, and no longer call it broken.
- The setup counts only on the default branch. A `main` or `master` that is no longer the default one is not looked at,
  unless the clone does not know its default branch.

## 0.4.0

- `harness: pi` runs agents in pi, so that a model of another provider can review what Claude built.
- `flywheel init` suggests such executors for a repo's roles as well.

## 0.3.0

The first version to install instead of running it from the repo.

- `flywheel init` sets up a machine and a repo.
- `flywheel --version`.
- A README, and guides to specs, configs, safety and trouble.
