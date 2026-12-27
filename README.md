# Family Game Night

Needs Node 24 or newer. Nothing to install.

    node server.js

- `/` is the public form for players.
- `/admin` is for the host. The password is in `data/password.txt`. Edit that file and restart to change it.
- `/admin` is also where you run the night: pick a game, ask one question at a time, give points.
- `/tv` is the TV screen: scores, the current game and the current question. Anyone with the link can follow along after entering a name. Names must be different and last 24 hours.
- Speed questions: on `/admin`, press "Make this a speed question". Everyone on `/tv` gets an "I want to answer" button. The first click to reach the server wins, the other buttons stop working, and you see the name. If the answer is wrong, clear it and let everyone click again.
- Form questions are in `fields.js`.
- Everything is stored in `data/`. Stop the server before copying that folder as a backup.

To share the form from this computer, keep the server running and run this in a second terminal:

    cloudflared tunnel --url http://localhost:4050

Send people the https address it prints. The address changes each time you restart the tunnel.
Settings: `PORT`, `HOST`, `DATA_DIR` environment variables.

To load the starter questions, start the app once, then run `node add-questions.js`. Edit that file to change them.

## Agent page

`/admin/agent` passes your message to the `grok` command on the computer running the app, so `grok` must be installed and signed in there.
Grok only suggests changes. The app checks them and makes them; anything that deletes data waits for your OK.
Its own file, shell and web tools are denied. The names and form answers are sent to Grok as part of each message.

- `AGENT_BIN`: full path to `grok` if the app can't find it.
- `ADMIN_PASSWORD`: used instead of `data/password.txt` when set.
