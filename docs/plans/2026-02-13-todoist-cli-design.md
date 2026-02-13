# Todoist CLI POC - Design

## Overview
Single-file Bun CLI (`index.ts`) that takes a TODO string, uses Claude Haiku to split it into title/description and suggest a project, then creates the task in Todoist Inbox.

## CLI Interface
```
bun run index.ts "Buy groceries and plan meals for the week, check what's in the fridge first"
```

## Flow
1. Read `.env` for `TODOIST_API_TOKEN` and `ANTHROPIC_API_KEY`
2. Get projects list (from cache at `~/.todoist-cli/projects.json` or fetch from Todoist API if cache is >1 day old)
3. Call Anthropic Messages API (claude-haiku) with the TODO text + project names list
4. LLM returns JSON: `{ title, description, project }`
5. Append `#project-name` to end of description
6. POST to Todoist REST API v2 (`/tasks`) — no `project_id`, goes to Inbox
7. Print confirmation to stdout

## Anthropic Call
- `POST https://api.anthropic.com/v1/messages` via raw `fetch`
- Model: `claude-haiku-4-5-20251001`
- System prompt instructs: split input into concise title + optional longer description, pick best project from provided list
- Response format: JSON object

## Cache
- Location: `~/.todoist-cli/projects.json`
- Format: `{ fetchedAt: ISO timestamp, projects: [{ id, name }] }`
- TTL: 24 hours — if `fetchedAt` is older, re-fetch from Todoist API

## Todoist API
- REST v2: `https://api.todoist.com/rest/v2`
- `GET /projects` — fetch all projects (for cache)
- `POST /tasks` — create task with `content` (title) and `description`

## Error Handling
- Missing env vars → exit with clear message
- API failures → print error and exit with non-zero code

## Dependencies
- None beyond Bun built-ins (fetch, file I/O, env)
