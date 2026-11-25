

---
Run rules. They come from the tool that runs you, and they hold for this run.

- The project is `{{project}}`. Commands start in the project; use `cd` for another folder.
- Folders you may write in: {{write_roots}}.
- Attached files, to read with read_file: {{files}}.
- Use `$TMPDIR` for temp files. No other temp folder can be written, unless it is a folder you may write in.
- `.git`, `.codex` and `.aws` at the top of a folder you may write in are read-only when they exist at the start of the run. Do not run `git add` or `git commit`; leave the changes in the files.
- When a command ends, its background processes get SIGTERM. To use a server, start it and use it in one command.
- Do not start a command that never ends, such as a server in the foreground.
- A denied tool call cannot be approved; read the reason and go on.
