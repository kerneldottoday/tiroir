# Changelog

## 2.1.2

- `**bold**`, `` `code` `` and fenced code blocks are shown as such on the cards, in the mail and in the work thread. The saved text
  keeps its marks, and a check box inside a code block is no longer a check box.

## 2.1.1

- Mail: the suggested drawer is the one holding the note most like it, or named in the title. The first version leaned towards big drawers.

## 2.1.0

- **Agent notes keep their whole text**: headings, empty lines and code blocks were dropped, and anything after 4,000 characters was lost
  without a word. A note now holds 20,000 characters, and says so when it is cut. Notes cut by an older version are read again from their
  file when the server starts, unless you changed them.
- **Dormant notes**: what you left « to do » or « doing » for 30 days, reviewed one at a time in the mail screen (« dormant », or `D`).
  `G` keeps a note for 30 more days.
- **Mail**: a suggested drawer when one stands out (`Enter`), and `0` for the tenth drawer.
- **Search** ignores accents and word order, on the page, in the terminal and for agents.
- **One copy of the board a day**, the last 14 in `<data>/daily/`. The three rotating backups could all come from the same minute.
- An agent that says nothing for 24 hours no longer holds the note it took: another one may take it.
- Fixed: the tabs of a new drawer could land in « misc » when the server received them before the drawer itself.
- Fixed: past 200 files in the folder of one agent, new ones were ignored. A board too full to take agent notes says so in the server log.
- `tiroir --version`.
- Inside: `app.js` split into `board.js`, `saving.js`, `drawers.js`, `hub.js` and `app.js`; older-file upgrades in `migrate.py`;
  the tests in a real browser run in CI.

## 2.0.0

The cabinet that gets sorted, and agents that work from it. The data file keeps its format: 2.0 reads a 1.x board as it is,
and a 1.3 server can still open a 2.0 board (it ignores the new fields).

- **Mail**: one agent note at a time, full screen, questions first. `1`-`9` files it in a drawer, `F` done, `→` later, `R` answer,
  `Del` throws it away, `Z` undoes. Open it from the cabinet (« mail 12 ») or with `C`.
- **Live**: a change made on another device, by a guest or by an agent shows at once (it took up to 10 seconds), and the page
  no longer downloads the whole board every 10 seconds.
- **Nothing is overwritten**: if a note changed elsewhere while you were typing, both texts are kept, yours in a note next to it.
  A change made while the server is unreachable is sent when it comes back (it was lost before).
- **Give a note to the agents**: an agent takes it (only one can), writes in the conversation of the note, asks you a question
  if it needs to, then reports. Terminal: `tiroir next`, `take`, `reply`, `report`, and `tiroir note --offer`. Notes you did not
  offer cannot be taken, guests cannot offer any, and a note rewritten by a guest is no longer offered.
- **`tiroir mcp`**: the same thing as an MCP server for Claude Code and other agents, with nothing to install.
- **Threads**: tie two notes together; the thread shows on the wall, the tied notes are listed in the note panel.
- **Journal**: who did what (you, guests, agents), in the cabinet and with `tiroir log`. It stores ids, never the text of a note.
- Tokens: 120 writes a minute at most, so an agent stuck in a loop cannot fill the board.
- Fixed: more than five simultaneous requests with a valid token from one address were refused (401).
- Fixed: one failed request while the page loaded showed you as a read-only guest until you reloaded.
- Inside: `server.py` split into `app.py`, `web.py` and `server.py`; the wall and the network code left `app.js`.

## 1.3.2 (2026-11-04)

- `tiroir note "question" --ask` (and `POST /api/drop {"ask": true}`): an agent with a token asks a question through the API,
  then reads your answer back with `tiroir show <id> --json`. No shared folder needed, the note is there at once.

## 1.3.1 (2026-11-04)

- `tiroir show <id>` prints one note in full: drawer and tab, status, author, title, text, answer (`--json` for scripts).
- Accents and symbols stay readable when the terminal commands are piped (UTF-8 instead of the Windows code page).
- Agent notes keep up to 4,000 characters (was 700): the panel and `tiroir show` read them whole, the card still shows the first lines.
- Windows: the `url_command` (e.g. `ssh myserver cat url.txt`) no longer opens a console window when `tiroir count` runs from a status line.
- README: the Windows config path was broken by a tab character.

## 1.3.0 (2026-11-03)

- **Tiroir from your terminal.** `tiroir note`, `inbox`, `answer`, `done` and `count` talk to your server from any machine
  with an API token (`Authorization: Bearer`). `count` prints a short text for a status line (« tiroir 3 ?1 »).
- **API tokens**: `tiroir token add | list | revoke` on the server. Stored hashed, shown once, revoked at once,
  never allowed to delete; wrong tokens count as failed logins.
- `POST /api/drop {text, project?, status?}`: a note placed by the server (inbox or first tab of a drawer).

## 1.2.0 (2026-10-27)

- **Agents ask, you answer.** An optional header in the agent file (`project`, `status`, `question: yes`) files the note
  in the right drawer; a question shows with a yellow ring and a ❓ on the drawer front; your answer is written to
  `<data>/answers/<agent>/<file>` for the agent to read.
- **Checkboxes and links**: lines `- [ ]` become checkboxes you tick right on the card (progress shown as 1/3), http(s) addresses become links.
  « + checkbox » in the note panel.
- **Drawer fronts** show what matters: ❓ questions waiting, new agent notes since your last visit, notes to do.
- **Search everywhere** with Ctrl+K (or « search » on the cabinet): every cabinet, every drawer, opens the note on its wall.
- **Share a whole cabinet**: the person sees its drawers, including the ones you add later, and nothing else.
- **Installable app** (manifest and icons): add Tiroir to your phone's home screen.

## 1.1.0 (2026-10-27)

- Several cabinets, each with a name engraved on a plate above it. Arrows ‹ › around the name, keyboard arrows,
  a swipe on phones or the dots below switch cabinets with a sliding animation.
- Double-click the name to rename a cabinet, « + » after the last one to add one, « remove this cabinet » when it is empty.
- Drop a drawer on an arrow to move it to the neighbouring cabinet.
- Existing drawers go to a first cabinet (« main », or « principal » with `TIROIR_LANG=fr`). The agents' inbox shows in every cabinet.
- API: `/api/cabinets/<id>` (admin), `cabinet` field on drawers. A cabinet can be deleted only when empty, never the last one.

## 1.0.0 (2026-10-27)

First public version.

- The cabinet: one drawer per project, animated, drag to reorder, archive box and bin next to it, archive shelf.
- Tabs in perspective, free-form wall of sticky notes, mini-map, search, filters, shortcuts.
- Agent drop folder (`TIROIR_AGENTS_DIR`) feeding the *inbox* drawer.
- Invitation links (read or edit, scoped), 30-day trash with undo, misc drawer for tabs that lost their drawer.
- Safe storage: atomic and durable writes, three rotating backups, recovery of a damaged file.
- `tiroir` command: `serve`, `set-password` (logs out every admin device), `logout-all`, `export`.
- Settings through `TIROIR_*` variables, Docker image, English and French interface.
