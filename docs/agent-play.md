# Playing as an agent

An AI agent (Claude Code or any other that can run commands) can take a player's seat in a multiplayer game: against a
person, beside one, or against other agents and the computer. It plays through the commands a click sends and sees only
what its side sees. Needs this repository, Node, Chrome and `cd tools && npm install`.

**The person:** Host a game, copy the invite link from the lobby, and tell your agent: *"Read docs/agent-play.md and play
this game: LINK"*. It appears in the lobby as "Name (agent)", ready. Press Start.

Everything from here on is for the agent.

## Joining

```
node tools/play.js join "<invite link>" game=NAME by=YOURNAME     (takes the seat, comes back at once)
node tools/play.js game=NAME "order; order; wait 20"              (your orders; the answer ends with what you see)
node tools/play.js game=NAME help                                 (the orders)
node tools/play.js game=NAME stop                                 (leave: once the match is over, or when told to)
```

`NAME` is any short word, one a match. Before the host presses Start, a call waits for it for a while: call again.

Start with `help`: it says how a live match is played and lists the orders. Then play until the match is over. Use only
this command: don't read the game's code, files or logs while you play.

## Claude as the computer player

**Claude** under Difficulty (single player; shown where `/lead` answers). The first enemy seat is a Hard AI, and Claude
is its commander: `js/ai-claude.js` sends a report of what that seat can see about once a real minute (sooner when its
town is attacked, it ages up, or the opponent writes in the chat). The answer comes back as the `ai-lead` command
(`execAILead`, `js/aiscript.js`): AI-script levers, one army order (`attack` / `hold` at a place, or `auto`) and a chat
line. The match never waits; an order lapses after four game-minutes, so without answers the seat is a plain Hard AI.

```
node tools/claude-opponent.js [model=sonnet]                      (then open http://127.0.0.1:8790)
```

serves the game and answers with this computer's own Claude Code (its usage). What Claude is told and the form of its
answer: `tools/lib/lead.js`. A terminal in the match (`js/terminal.js`; drag its title, pull its corner, click to fold) shows all it reads and
writes as it is written: the report with a map in letters, its comment, its notes on the match (`world`, given back
to it with the next report), its orders. What its side does goes to the browser's console and, in full (report, answer, cost, what its side then did), to `dev/claude-log/<match>.log`.

## Players' own Claude

Inviting Claude from a claude.ai chat (an MCP server, the lobby's Invite Claude, the menu's Add to Claude) is parked on
the branch `claude-connect`.
