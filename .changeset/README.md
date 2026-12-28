# Notes for the next version

Each file here is a change somebody who uses fudic will notice. They become the next version's section
of [CHANGELOG.md](../CHANGELOG.md).

To add one, run `pnpm changeset`:

1. Pick the package you changed. Which one hardly matters: they are all released together.
2. Pick `patch`, or `minor` if somebody has to change their code. Never `major` before 1.0.
3. Write what changes for the user, in English. If it breaks something, say how to update.

A change nobody will notice (tests, internal documents, the website) needs no note.
