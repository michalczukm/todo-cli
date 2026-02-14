#!/bin/zsh

CLI_DIR="$HOME/.todoist-cli"
EXPORT_LINE="export PATH=\"$CLI_DIR:\$PATH\""

# Copy the binary to ~/.todoist-cli
mkdir -p "$CLI_DIR"
cp "./dist/todo" "$CLI_DIR/todo"
echo "Copied todo binary to $CLI_DIR"

# Add to PATH in .zshrc if not already there
if ! grep -qxF "$EXPORT_LINE" ~/.zshrc; then
  echo "$EXPORT_LINE" >> ~/.zshrc
  echo "Added $CLI_DIR to PATH in ~/.zshrc"
else
  echo "$CLI_DIR already in ~/.zshrc"
fi
