// Adds, removes or lists the tools that Release Tracker follows; the changes go to tools.local.json.
// node tools.mjs help (the app, node app.mjs, does the same from the page)
import { copyFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { nameCompany } from './company-lib.mjs';
import { discover } from './site-lib.mjs';
import { complete, findTool, forgetTool, isBare, makeTool, readTools, removedTools, removeTools, restoreTool, sameCompany, saveTools } from './tools-lib.mjs';

const HELP = `Release Tracker: the tools it follows

  node tools.mjs list
  node tools.mjs add "<name>" [--feed <address>]... [--github <owner/repo>]... [--agent <name>]... [--company <name>] [--siren <number>] [--duns <number>] [--founded <date>] [--president <name>] [--license <word>] [--pricing <word>] [--color <#hex>] [--logo <picture.png>]
  node tools.mjs remove "<name or id>"
  node tools.mjs restore "<name or id>"
  node tools.mjs forget "<name or id>"

  restore    follows again a tool that was removed, as it was
  forget     forgets for good a removed tool that you had added
  --feed     a feed (RSS or Atom) of the tool, read through Feedly: its articles, with their pictures
  --github   a GitHub repository: its releases
  --agent    an agent or assistant of the tool, shown with its last piece of news
  --company  the company behind the tool, when it has another name (Microsoft for .NET)
  --siren    the SIREN or the SIRET of its company, when it is French
  --duns     the DUNS number of its company, nine digits (Dun & Bradstreet)
  --founded  when its company was founded, as 2012 or 2012-09-04, instead of the date found
  --president  the president of its company, when it is not found
  --license  open-source or proprietary, counted in My tools
  --pricing  free, freemium or premium (paid, without a free version), counted in My tools
  --color    the color of the tool on the page (one is picked otherwise)
  --logo     a square PNG picture; without one, the page shows the initial of the tool

Without --feed and --github, the official feed and the site of the tool are looked for from its name; when none is found,
the page follows the articles of the press about it (Google News).
Then run node build.mjs to rebuild the page.

Examples:
  node tools.mjs add "Node.js" --github nodejs/node --feed https://nodejs.org/en/feed/blog.xml
  node tools.mjs remove python`;

const fail = (message) => {
  console.error(`${message}\nSee node tools.mjs help`);
  process.exit(1);
};
const tools = await readTools();
const [command, name, ...rest] = process.argv.slice(2);

if (command === 'list') {
  for (const t of tools) console.log(`${t.id.padEnd(12)} ${t.name.padEnd(14)} ${t.sources.map((s) => s.name).join('; ')}`);
  const removed = await removedTools();
  if (removed.length) console.log(`\nRemoved, can be restored: ${removed.map((t) => t.id).join(', ')}`);
} else if (command === 'add') {
  const options = { name, feeds: [], repos: [], agents: [] };
  let logo;
  for (let i = 0; i < rest.length; i += 2) {
    const [option, value] = [rest[i], rest[i + 1]];
    if (!value) fail(`${option} needs a value.`);
    if (option === '--feed') options.feeds.push(value);
    else if (option === '--github') options.repos.push(value);
    else if (option === '--agent') options.agents.push(value);
    else if (option === '--company') options.company = value;
    else if (option === '--siren') options.siren = value;
    else if (option === '--duns') options.duns = value;
    else if (option === '--founded') options.founded = value;
    else if (option === '--president') options.president = value;
    else if (option === '--license') options.license = value;
    else if (option === '--pricing') options.pricing = value;
    else if (option === '--color') options.color = value;
    else if (option === '--logo') logo = value;
    else fail(`Unknown option: ${option}`);
  }
  let tool;
  try {
    tool = makeTool(tools, options);
    await nameCompany(tool);
  } catch (error) {
    fail(error.message);
  }
  const found = isBare(tool) && await discover(tool).catch(() => null);
  if (found) complete(tools, tool, found);
  if (logo) {
    if (extname(logo).toLowerCase() !== '.png') fail(`${logo} is not a PNG picture.`);
    tool.logo = `${tool.id}.png`;
    await copyFile(logo, new URL(`./assets/logos/${tool.logo}`, import.meta.url)).catch(() => fail(`${logo} could not be read.`));
  }
  const same = sameCompany(tools, tool);
  if (same) {
    tool.company = same.company;
    console.log(`${same.text} They share its card on the Companies page.`);
  }
  tools.push(tool);
  await saveTools(tools);
  console.log(`${tool.name} added. Run node build.mjs to see it on the page.`);
} else if (command === 'remove') {
  if (!name) fail('Give the name of the tool to remove.');
  const index = findTool(tools, name);
  if (index < 0) fail(`${name} is not followed. The tools: ${tools.map((t) => t.id).join(', ')}.`);
  const removed = tools[index];
  await removeTools(tools, [removed]);
  console.log(`${removed.name} removed. Run node build.mjs to update the page.`);
} else if (command === 'restore') {
  const removed = await removedTools();
  const tool = removed[findTool(removed, name ?? '')];
  if (!tool) fail(removed.length ? `Give a removed tool: ${removed.map((t) => t.id).join(', ')}.` : 'No tool is removed.');
  await restoreTool(tools, tool).catch((error) => fail(error.message));
  console.log(`${tool.name} restored. Run node build.mjs to see it on the page.`);
} else if (command === 'forget') {
  const removed = await removedTools();
  const tool = removed[findTool(removed, name ?? '')];
  if (!tool) fail('Give a removed tool: node tools.mjs list shows them.');
  if (!await forgetTool(tool.id)) fail(`${tool.name} is a tool of tools.json: it can always be restored.`);
  console.log(`${tool.name} forgotten.`);
} else {
  console.log(HELP);
  if (command && command !== 'help') process.exitCode = 1;
}
