# Release Tracker

One page with the latest versions, release notes and articles of the tools I follow.

![The page with the news of the tools, day by day](docs/screenshot.png)

## Build the page

```
npm run build
```

It reads every source of `tools.json` and `tools.local.json` (below) and writes `dist/index.html` and `dist/feed.xml`. Node.js 20 or later, no package to install: `package.json` only holds the version and the commands, so `node build.mjs` does the same.

## Open the page

Open the page through the app (below): opened as a file, `dist/index.html` only says how to open it.

## Use the app

Double-click `Release Tracker.cmd`. The app starts without a window, and the page opens in the browser at http://release-tracker.localhost:4321, on this computer only. When another program uses this port, the app takes a free one, and keeps it for its next starts.
`npm start` starts it in a terminal instead.
When the list of tools is too long for the window, its last tools are only counted (**… 4 more tools**), so that the kinds of news stay in view: the gear shows them all.
The gear next to **Tools** adds or removes a tool: give its name, its GitHub repository and/or the address of its feed. **Find on GitHub** and **Find on Feedly** look for them from the name of the tool: click one of the answers to fill the field. With neither, the page follows the articles of the press about it, found by Google News (ASML, which has no feed). The page is rebuilt at once.
**Stop the app**, under the gear, stops the app and closes its port. Started again while it runs, it only reloads the page.
**News** lists the release notes and articles, day by day. **Coming soon** keeps the articles of TestingCatalog and NewsIA about what a company prepares or tests. Each article names its site (testingcatalog.com, newsia.fr), and the footer credits Feedly, TestingCatalog and NewsIA.
**Models, agents and versions** shows the newest model or version of each tool, as its release notes give it: the other recent models, the other lines still maintained (Python 3.14, .NET 10, Node.js 24) and the next preview. For another tool, they are the names with a number that its news calls models (Nemotron 3.5 Decision for Nvidia, beside its newest version), or else those that its news announces ("Introducing Kling 4.5 Preview"), which can be the models of others that it offers. For a tool without a feed (Le Chat), they are the models that its company releases, named by at least two sites of the press (Large 4 of Mistral). The list of tools shows it too. The agents, assistants and products of a tool (Claude Code, Codex, Gemini Spark) are under its models, each with a link to the last piece of news that names it, when there is one in the last 6 months.
**Companies** shows the company behind each tool: the price of its share now, with its lowest and highest of the day and of the last 12 months (or since its listing), its CEO and since when, the news of the last 6 months about a change of CEO and its listing on the stock market, and its acquisitions of the last 18 months. The price is read again every minute while this page is open; the rest, every 6 hours. The prices come from Yahoo Finance, the CEO from Wikidata (or from the press when Wikidata is late) and the news from Google News, chosen by their titles: open them to check.
While the app runs, the page reads every tool again by itself when its last update is an hour old: at the start of the app, then every hour (at once when the computer wakes up). **Update now**, under the gear, does it at once. The footer gives the day and time of the last update.
The page reloads by itself when it is built again (a tool added elsewhere, `node build.mjs`) and when the app starts again.
When the code of the app changes (an update with `git pull`), the app starts again by itself.

A shortcut on the Desktop can start `Release Tracker.cmd`, with `assets/release-tracker.ico` as its icon.

## Add or remove a tool from the command line

```
node tools.mjs list
node tools.mjs add "Node.js" --github nodejs/node --feed https://nodejs.org/en/feed/blog.xml
node tools.mjs remove "Node.js"
node tools.mjs restore claude
node tools.mjs help
```

- `--github owner/repo`: the releases of a GitHub repository.
- `--feed <address>`: a feed (RSS or Atom), read through Feedly, with its pictures.
- `--agent <name>`: an agent or assistant of the tool (several times for several); the page has a field for them too.
- `--company <name>`: the company behind the tool, when it has another name (Microsoft for .NET). Without it, the tool is taken for a company when Wikidata knows one with its name.
- `--color #RRGGBB` and `--logo picture.png` are optional: without a logo, the page shows the initial of the tool.

Then run `node build.mjs` again.

In `tools.json`, `"company"` can also give the `"wikidata"` number of the company, the symbol of its share (`"stock": "GOOGL"`) and its names in the press (`"news": ["Google", "Alphabet"]`).

The tools followed are the union of two files:

- `tools.json`: the tools of the repository. The app never changes it.
- `tools.local.json`: the tools added and removed on this computer, from the page or the command line. Git ignores it.

```json
{ "added": [], "removed": ["claude"] }
```

Any tool of `tools.json` can be removed, Claude for example. It stays in the list of the gear, where **Add back** follows it again with its own sources (`node tools.mjs restore claude` does the same).

The tools with their own reader (the Claude changelog, the ChatGPT and Gemini release notes, the .NET and Python releases) are set in `tools.json` by hand.

The agents and assistants of a tool are found by themselves (`agents-lib.mjs`), from the sentences that present them ("Claude Duet, our proactive agent"):

- in the news of the tool, each time the page is built, with the products that carry its name (Claude Design) or are often named beside them (Codex);
- in the press, once a day: the name of the tool is searched on Bing News, and two sites must give the same agent.

No name is written by hand in `tools.json`. The field of the page, or `--agent`, adds one that is not found.

A source of `tools.json` can also be:

- `"type": "rss"`, with `"feed"`: a feed read directly, for a site that Feedly does not know (NewsIA).
- `"match"`: a regular expression; only the entries whose title matches it are kept, for a site about several tools (TestingCatalog, NewsIA).
- `"upcoming": true`: its articles about what is prepared or tested go to **Coming soon**.
