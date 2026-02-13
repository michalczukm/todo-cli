import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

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

async function fetchProjectsFromApi(token: string): Promise<Project[]> {
  const res = await fetch("https://api.todoist.com/rest/v2/projects", {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!res.ok) {
    console.error(`Todoist API error: ${res.status} ${res.statusText}`);
    process.exit(1);
  }

  const data = await res.json();
  return data.map((p: any) => ({ id: p.id, name: p.name }));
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

  const res = await fetch("https://api.anthropic.com/v1/messages", {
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
      system: `You are a task classifier. Given a TODO entry, you must:
1. Create a concise title (max ~10 words)
2. If the input has more detail beyond the title, put it in description. Otherwise leave description empty.
3. Pick the single best-matching project from this list: ${projectNames}

Respond ONLY with JSON, no markdown fences:
{"title": "...", "description": "...", "project": "..."}`,
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    console.error(`Anthropic API error: ${res.status} ${body}`);
    process.exit(1);
  }

  const data = await res.json();
  if (!data.content?.[0]?.text) {
    console.error("Unexpected Anthropic API response:", JSON.stringify(data));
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

  const res = await fetch("https://api.todoist.com/rest/v2/tasks", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text();
    console.error(`Todoist API error: ${res.status} ${text}`);
    process.exit(1);
  }

  const task = await res.json();
  console.log(`Task created: "${task.content}" (id: ${task.id})`);
}

async function main() {
  const todo = process.argv[2];
  if (!todo) {
    console.error('Usage: bun run index.ts "<todo text>"');
    process.exit(1);
  }

  const config = getConfig();
  const projects = await getProjects(config.todoistToken);
  const classification = await classifyTodo(todo, projects, config.anthropicKey);

  let description = classification.description || "";
  const projectTag = `#${classification.project}`;
  description = description ? `${description}\n\n${projectTag}` : projectTag;

  console.log(`Title: ${classification.title}`);
  console.log(`Description: ${description}`);
  console.log(`Suggested project: ${classification.project}`);
  console.log("---");

  await createTask(classification.title, description, config.todoistToken);
}

main().catch((err) => {
  console.error("Unexpected error:", err);
  process.exit(1);
});
