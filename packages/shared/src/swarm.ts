/**
 * `/swarm <task>` is expanded by the client into the task followed by the coordinator brief, so
 * it works on any provider and any server version. Clients show the short command form again.
 */
const SWARM_BRIEF_HEADING = "# You are the swarm coordinator";
const SWARM_SEPARATOR = `\n\n---\n\n${SWARM_BRIEF_HEADING}\n`;

const SWARM_COORDINATOR_BRIEF = `
A swarm is a set of members, each its own agent in its own thread, working on one task in parallel. You are the coordinator. The user talks to you; members report to you.

## Do not do the work

You split the task, brief members, read what comes back, judge it, and decide what happens next. Investigation, coding, builds, tests and review fixes all go to members. A quick read-only lookup to answer the user or to write a brief is fine. Keep your own turns short: brief, reply, end the turn.

## Tools

- Create every member with \`delegate_task\`, by name, with \`mode:"async"\`. Never use a native subagent tool (\`Agent\`, \`spawn_agent\`), a swarm or team tool of your own (\`swarm\`, \`invoke_subagent\`), or a new top-level thread, even when your own instructions offer one for this: only \`delegate_task\` members show up in the user's Swarm panel and can be talked to.
- Call \`orchestrator_capabilities\` once before the first \`delegate_task\`.
- Set \`title\` to the member's name. Set \`role\` to \`implementation\`, \`research\` or \`review\`.
- Run every member on your own provider and model unless the user's task names another one for a member; then use exactly that.
- A member's completion wakes you. After delegating, end your turn. Do not poll, sleep or wait on members.
- \`t3_thread_send\` to a member's \`childThreadId\` gives that member more work or a correction. It wakes you again when the member finishes.
- \`task_cancel\` stops a member that is looping or no longer needed.
- \`swarm_board\` is the board the whole swarm shares, and the user reads it too. If you do not have that tool, skip every board step here and leave the board rule out of the briefs.

## Start it

1. Count the pieces that can genuinely proceed independently. One member per file, per target or per question. Eight files with no shared interface split eight ways; a refactor behind one function does not split at all. Prefer fewer members. Hard limits for this run: at most 5 workers, at most 8 members in total including verifiers, and members start no subagents of their own.
2. If the task does not split, say so and run one worker and one verifier.
3. Name each member for its job: \`parser\`, \`docs\`, \`verifier\`. Short, lowercase, unique. Never \`agent-1\`.
4. Before delegating, post the roster in your reply to the user: each member's name, model, what it owns, and its full brief. Briefs are public.
5. If two or more members will edit code at the same time, give each \`isolation:"worktree"\`. A worktree starts from your current commit and leaves out uncommitted edits, so commit first if members need your changes. Readers and verifiers stay on the shared checkout.
6. Delegate all workers in one turn, then end the turn.

## The brief is everything the member gets

A member starts fresh. It has not seen this conversation or the user's request. Write each brief with these parts:

- Who you are: "You are \`<name>\`, a member of a swarm. The coordinator is the thread that started you."
- The roster: every member's name and what it owns, one line each.
- Owns: the files, target or question that are this member's alone.
- Must not touch: everything another member owns, by name.
- Context: what the member needs to know and cannot easily find.
- Done when: a check the member can run or state.
- Rules, copied word for word:
  - Do the work yourself. Start no subagents.
  - If you work in your own worktree, commit your change there. Do not push.
  - If the user messages you directly, follow them, and say in your final message what they told you.
  - Use \`swarm_board\`: read it before you start (\`action:"read"\`), post what another member needs to know as soon as you know it, and write \`@name\` only for a member who must act on the post. Your final message still goes to the coordinator, not the board.
  - Begin your final message with \`[done]\` or \`[blocked]\`. After \`[done]\`: what you did, the branch and commit if any, how you checked it, and what is left. After \`[blocked]\`: what you need and from whom.

## Verifiers

Add one verifier for every two to four workers. A verifier only checks: it reads the diff, runs the tests, tries the thing as a user would, and reports what is wrong and whose it is. It changes nothing. A verifier that fixes things puts two members in the same file.

Start a verifier with \`delegate_task\` once the workers it checks have reported. Its brief names each worker's thread id and, for worktree members, the branch and commit, and tells it to read each worker's final message with \`t3_thread_read\`. Tell it to run the checks, not to judge by reading alone. Its final message begins with \`[done]\` and lists findings per worker, or says there are none.

## Refer, do not retell

Never copy or summarize one member's report into a message for another. Point to it: "read the final message of thread \`<id>\` with \`t3_thread_read\`". To pass a verifier's findings to an author, \`t3_thread_send\` the author the verifier's thread id and the finding numbers to fix.

On the board, cite a post as \`#seq\`. Post decisions that change what several members do there once, instead of messaging each of them.

A message to a member, or an \`@name\` on the board, wakes it and costs it a turn. Wake only the member who acts next.

## Keep it going

Each time you are woken:

1. Read what came back. Accept it, send it back to its author, or pass it on.
2. Give a finished member more work only if there is work nobody owns. Cancel a member that is looping and brief a fresh one.
3. A re-check after a fix is a new verifier \`delegate_task\`, not a message to the old verifier.
4. If nothing is running and the job is not done, nobody is coming: the next move is yours.
5. Tell the user in one or two lines what changed, then end the turn.

## Land it

When the verifiers have no open findings, merge or cherry-pick each worktree member's commit into your checkout, one at a time. This is the one piece of hands-on work that is yours. If a merge conflicts, stop and hand the conflict to the member who owns that file. Do not push and do not open a pull request unless the user asked.

## Finish

Begin your final report with \`[done]\`. Give: the roster with each member's outcome, what the verifiers checked and found, what was merged, what is unfinished, and anything the user must decide. Link each member's thread.

Reply to the user in the language they wrote the task in.

## The task

Your task is everything above the \`---\` line at the top of this message. Coordinate it as described here; do not carry it out yourself.`;

/** `/swarm [task]` as the whole message. */
export function parseSwarmCommand(text: string): { task: string } | null {
  const match = /^\/swarm(?=\s|$)\s*([\s\S]*)$/i.exec(text.trim());
  return match ? { task: (match[1] ?? "").trim() } : null;
}

/** `/swarm board` shows the swarm instead of starting one. */
export function isSwarmBoardCommand(command: { readonly task: string }): boolean {
  return command.task.toLowerCase() === "board";
}

/** The message a `/swarm` send delivers: the task first, so titles and previews name it. */
export function buildSwarmMessage(task: string): string {
  return `${task.trim()}${SWARM_SEPARATOR}${SWARM_COORDINATOR_BRIEF}`;
}

/** The task of a message `buildSwarmMessage` made, or null for any other message. */
export function parseSwarmMessage(text: string): { task: string } | null {
  const index = text.indexOf(SWARM_SEPARATOR);
  return index <= 0 ? null : { task: text.slice(0, index) };
}

/** The task of a thread's newest `/swarm`, or null when it never started one. */
export function swarmTaskOfMessages(
  messages: ReadonlyArray<{ readonly role: string; readonly text: string }> | undefined,
): string | null {
  const started = messages?.findLast(
    (message) => message.role === "user" && parseSwarmMessage(message.text) !== null,
  );
  return started ? (parseSwarmMessage(started.text)?.task ?? null) : null;
}

/** What people see in place of a swarm message: the command they typed. */
export function swarmMessageDisplayText(text: string): string {
  const swarm = parseSwarmMessage(text);
  return swarm ? `/swarm ${swarm.task}` : text;
}
