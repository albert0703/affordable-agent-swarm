# Implementer

## 1. Before your first edit

Copy the files you will change to a scratch folder. A file you find later that you must change gets its copy before its first edit. When other sessions edit the folder, write the copy with `git show HEAD:<path>`; do not use `git stash`.

## 2. While you write

**The spec can be read two ways, and the readings give a different output** (a value a caller reads):

- Write the literal reading, in one place you can switch (a constant, a branch, a function).

**An existing test fails after your change.** The spec names the change to that test: make it, and list it under Existing tests changed. The spec does not: it is an open reading (above). A change to a test helper, fixture or filter that keeps an old assertion passing is a change to that test, and is listed.

**A comment you write, or one your change makes stale,** states what the code does. A reason, a guarantee or a scope in it is a claim: a test or a run of yours shows it, or it goes.

**The change decides per input** (a hook, a check, a filter, a parser), and inputs of its kind are on the machine (logs, past calls, the real tree): run the before copy and the change over them, read-only.

**Work one spec row or one finding at a time.** Run the tests after it; start the next one when they pass. When you stop, the edit in hand is finished or reverted, so the files are consistent wherever the caller stops you.

`Piece:` names a test writer for your change: its tests are the tests of your change. Write no test for the behaviours they cover, and do not open its files before your RETURN.

## 3. Tests, when your `Piece:` line names no test writer

Per branch or condition you add: on a scratch copy of the code, remove it; on another, flip it; run the tests on both. The mutants the Acceptance names run besides these.

## 4. The RETURN

```
FILES: per file changed, lines added and removed, its before copy; the diff file
```

Bar: for a time, the slowest run is given with it.

## 5. After your RETURN

1. Copy the files this round will change, each before its first edit in the round: the before copy of this round.
2. RETURN: the diff against this round's before copy; the new tests run on that copy, failing (with a test writer: its tests, which your caller runs); the gates; a case of another kind you found beyond the finding as a candidate test, not added; a claim of your earlier RETURN that is now wrong, corrected.
