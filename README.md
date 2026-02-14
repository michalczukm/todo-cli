# todoist-poc

CLI that takes a TODO string, uses Claude Haiku to split it into a title and description, suggests the best-matching Todoist project, and creates the task in your Inbox.

The suggested project is appended as a `#project-name` tag in the task description — the task itself always lands in Inbox.

## Setup

1. Install [Bun](https://bun.sh)

2. Install dependencies:
   ```
   bun install
   ```

3. Create a `.env` file (see `.env.example`):
   ```
   TODOIST_API_TOKEN=your_todoist_api_token
   ANTHROPIC_API_KEY=your_anthropic_api_key
   ```
   - Todoist token: [Settings > Integrations > Developer](https://todoist.com/app/settings/integrations/developer)
   - Anthropic key: [console.anthropic.com](https://console.anthropic.com/)

## Usage

### Dev

```sh
bun run index.ts "Buy groceries and plan meals for the week, check what's in the fridge first"
```

### Convenient 😊

Build is for macOS, just change the `--target` flag if needed.
⚠️ Only zsh supported in `shell` script.

```sh
bun run build # Creates a `todo` executable in "dist"
bun run shell # Copies executable to ~/.todoist-cli and sets the $PATH in .zshrc
```

Projects are fetched from your Todoist account and cached at `~/.todo-cli/projects.json` for 24 hours.
