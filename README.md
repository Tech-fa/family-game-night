# Family Game Night

Needs Node 24 or newer. Nothing to install.

    node server.js

- `/` is the public form for players.
- `/admin` is for the host. The password is in `data/password.txt`. Edit that file and restart to change it.
- `/admin` is also where you run the night: pick a game, ask one question at a time, give points. Use Set score under the team totals to change a team's points at any time. The sound buttons play crowd cheers, boos, laughs, and other effects on the host page and on the TV. Wacky music, Polka, and Swing loop until Stop music. Tap the TV once if a sound stays silent. Sound credits are in `sounds/CREDITS.txt`. Reset a game to mark its questions as not asked again. Points stay as they are. A team can take leverage on the current question: type how many times, then pick the team. A correct answer wins that many times the points, and a miss loses that many times the points.
- `/admin/survey` shows who gave each survey answer. If someone wrote "me", it is counted as their own name. You can edit a spelling or merge two answers that are the same person. When you make a Family Feud question, choose how many of the top answers to include. That survey entry then stays hidden until the question is deleted.
- On `/admin/players`, "Make Who is it questions from every answer" turns the About you answers into questions. Survey answers are not included.
- `/tv` is the TV screen: scores, the current game and the current question. Anyone with the link can follow along after entering a name. Names must be different and last 24 hours.
- Trivia: every trivia question shows "I want to answer" on `/tv`. A click counts only after you press "Open the answer button" on `/admin`. An earlier click is rejected. The first accepted click wins, the other buttons stop, and you see the name. If the answer is wrong, clear it and let everyone click again. The next question starts closed on the admin page.
- Speed questions: on other games, press "Make this a speed question". Everyone on `/tv` gets an "I want to answer" button. The first click to reach the server wins, the other buttons stop working, and you see the name. If the answer is wrong, clear it and let everyone click again.
- Form questions are in `fields.js`. Each player name must be unique. If someone sends the form with a name that is already used, the form asks them to change it.
- On `/admin/players`, add a player with just a name. Names must be unique.
- Everything is stored in `data/`. Stop the server before copying that folder as a backup.

To share the form from this computer, keep the server running and run this in a second terminal:

    cloudflared tunnel --url http://localhost:4050

Send people the https address it prints. The address changes each time you restart the tunnel.
Settings: `PORT`, `HOST`, `DATA_DIR` environment variables.

To load the starter questions, start the app once, then run `node add-questions.js`. Edit that file to change them.

## Update the app

When you want the latest version from GitHub, run this in the app folder:

    ./update.sh

It checks GitHub. If there are new updates, it pulls them and restarts the app. If nothing changed, it leaves the running app alone. The game data in `data/` stays as it is.

## Agent page

`/admin/agent` passes your message to the `grok` command on the computer running the app, so `grok` must be installed and signed in there.
Grok only suggests changes. The app checks them and makes them; anything that deletes data waits for your OK.
Its own file, shell and web tools are denied. The names and form answers are sent to Grok as part of each message.

- `AGENT_BIN`: full path to `grok` if the app can't find it.
- `ADMIN_PASSWORD`: used instead of `data/password.txt` when set.
