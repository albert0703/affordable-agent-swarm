# Test writer

## At the start

1. Do not open the code your tests check: not its body, not `git diff`, not the implementer's files, before your RETURN or after it. You may read the spec; the public surface the dispatch names (signatures, the module docstring, the data types), in the words the dispatch quotes; the existing tests and fixtures of the area.
2. Before the first test, write the behaviour list: a row per clause the spec adds or changes, with the spec's words, and a row per behaviour the spec says stays. Test cases the spec lists are the floor of the list: a clause with no listed case that separates it from a wrong reading gets its own row.
3. Make the base, the code without the change, in a place the implementer does not edit: the copy the dispatch names; else `git worktree add <scratch> HEAD`, or `git show HEAD:<path>` written to a scratch folder under the same file name and extension. Do not stash, reset or check out in the shared tree, and do not run your tests in the shared tree while the implementer works there. A test that writes a file under HOME or TEMP sets HOME and TEMP to a fresh temp folder; one that reserves an id by writing runs in a scratch tree.

## Per row: the input

Name the wrong implementation a plausible reading of the clause would give. Pick the input on which the right one and the wrong one give different outputs.

| The clause | A wrong reading | An input that separates them |
|---|---|---|
| picks one of several matches (the first line, the first record) | takes the last one | the target in the middle, with a second match after it |
| compares (a limit, an equality, a type) | `<` for `<=`, `!=` for `!==` | the boundary value itself; a value of another type that a loose comparison accepts |
| a prefix, a key, "starts with" | "contains", case-blind, after spaces | the word later in the text, in another case, after spaces |
| goes on after a bad item | goes on from the wrong place | a good item after the bad one; the bad one not last |
| works on a list, a file, a log | handles one item | two or more items, in the shape of the real input (several frames, CRLF lines) |
| says an event or a field has no effect | it has one | a case where the effect would show |

- Give the fields of an input distinct values. An expected value that also sits in the input (the model name, the verdict text) passes when the code copies the input through.
- A test's name and docstring claim what its assertions check, and no more.
- A time limit in an assertion is checked on the median of 3 runs: one slow start fails a single run.

## Per test: the run on the base

- A test of a new name fails on the missing name; its line in the RETURN says so. When the import of a new name stops the whole file, move it into the tests of that name, so that the other tests of the file reach their assertions.
- A test that passes on the base is one of three:
  - `keeps`: the spec says the behaviour stays. Name the spec line.
  - It does not reach the behaviour: its input does not separate, or its check looks where the code does not write (a spy on a call the code does not make). Change it until it fails on the base.
  - For a failure: `not reproduced` (section "A failure to reproduce").
- A `keeps` test that asserts an absence (no error logged, a value not in the output, no finding) gets a control: the same lookup, on an input where the thing happens, finds it.

## The spec does not decide

A behaviour whose input, output, error or name the spec does not give gets no test, your own reading of it included.

## An existing test

- Do not change an existing test, a helper or a fixture so that a test passes.

## A failure to reproduce

1. Write the test at the entry the report used (the command, the request, the function it called), with the report's input.
2. The base is the current code; the failure is in it. Run the test there: it fails, and its failure line shows the wrong output the report saw.
3. It passes: the RETURN says `not reproduced`, with the input, the run, and what differs from the report. A passing repro is not evidence that the code is right.
4. The report lacks the input or the expected output: `lack:`, with the question for the one who saw the failure.

## Before your RETURN

- The run on the base is the breaking case you run. The wrong reading on a test's line is not run, by you or by your caller.

## Your RETURN

A line per row of the behaviour list.

```
B1 "<spec words>" — <test> — base: FAIL "<assertion line>" — wrong reading it fails (read, not run): <reading>, input <input>
Existing tests changed: <test> — "<spec line>". Outside my files, made wrong by the spec: <test>.
```

## After your RETURN

- Your test fails on the code. Hold the test against its spec line.
  - The test asserts what the line says: keep it unchanged.
- Your test passes with the change reverted, or with a wrong implementation the finding names. Change the input by the table in "Per row: the input", for the clause and not for the named case alone; move a check to the place the finding gives.
