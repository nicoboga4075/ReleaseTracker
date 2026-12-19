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

Double-click `Release Tracker.cmd`: the app starts without a window, and the page opens in the browser at http://release-tracker.localhost:4321, on this computer only.

- `npm start` starts it in a terminal instead.
- Started again while it runs, it only reloads the page.
- When another program uses the port, the app takes a free one and keeps it for its next starts.
- A shortcut on the Desktop can start `Release Tracker.cmd`, with `assets/release-tracker.ico` as its icon.

### News

The release notes and articles, day by day.

- **New**, with a flash, marks the news of today and yesterday.
- Filter by tool, kind of news and period, or search.
- **Coming soon** keeps the articles of TestingCatalog and NewsIA about what a company prepares or tests.
- **Share**, at the end of each piece of news, copies its link or sends it by email, on LinkedIn or with another app.
- **New on GitHub** announces the new projects of Anthropic, OpenAI, Google Gemini and Microsoft on GitHub that have at least 1,000 stars (Rattle, the language of Anthropic), as some come out without an article.
- Each article names its site, and the footer credits Feedly, TestingCatalog and NewsIA.

### Models, agents and versions

The newest model or version of each tool, with its agents and products.

- **New**, or a flash on the smaller names, marks those out in the last 7 days, the agents and products too (Claude Sheets, out of beta).
- Beside the newest one: the other recent models, the other lines still maintained (Python 3.14, .NET 10, Node.js 24) and the next preview.
- The agents, assistants and products of a tool (Claude Code, Codex, Gemini Spark) are under its models. Each has a link to the last piece of news that names it, when there is one in the last 6 months.

Where the models come from depends on the tool:

| Tool | Its models are |
|---|---|
| With release notes that give them | Those of its release notes, and those that its articles announce ("Google launches Gemini 4 Helium") |
| Another tool with news | The names with a number that its news calls models (Nemotron 3.5 Decision for Nvidia), or else those that it announces ("Introducing Kling 4.5 Preview"), which can be the models of others |
| Without a feed (Le Chat) | Those that its company releases, named by at least two sites of the press (Large 4 of Mistral) |

### Companies

The company behind each tool, once when it has several (Microsoft and .NET).

| Information | Period | Source | Read again |
|---|---|---|---|
| Price of the share, with its lowest and highest | Now, the day and the last 12 months (or since its listing) | Yahoo Finance | Every minute while the page is open |
| CEO, and since when | Now | Wikidata, or the press when Wikidata is late | Every 6 hours |
| Change of CEO, listing on the stock market | Last 6 months | Google News | Every 6 hours |
| Acquisitions | Last 18 months | Google News | Every 6 hours |

The news of the companies is chosen by its titles: open it to check.

### The gear

The gear next to **Tools** opens the list of all your tools. When this list is too long for the window, the page only counts the last ones (**… 4 more tools**), so that the kinds of news stay in view.

- **Add a tool**: only its name is required. Its GitHub repository and the address of its feed are optional. **Find on GitHub** and **Find on Feedly** look for them from the name: click an answer to fill the field. The arrow beside an answer or a filled field opens its page on GitHub or Feedly, to check it first. With neither, the page follows the articles of the press about it, found by Google News (ASML, which has no feed).
- When the company of a new tool is already followed (Google, with Gemini), the page asks first. Added anyway, the tools share one card on the Companies page.
- **Edit** changes the name of a tool, its repository, its feed, its agents or its company. Its other sources stay the same. When a new address cannot be read, the tool stays as it was.
- **Remove** stops following a tool, and it goes to the end of the list: **Add back** follows it again, as it was. **Forget** takes away for good a tool that you had added.
- **Update now** reads every tool again at once.
- **Stop the app** stops the app and closes its port.

### Updates

- **The news**: every tool is read again when the last update is an hour old, at the start of the app, then every hour, and soon after the computer wakes up. The footer gives the day and time of the last update.
- **Without Internet**, or when a source does not answer, the page keeps its last news. When nothing can be read, the app tries again every 10 minutes.
- **The page** reloads by itself when it is built again (a tool added elsewhere, `node build.mjs`) and when the app starts again.
- **The app** starts again by itself when its code changes (an update with `git pull`).

## Add or remove a tool from the command line

```
node tools.mjs list
node tools.mjs add "Node.js" --github nodejs/node --feed https://nodejs.org/en/feed/blog.xml
node tools.mjs remove "Node.js"
node tools.mjs restore claude
node tools.mjs forget "Node.js"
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

Any tool can be removed, and stays in the list of the gear, where **Add back** follows it again (`node tools.mjs restore claude` does the same). One of `tools.json` comes back with its own sources, even if you had edited it. One that you had added waits in `"aside"`, with its settings, until you add it back or forget it.

With `"models": false`, the page does not look for models in the news of the tool: those of Microsoft name the models of others that Copilot offers.

The tools with their own reader (the Claude changelog, the ChatGPT and Gemini release notes, the .NET and Python releases) are set in `tools.json` by hand.

The agents and assistants of a tool are found by themselves (`agents-lib.mjs`), from the sentences that present them ("Claude Duet, our proactive agent"):

- in the news of the tool, each time the page is built, with the products that carry its name (Claude Design) or are often named beside them (Codex);
- in the press, once a day: the name of the tool is searched on Bing News, and two sites must give the same agent.

No name is written by hand in `tools.json`. The field of the page, or `--agent`, adds one that is not found.

A source of `tools.json` can also be:

- `"type": "rss"`, with `"feed"`: a feed read directly, for a site that Feedly does not know (NewsIA).
- `"type": "github-account"`, with `"account"`: the repositories that a GitHub account created in the last year, from 1,000 stars.
- `"match"`: a regular expression; only the entries whose title matches it are kept, for a site about several tools (TestingCatalog, NewsIA).
- `"upcoming": true`: its articles about what is prepared or tested go to **Coming soon**.
