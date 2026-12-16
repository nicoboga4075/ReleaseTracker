# Release Tracker

One page with the latest versions, release notes and articles of the tools I follow.

## Build the page

```
node build.mjs
```

It reads every source of `tools.json` and writes `dist/index.html` and `dist/feed.xml`. Node.js 20 or later, no package to install.

## Open the page

Open the page through the app (below): opened as a file, `dist/index.html` only says how to open it.

## Use the app

Double-click `Release Tracker.cmd`. The app starts without a window, and the page opens in the browser at http://release-tracker.localhost:4321, on this computer only. When another program uses this port, the app takes a free one, and keeps it for its next starts.
`node app.mjs --open` starts it in a terminal instead.
The gear next to **Tools** adds or removes a tool: give its name, its GitHub repository and/or the address of its feed. **Find on GitHub** and **Find on Feedly** look for them from the name of the tool: click one of the answers to fill the field. The page is rebuilt at once.
**Stop the app**, under the gear, stops the app and closes its port. Started again while it runs, it only reloads the page.
The page reloads by itself when it is built again (a tool added elsewhere, `node build.mjs`) and when the app starts again.

A shortcut on the Desktop can start `Release Tracker.cmd`, with `assets/release-tracker.ico` as its icon.

## Add or remove a tool from the command line

```
node tools.mjs list
node tools.mjs add "Node.js" --github nodejs/node --feed https://nodejs.org/en/feed/blog.xml
node tools.mjs remove "Node.js"
node tools.mjs help
```

- `--github owner/repo`: the releases of a GitHub repository.
- `--feed <address>`: a feed (RSS or Atom), read through Feedly, with its pictures.
- `--color #RRGGBB` and `--logo picture.png` are optional: without a logo, the page shows the initial of the tool.

Then run `node build.mjs` again.

The tools with their own reader (the Claude changelog, the ChatGPT and Gemini release notes, the .NET and Python releases) are set in `tools.json` by hand.
