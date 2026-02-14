import meow from "meow";
import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const TODOIST_API_BASE = "https://api.todoist.com/api/v1";
const CACHE_DIR = join(homedir(), ".todoist-cli");
const CACHE_FILE = join(CACHE_DIR, "projects.json");
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

interface Project {
  id: string;
  name: string;
}

interface ProjectCache {
  fetchedAt: string;
  projects: Project[];
}

interface TodoClassification {
  title: string;
  description: string;
  project: string;
}

const cli = meow(
  `
  Usage
    $ bun run index.ts "<todo text>"

  Examples
    $ bun run index.ts "Buy groceries and plan meals for the week"
    $ bun run index.ts "Review PR for auth service, check the new middleware"

  Environment
    TODOIST_API_TOKEN  Your Todoist API token (in .env)
    ANTHROPIC_API_KEY  Your Anthropic API key (in .env)
`,
  {
    importMeta: import.meta,
  }
);

function getConfig() {
  const todoistToken = process.env.TODOIST_API_TOKEN;
  const anthropicKey = process.env.ANTHROPIC_API_KEY;

  if (!todoistToken) {
    console.error("Missing TODOIST_API_TOKEN in .env");
    process.exit(1);
  }
  if (!anthropicKey) {
    console.error("Missing ANTHROPIC_API_KEY in .env");
    process.exit(1);
  }

  return { todoistToken, anthropicKey };
}

async function todoistFetch(path: string, token: string, init?: RequestInit) {
  const url = `${TODOIST_API_BASE}${path}`;
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...init?.headers,
    },
  });

  if (!res.ok) {
    const body = await res.text();
    console.error(`Todoist API error [${init?.method ?? "GET"} ${url}]`);
    console.error(`  Status: ${res.status} ${res.statusText}`);
    console.error(`  Response: ${body}`);
    process.exit(1);
  }

  return res.json();
}

async function fetchProjectsFromApi(token: string): Promise<Project[]> {
  const data = await todoistFetch("/projects", token);
  return data.results.map((p: any) => ({ id: p.id, name: p.name }));
}

async function getProjects(token: string): Promise<Project[]> {
  try {
    const cacheFile = Bun.file(CACHE_FILE);
    if (await cacheFile.exists()) {
      const cache: ProjectCache = await cacheFile.json();
      const age = Date.now() - new Date(cache.fetchedAt).getTime();
      if (age < CACHE_TTL_MS) {
        return cache.projects;
      }
    }
  } catch {
    // Cache miss or corrupt — fetch fresh
  }

  const projects = await fetchProjectsFromApi(token);
  await mkdir(CACHE_DIR, { recursive: true });
  const cache: ProjectCache = {
    fetchedAt: new Date().toISOString(),
    projects,
  };
  await Bun.write(CACHE_FILE, JSON.stringify(cache, null, 2));
  return projects;
}

async function classifyTodo(
  todo: string,
  projects: Project[],
  apiKey: string
): Promise<TodoClassification> {
  const projectNames = projects.map((p) => p.name).join(", ");
  const url = "https://api.anthropic.com/v1/messages";

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 300,
      messages: [
        {
          role: "user",
          content: todo,
        },
      ],
      "output_config": {
        "format": {
          "type": "json_schema",
          "schema": {
            "type": "object",
            "properties": {
              "title": { "type": "string" },
              "description": { "type": "string" },
              "project": { "type": "string" },
            },
            "required": ["name", "email", "plan_interest", "demo_requested"],
            "additionalProperties": false
          }
        },
      },
      system: `You are a task classifier. Given a TODO entry, you must:
1. Create a concise title (max ~10 words)
2. If the input has more detail beyond the title, put it in description. Otherwise leave description empty.
3. Pick the single best-matching project from this list: ${projectNames}`,
      })
  })

  if (!res.ok) {
    const body = await res.text();
    console.error(`Anthropic API error [POST ${url}]`);
    console.error(`  Status: ${res.status} ${res.statusText}`);
    console.error(`  Response: ${body}`);
    process.exit(1);
  }

  const data = await res.json();
  if (!data.content?.[0]?.text) {
    console.error("Unexpected Anthropic API response:", JSON.stringify(data, null, 2));
    process.exit(1);
  }
  const text = data.content[0].text;
  try {
    return JSON.parse(text);
  } catch {
    console.error(`Failed to parse LLM response as JSON:\n${text}`);
    process.exit(1);
  }
}

async function createTask(
  title: string,
  description: string,
  token: string
): Promise<void> {
  const body: Record<string, string> = { content: title };
  if (description) {
    body.description = description;
  }

  const task = await todoistFetch("/tasks", token, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  console.log(`Task created: "${task.content}"\n🔗 https://app.todoist.com/app/task/${task.id} | id: ${task.id})`);
}

async function main() {
  const todo = cli.input.at(0);
  if (!todo) {
    cli.showHelp(1);
    return
  }

  const config = getConfig();
  const projects = await getProjects(config.todoistToken);
  const classification = await classifyTodo(todo, projects, config.anthropicKey);

  let description = classification.description || "";
  const projectTag = `#${classification.project}`;
  description = description ? `${description}\n\n${projectTag}` : projectTag;

  console.log(`> Title: ${classification.title}`);
  console.log(`> Description: ${description}`);
  console.log(`> Suggested project: ${classification.project}`);
  console.log("---");

  await createTask(classification.title, description, config.todoistToken);
}

try {
  await main()
} catch (err) {
  console.error("Unexpected error:", err);
  process.exit(1);
}
