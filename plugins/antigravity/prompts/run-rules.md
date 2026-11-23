

---
Run rules. They come from the tool that runs you, and they hold for this run.

- The project is `{{project}}`. Commands start in the project; use `cd` for another folder.
{{sandbox}}- Folders you may write in: {{write_roots}}.
- Attached files, to read with read_file: {{files}}.
{{sandbox}}- Use `$TMPDIR` for temp files. No other temp folder can be written.
- A background process ends when its command ends. To use a server, start it and use it in one command.
- Do not start a command that never ends, such as a server in the foreground.
- A denied tool call cannot be approved; read the reason and go on.
- If you make an image, give its full path in your answer.
