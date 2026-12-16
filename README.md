# Release Tracker

One page with the latest versions, release notes and articles of the tools I follow.

## Build the page

```
node build.mjs
```

It reads every source of `tools.json` and writes `dist/index.html` and `dist/feed.xml`. Node.js 20 or later, no package to install.

## Add or remove a tool in the page

Open `dist/index.html` and click the gear next to **Tools**. Removing a tool hides it; **Add back** shows it again.
**Find on GitHub** and **Find on Feedly** look for the repository and the feed from the name of the tool: click one of the answers to fill the field.
A tool added there reads its GitHub releases and its feed (through Feedly, with the pictures); its news are read again once a day.
These changes stay in this browser only: to change tools.json itself, use the app or the command line below.

## Use the app

Double-click `Release Tracker.cmd` (or run `node app.mjs --open`). The page opens in the browser, at http://127.0.0.1:4321, on this computer only.
The gear next to **Tools** adds or removes a tool: give its name, its GitHub repository and/or the address of its feed. The page is rebuilt at once.
Close the black window, or click **Stop the app** under the gear, to stop the app. Started again while it runs, it only opens the page.

To start it without the black window, as a shortcut on the Desktop can do, run it hidden:

```
powershell -NoProfile -WindowStyle Hidden -Command "Start-Process node -ArgumentList 'app.mjs','--open' -WorkingDirectory '<folder of Release Tracker>' -WindowStyle Hidden"
```

Then **Stop the app** under the gear stops it. `assets/release-tracker.ico` is the icon for such a shortcut.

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

The tools with their own reader (the Claude changelog, the ChatGPT release notes, the .NET and Python releases) are set in `tools.json` by hand.
