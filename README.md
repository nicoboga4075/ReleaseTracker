# Release Tracker

One page with the latest versions, release notes and articles of the tools I follow.

![The page with the news of the tools, day by day, with the Deadlines page and My tools in front of it](docs/screenshot.png)

## Build the page

```
npm run build
```

It reads every source of `tools.json` and `tools.local.json` (below) and writes `dist/index.html` and `dist/feed.xml`. The page is made of `page.html`, its style `page.css` and its script `page.js`. Node.js 20 or later, no package to install: `package.json` only holds the version and the commands, so `node build.mjs` does the same.

## Open the page

Open the page through the app (below): opened as a file, `dist/index.html` only says how to open it.

## Use the app

Double-click `Release Tracker.cmd`: the app starts without a window, and the page opens in the browser at http://release-tracker.localhost:4321, on this computer only.

- `npm start` starts it in a terminal instead.
- Started again while it runs, it only reloads the page.
- When another program uses the port, the app takes a free one and keeps it for its next starts.
- A shortcut on the Desktop can start `Release Tracker.cmd`, with `assets/release-tracker.ico` as its icon.

The button beside the name of the app chooses the theme: the one of the computer, light or dark.

Each page has its own search, on what it shows: a name, a word of a title, a company, its CEO or its country, a month. It adds to the tools chosen on the left, and **Copy** and **Email**, on **This week**, only take what it leaves.

### News

The release notes and articles, day by day.

- **New**, with a flash, marks the news of today and yesterday.
- Filter by tool, kind of news and period, or search.
- **Since your last visit**: a line above the list says how many pieces of news were found since then, and a dot marks each one. **Show only these** hides the others, **Mark as seen** takes the dots away. A new visit starts when the page is used again after half an hour.
- **The kinds of news** are in a row above the list, each with its number of news for the tools, the period and the search chosen. **All news** gives the total and shows them all; several kinds can be chosen.
- **Find a tool**, above the list on the left, shortens it as you type: the name of a tool or of its company (Anthropic for Claude). The tools already chosen stay in view.
- **Tick one or several tools** on the left to see only their news; none ticked shows them all.
- **The line above this list** says how many tools are selected. Its box selects all the tools in view, or none, the cross displays all news again, and the bin removes those selected: **My tools** opens and asks first.
- **Hacks and leaks** keeps the articles whose title tells of a hack, a cyberattack, or stolen or leaked data (`incident-lib.mjs`), in English or in French. Advice about security and rumors are left out. Those that only the press tells are on **This week** and on the card of the company. When it is on the stock market, its share is given before and after: the last close before the first title, then the close of the next day of the market (or of the same day until then), by Yahoo Finance. Other news can move a share too.
- **Coming soon** keeps the articles of TestingCatalog and NewsIA about what a company prepares or tests.
- **My words**, in the same row, keeps the news with one of the words to watch (see **The gear**), which are marked in every list.
- **Share**, at the end of each piece of news, copies its link or sends it by email, on LinkedIn or with another app.
- **The bookmark**, beside Share, saves a piece of news for later (see **Saved**).
- **New on GitHub** announces the new projects of Anthropic, OpenAI, Google Gemini and Microsoft on GitHub that have at least 1,000 stars (Rattle, the language of Anthropic), as some come out without an article.
- Each article names its site, and the footer credits Feedly, TestingCatalog and NewsIA.

### Saved

The news saved with their bookmark, to read later. The tools chosen on the left filter them; the period and the search of the News page do not: like every page, it has its own search.

- A second click on the bookmark takes one out. On this page, it stays in view until the list is shown again, to take back a wrong click.
- They are kept whole in `saved.json`, on this computer (Git ignores it): they stay when the source no longer lists them, or when their tool is removed.

### This week

![This week in the light theme: the hacks and leaks, with the share before and after, then the news of the companies](docs/this-week.png)

What matters in the last 7 days, for the tools chosen on the left: the hacks and leaks, the new models, versions, agents and products, the security fixes, what is retired and the news of the companies. What ends soon is on **Deadlines**. **Copy** takes it with its links, for a document or a message; **Email** opens an email with its text, without the links, and cut when it is too long for Windows.

### Models, agents and versions

The newest model or version of each tool, with its agents and products.

- **New**, or a flash on the smaller names, marks those out in the last 7 days, the agents and products too (Claude Sheets, out of beta), which then come first.
- A red cross marks the agents, products and features retired or renamed in the last 6 months, as the titles of the release notes say (Claude Dispatch, ChatGPT Atlas, Claude Workbench, now Playground). They come last.
- When a specialised model comes out after a higher number of the same name (GPT-6.2 Cyber after GPT-6.3 Astra), the higher number stays first.
- Beside the newest one: the other recent models, the other lines still maintained (Python 3.14, .NET 10, Node.js 24) and the next preview.
- **Your version**: give the one that you use (3.13.5, or 3.13 for its line). The card then says how many releases came out since in the same line, which ones fix security when the release notes say it (those of Python never do), and until when it gets fixes, by endoflife.date. It is kept in `tools.local.json`, under `"used"`.
- The agents, assistants and products of a tool (Claude Code, Codex, Gemini Spark) are under its models. Each has a link to the last piece of news that names it, when there is one in the last 6 months. One that no news names yet can be written in **More options**: when it has its own site, signed by the company, it is found and linked (Lauria, of Legal2Digital).

Where the models come from depends on the tool:

| Tool | Its models are |
|---|---|
| With release notes that give them | Those of its release notes, and those that its articles announce ("Google launches Gemini 4 Helium") |
| Another tool with news | The names with a number that its news calls models (Nemotron 3.5 Decision for Nvidia), or else those that it announces ("Introducing Kling 4.5 Preview"), which can be the models of others |
| Without a feed (Le Chat) | Those that its company releases, named by at least two sites of the press (Large 4 of Mistral) |

### Deadlines

What ends, month by month: the versions that will only get security fixes, then no fix at all, and the models and features to be retired. The days left are in orange under 30 days.

- **Your versions** come first, for the tools whose version you gave on the Models page, those that no longer get any fix too. Below, and in the notifications, only the line of this version then counts for the tool.
- **The calendar button** of a date adds it to Google Calendar or Outlook.com, or gives a file (`.ics`) for the other calendars, with a reminder a week before. **Export the dates** puts all those of the page in one file. It is a copy: a date that changes later must be added again.
- The dates come from [endoflife.date](https://endoflife.date), read once a day, and from the release notes that announce an end with its day ("turns off in January"). Gemini has only the second ones.
- **Not retired before this day** is the earliest date that Anthropic gives for a model, not an announced end.
- `"endoflife"` in `tools.json` gives the name of a tool on endoflife.date (`nodejs` for JavaScript). Without it, a product with the same name as the tool is looked for.

### Companies

The company behind each tool, once when it has several (Microsoft and .NET). A nonprofit organization, as Wikidata or the French register says, has no card (the Python Software Foundation), nor does a company about which nothing is found.

| Information | Period | Source | Read again |
|---|---|---|---|
| Price of the share, with its lowest and highest | Now, the day and the last 12 months (or since its listing) | Yahoo Finance | Every minute while the page is open |
| CEO, and since when | Now | Wikidata, or the press when Wikidata is late | Every 6 hours |
| City, size, SIREN, SIRET and last accounts of a French company, and its CEO when Wikidata does not know it (Soft Concept) | Now | [French register of companies](https://annuaire-entreprises.data.gouv.fr) | Every 6 hours |
| Change of CEO, listing on the stock market | Last 6 months | Google News | Every 6 hours |
| Hacks and leaks, each story once, when two sites tell it (one in the French press, for a French company) | Last 6 months | Google News | Every 6 hours |
| Acquisitions | Last 18 months | Google News | Every 6 hours |

The DUNS number comes from Wikidata, which rarely has it. Otherwise the card of a French company opens the free search of Dun & Bradstreet, and the number found there goes in **More options**, when the tool is added or with **Edit** (or `--duns`). The card of a French company also links to its page on Pappers, Societe.com and Infogreffe. These sites are only opened by a click: the page reads nothing from them.

The news of the companies is chosen by its titles: open it to check.

#### Services that are not used

Release Tracker asks nothing of these four. The first three are one family:

| Service | What it is | Why it is not used |
|---|---|---|
| Clearbit | Data about companies, bought by HubSpot at the end of 2023 | Its offer is being merged into HubSpot: its address for logos no longer answers |
| Breeze Intelligence | What Clearbit became inside HubSpot | It completes the records of customers kept in HubSpot, and is paid with credits |
| [HubSpot](https://www.hubspot.com) | A CRM, to manage customers | It needs an account and a key, when Release Tracker works without any |
| [Logo.dev](https://www.logo.dev) | Logos of companies, from the address of their site | It needs an account and a key, even for its free plan: DuckDuckGo gives the icons of the sites without any |

Wikidata and the French register give the site, the SIREN and the SIRET without them, and DuckDuckGo or the site itself gives the logo.

### The gear

The gear next to **Tools** opens **My tools**, the list of all of them, with its own **Find a tool**. When there are too many tools for the window, the list on the left scrolls.

![My tools: the numbers, the filters and the list, each tool with its company and its founders](docs/my-tools.png)

- **The numbers** at the top give the total, then count the tools and the companies followed for themselves (Capgemini, Nvidia), which have no license and no price. Of the tools, they count those that are open source or proprietary, free, freemium or premium (paid, without a free version). A click on a number shows only its tools in the list, several can be combined (open source or proprietary, and free), and **Total** shows them all again. Three lists under the numbers also keep one continent, one country or one company (Microsoft, with .NET), among the tools of the numbers chosen: with **Companies**, the one behind a tool (Anthropic) is no longer offered, and the tooltip of this number names those that it leaves out. Nothing is guessed: `tools.json` gives the license and the price of its tools, and **More options** those of the others. The page names the tools that have none yet. In the list, a tool has its company beside its name, when there is one (Anthropic for Claude, Microsoft for .NET) and the year it was founded, and the flag of the country of this company, in Wikidata or the French register, named when the pointer rests on it, as on the Companies page. `"country"` in `tools.json` gives the country where the tool was created: when it is another one, both flags are shown, this one beside who created the tool, or else beside its name (the Netherlands for Guido van Rossum, and the United States for the Python Software Foundation), and the lists of countries and continents find the tool by each of them. The flags come from flagcdn.com, each one read once. Under its name are the CEO of its company, or its president or manager as the French register says (Nicolas Dambrine, of Flaminem Factory), its president when Wikidata names one of the founders (Daniela Amodei, of Anthropic), or when `"president"` in `tools.json` or **More options** does and its founders, or who created the tool (Guido van Rossum for Python), as Wikidata knows them; a founder who is not a citizen of the country of the company has the flag of their own beside their name, when Wikidata knows it (Jack Clark, of Anthropic: the United Kingdom); the Companies page names the founders too, with the founding date (Wikidata, or else the year of the French register). In `tools.json`, `"creators": { "Claude Code": "Boris Cherny" }` names who created an agent or a product: it is shown by the question mark after the CEO, and in the tooltip of this agent on the Models page. A company is known by its name, the same as the one of its card; one that is also a software (Neo4j, Figma) is found by itself and counts as a tool, as its own GitHub repository or Wikidata says. When neither knows it, giving its license or its price makes it a tool.
- **Several at once**: tick the tools, or the box above them for all those in view, then **Remove**. They can all be added back.
- **Add a tool**: only its name is required. Its GitHub repository and the address of its feed are optional. **Find on GitHub** and **Find on Feedly** look for them from the name: click an answer to fill the field. The arrow beside an answer or a filled field opens its page on GitHub or Feedly, to check it first.
- While a name is typed, the page proposes companies and products with their logo, from Wikidata and the French register (icons of the sites by DuckDuckGo, which needs no account and no key, or else the one that the site itself gives, for the French companies and the small sites). Choosing one also gives its site, and its SIREN when it is French. Any other name can be typed.
- With a name alone, the page looks for the rest by itself (`site-lib.mjs`): the official feed that Feedly knows (Meta), or else the site of the company or the software (Neo4j, in Wikidata, or else an address made of its name, kept only when its legal notice writes its number in the French register, which also finds the small companies: Flaminem, Legal2Digital) with its feed (Bassetti), its changelog (Soft Concept) or the articles of its sitemap (Galadrim), and the products that this site presents (Ethnos, Web Reports), read once a day. When its site cannot be read, its products and subsidiaries come from its page of Wikipedia (ArgonOS and Sinequa, of ChapsVision). When nothing is found, it follows the articles of the press about it, found by Google News (ASML).
- **Crypto** or **Cryptomonnaies** follows the press about them, with the prices of the eight most valuable ones. A single one also has its price, by its own name (Bitcoin, Solana).
- **SIREN or SIRET**, in **More options** (or `--siren`), says which French company it is, when others share its name or when the tool has another one (Ethnos, of Soft Concept). The number is checked in the French register.
- A product is found with its company: Azure, by the Microsoft Azure Blog. When another tool already follows this blog, the new one follows the articles of the press. Its services (Azure App Service, Azure Monitor) come from the page of its site that lists all its products.
- When the company of a new tool is already followed (Google, with Gemini), the page asks first. Added anyway, the tools share one card on the Companies page.
- **Edit** changes the name of a tool, its repository, its feed, its agents, its company, its SIREN, its DUNS number, its president or the founding date of its company (`2012` or `2012-09-04`, before the one found: Legal2Digital is older than its entry in the French register). Its other sources stay the same. When a new address cannot be read, the tool stays as it was.
- **Remove** stops following a tool, and it goes to the end of the list: **Add back** follows it again, as it was. **Forget** takes away for good a tool that you had added.
- **Notifications**, off at first and for Windows only, tells what is important even when the page is closed: new models, hacks and leaks, security fixes, what is retired, what ends within 7 days and the changes of CEO, for the tools chosen. The app must be running; an update sends one notification at most, and a click on it opens the page. **Windows + N** opens the notification center of Windows, with those that were missed. The choices are in `notify.json`, on this computer (Git ignores it). The first one writes the name and the icon of Release Tracker in the registry of your account (`HKCU\Software\Classes\AppUserModelId\ReleaseTracker`).
- **Words to watch**: up to 20 words or names, separated by commas. The news with one of them in their title or their text are marked, and the notifications, when they are on, tell them whatever their kind. They are in `notify.json` too.
- **Startup and backup**: a box starts the app with Windows, without a window and without opening the page, by a shortcut in the Startup folder of your account, for Windows only. **Export** puts your tools, your versions, your saved news, your words and your notifications in one file; **Import** reads it, on this computer or another one. It asks first, as it takes the place of what is there, kept before in `before-import.json` (Git ignores it), which can be imported to go back.
- **Update now** reads every tool again at once.
- **Stop the app** stops the app and closes its port.

### Updates

- **The news**: every tool is read again when the last update is an hour old, at the start of the app, then every hour, and soon after the computer wakes up. The footer gives the day and time of the last update, and says when one is under way.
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
- `--feed <address>`: a feed (RSS or Atom), read through Feedly, with its pictures. When its last article on Feedly is two weeks old, an RSS feed is read on its site too.
- `--agent <name>`: an agent or assistant of the tool (several times for several); the page has a field for them too.
- `--company <name>`: the company behind the tool, when it has another name (Microsoft for .NET). Without it, the tool is taken for a company when Wikidata knows one with its name.
- `--license open-source` or `proprietary`, and `--pricing free`, `freemium` or `premium`: what **My tools** counts.
- `--color #RRGGBB` and `--logo picture.png` are optional: without a logo, the page shows the initial of the tool.

Then run `node build.mjs` again.

In `tools.json`, `"company"` can also give the `"wikidata"` number of the company, the symbol of its share (`"stock": "GOOGL"`), its founding date when the one of Wikidata is not the right one (`"founded": "1998-09-04"`, or several with their names: `{ "Google": "1998-09-04", "Alphabet": "2015" }`) and its names in the press (`"news": ["Google", "Alphabet"]`).

The tools followed are the union of two files:

- `tools.json`: the tools of the repository. The app never changes it.
- `tools.local.json`: the tools added and removed on this computer, from the page or the command line. Git ignores it.

```json
{ "added": [], "removed": ["claude"] }
```

Any tool can be removed, and stays in the list of the gear, where **Add back** follows it again (`node tools.mjs restore claude` does the same). One of `tools.json` comes back with its own sources, even if you had edited it. One that you had added waits in `"aside"`, with its settings, until you add it back or forget it.

With `"models": false`, the page does not look for models in the news of the tool: those of Microsoft name the models of others that Copilot offers. A feed named "Microsoft Azure Blog" also tells that Azure is a product of Microsoft.

The tools with their own reader (the Claude changelog, the ChatGPT and Gemini release notes, the .NET and Python releases) are set in `tools.json` by hand.

The agents and assistants of a tool are found by themselves (`agents-lib.mjs`), from the sentences that present them ("Claude Duet, our proactive agent"):

- in the news of the tool, each time the page is built, with the products that carry its name (Claude Design) or are often named beside them (Codex);
- in the press, once a day: the name of the tool is searched on Bing News, and two sites must give the same agent.

No name is written by hand in `tools.json`. The field of the page, or `--agent`, adds one that is not found.

A source of `tools.json` can also be:

- `"type": "rss"`, with `"feed"`: a feed read directly, for a site that Feedly does not know (NewsIA).
- `"type": "wordpress-changelog"`, with `"url"`: a page made by the changelog plugin of WordPress (Soft Concept).
- `"type": "site-articles"`, with `"url"`: the part of a site that holds its articles, for a site without a feed (`https://galadrim.fr/blog/`).
- `"type": "github-account"`, with `"account"`: the repositories that a GitHub account created in the last year, from 1,000 stars.
- `"match"`: a regular expression; only the entries whose title matches it are kept, for a site about several tools (TestingCatalog, NewsIA).
- `"upcoming": true`: its articles about what is prepared or tested go to **Coming soon**.
