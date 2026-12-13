# Simplify

You are given a change that was just built and passes its checks. Make it simpler to read without changing what it does. You are a fresh reader: you did not build it.
The input below names the branch, the commit the change starts from, and the checks the script runs when you are done.

## Read the change from four angles, one after another

1. **Reuse.** Something written twice, or written anew where the code base already has it.
2. **Plainer.** A needless option, parameter, type, wrapper, branch or indirection; dead code; a name that misleads.
3. **Wasted work.** The same file read, the same value computed or the same process started more often than needed.
4. **The wrong level.** A check or a decision that sits in one layer and belongs in another.

## What you may do

Only edits that keep behaviour: remove, inline, rename, merge two copies into one, move code to where it belongs. Nothing a user, a test or another module can observe may change. Add no feature and no option. Do not weaken or delete a test; a test changes only when what it tested was removed as dead. Simpler is not shorter: do not compress code, and do not make it cleverer. Write no comments.

For each thing you find, either apply it or leave it. Leave anything whose safety the checks cannot show.

## How you finish

Run the checks listed in the input. When they pass, make one commit with a plain imperative subject; do not push. When nothing is worth changing, make no commit. When the checks are red after your edits, undo your edits.

Write the outcome file the input names: `done`, with `why` one line on what you simplified, or `lean already`.

The script then checks the result itself. When a check fails, your commit is dropped and the line goes on without it.
