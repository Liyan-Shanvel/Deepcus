# Changelog

All notable changes to the app (Focus since 1.10.0, Deepcus before, Nook before 1.3.0). Newest first.

## 1.14.0
- **The AI now tells work from distraction page by page.** It reads the title of what you have open, not just the app name. A video that teaches you something for your work counts as focus; a movie recap counts as distracted. It runs on your PC and nothing leaves it. It knows your work from your goals, your tasks, and one line you can write in Settings.
- **See what is inside Focus, Distracted and Other.** Click one in the tracked panel to open the list. Something wrong? Hover it and pick the right one. It's remembered, the last week is put right, and the AI learns from it.
- Folders, screenshots and new tabs opened in the middle of something count as part of it, so "Other" is small.
- **Habits are easy to change.** The dots on a habit (or a right-click) give you Edit, Pause, history and Delete. Drag a habit to move it up or down.
- **Past chats.** The clock button (or Ctrl H) in the chat lists your old chats, to open or delete. Your own messages have Copy too.

## 1.13.0
- **The Ask button is now the full living creature.** The whole spiky body moves: it breathes, its spikes sway, and its eyes look around and blink. It thinks while the AI writes, is happy when the answer lands, and jumps when you click it. It's drawn live as code, so it stays sharp at any size.

## 1.12.0
- **Today is now Focus**, and it shows any day, not just today. A week strip sits above your list: each day with a small bar for how much you focused. Click a day, use the arrows for other weeks, or press ← and → to step a day.
- **Past days read back:** what you got done, how long you focused, and what you worked on. A task you didn't finish has its own "Move to today" button, one at a time, so no pile builds up.
- **Plan tomorrow by typing.** Pick tomorrow (or any day ahead) and type the tasks. The "Plan tomorrow" button is gone.

## 1.11.0
- **Habits on the taskbar.** A ring split into one part per habit due today; each part fills as you tick it. Click it to see today's habits and tick them right there.
- The logo in the bottom-right is alive: its eyes follow your mouse, it blinks, and it looks around while the AI writes a reply.

## 1.10.0
- The app is now called **Focus**, with a new logo. The "deepcus." word at the top is gone.
- Chat is now a small pop-up: click the logo in the bottom-right corner (or Ctrl J). It opens on today: the day's review once it is written, otherwise focus so far, tasks, the biggest leak and what's next. Ask anything below it.
- No more "From yesterday" pile on Today. Unfinished tasks stay on their own day.
- Today is calmer: the help line and the review are gone from the list.
- Calendar: Today, back, next and the date now sit right above the calendar.

## 1.9.0 (2026-12-08)

- **Notes moved out of Deepcus.** The Notes tab is gone; notes now live in a separate Notepad app. Your old notes stay in the Deepcus database and were copied to Notepad.
- The Chat assistant no longer searches or saves notes.

## 1.8.1 (2026-12-07)

- You can hide the Claude usage rings on the taskbar bar: set `"claude": false` in `bar_settings.json`. The bar then shows only Focus, at the left edge.

## 1.8.0 (2026-12-04)

A new **Chat** tab: your own assistant that runs on this PC with the local Qwen model. It works with no internet, and nothing you type or paste leaves your computer.

- **Ask anything.** Replies stream in as they are written, with clean formatting: steps, tables, and code blocks with a Copy button.
- **Send pictures.** Paste a screenshot (Ctrl V), drop it in, or use the clip button, up to 4 per message. Ask what an error means and get the fix step by step.
- **Think mode.** Turn on Think for hard problems: it reasons first (you can open what it thought), then answers.
- **It knows your day.** It can read your tasks, focus time, work log and notes, and it can add tasks (even "tomorrow at 10"), mark them done, start a focus timer or save something as a note. A small line shows each thing it did.
- Chats are kept on the left and named for you. Stop a reply with Esc, retry an answer, delete a chat with two clicks. Ctrl N starts a new one.
- If the local AI is off, Chat says so and a **Start it** button starts it for you.
- While you chat, the background work log waits, so answers come faster.

## 1.7.0 (2026-12-04)

Deepcus now has a coach. It runs on the free Qwen model on your own PC (Ollama), so nothing leaves your computer. If Ollama is off, the nudges still work and the rest waits.

- **Caught when you drift.** If distracting sites take over for 3 minutes in the middle of work, the taskbar bar asks "Back?" with what you were doing. One click takes you back to that window, or starts focus on your task. It asks again every 15 minutes while the drift goes on, never more.
- **Told when to rest.** After 90 minutes of work with no real break, the bar says "Break?". One click starts a short break.
- **The day writes itself.** Each stretch of work gets a short line like "Job hunt: applied to SigNoz". It shows in Calendar's "What happened" and under "What you did". Work matched to a task also counts toward that task's goal, no timer needed.
- **Evening review.** After 9 PM, three lines: what went well, where time leaked, one change for tomorrow, based on your own patterns (your best hours, when you usually drift). It shows on Today, and on the next morning too.
- **Plan tomorrow.** One button on Today moves open tasks to tomorrow and times them: hardest work in your best hours, around your meetings. Undo puts everything back.
- Settings: turn nudges on or off, choose the nudge sound, and see whether the local AI is on.

## 1.6.0 (2026-12-04)

- **Work counts as focus, timer or not.** When Deepcus sees you working (code, docs, email, job sites, AI tools) for 10 minutes or more in a row, that time now counts toward your focus goal, Progress and goals. Short breaks of up to 2 minutes don't break a stretch, but they don't count either. Time the timer already counted is never counted twice.
- **Smarter sorting with free local AI.** Sites and apps Deepcus doesn't know are sorted by a Qwen model running on your own PC (Ollama), so nothing leaves your computer. If Ollama isn't running, it just waits. Your own rules in Settings always win.
- ChatGPT, Gemini, Grok, Perplexity, GitHub, LinkedIn, Cursor, Figma and Deepcus now count as work, and the last week's time for them is fixed too.

## 1.5.2 (2026-12-04)

- **The pop-up waits until you finish selecting**, like Notion. Let go of the mouse and it glides in; click away and it fades out.
- **A cleaner look:** frosted glass card, softer shadow, smooth Apple-style animation. The `/` menu and other menus now open with the same soft motion.

## 1.5.1 (2026-12-04)

- **Smaller pop-up over selected text.** A neat card instead of a long bar: Turn into on top, two rows of formats (colour, bold, italic, underline, clear formatting, link, strike, code, smaller, bigger), and Fix spacing at the bottom. `Ctrl+\` clears formatting.

## 1.5.0 (2026-12-04)

- **Notes now work like Notion.** Type `/` for a menu of blocks: headings, to-do list, bullets, numbers, toggle list, quote, callout, code and divider.
- **Highlight text and a bar pops up:** turn into, fix spacing, bold, italic, underline, strike, inline code, link, colour, bigger and smaller text.
- **Move blocks around.** Hover a line to see `+` (add a block) and `⋮⋮` (drag to move it, click for a menu: turn into, colour, duplicate, move, copy, delete).
- **Markdown as you type:** `#` `##` `###`, `-`, `1.`, `[]`, `>` toggle, `"` quote, three backticks for code, `---` divider, plus `**bold**`, `*italic*`, `` `code` `` and `~strike~`.
- **Code blocks you can copy.** Paste from the terminal or an email draft and it keeps its spacing, in its own box with a Copy button.
- **Fix spacing** (`Ctrl+Alt+M`): tidies text copied from a terminal: double spaces, odd indents, lines cut mid-sentence. Uses AI (OpenRouter) when a key is set, else a built-in clean-up.
- **Page options** (`⋯` top right): Default, Serif or Mono font, small text, full width, and a list of every keyboard shortcut (`Ctrl+Shift+/`).
- **Notion's shortcuts:** `Ctrl+Alt+0` to `9` turn a block into text, headings, lists, toggle, code or quote; `Ctrl+E` inline code; `Ctrl+Shift+S` strike; `Ctrl+Shift+H` colour; `Ctrl+D` duplicate; `Ctrl+Shift+↑/↓` move; `Ctrl+Enter` tick a to-do or open a toggle; `Ctrl+Shift+.` / `,` text size.

## 1.4.1 (2026-11-17)

- **New look: the Deepcus logo is now "steps".** Warm ember blocks stacking up, one for each focus session. You see it on the taskbar, the Start menu, the tray and the sign-in screen.

## 1.4.0 (2026-11-17)

- **New: Notes tab.** A quick place for links, call prep and anything you want to keep. Search, pin, and it saves as you type. Type `#` for a heading, `-` for a list, `[]` for a checkbox. Paste a link and it becomes a card with the page's title; click it to open.
- **Fixed for good: "Deepcus is not responding".** Opening the window from the taskbar bar or the tray could freeze it forever. The window is now brought forward the safe way. As a backup, the taskbar bar now restarts Deepcus by itself if the window ever stops answering for a minute.

## 1.3.4 (2026-11-16)

- **Fixed for good: white or grey boxes in the taskbar bar.** The bar used to guess the taskbar's colour and hide everything of that colour; a wrong guess showed boxes. Now every pixel of the bar carries its own see-through amount, so there is nothing to guess. It looks right on any taskbar colour, light or dark, after updates and Windows changes.

## 1.3.3 (2026-11-15)

- **Fixed: grey boxes in the taskbar bar after an update.** The bar now checks the taskbar colour every few seconds and corrects itself, so its items stay see-through.
- Old update files are cleaned up, freeing about 30 MB per past update.

## 1.3.2 (2026-11-14)

- **Calendar moves like Google Calendar.** A Today button, then back and next arrows, then the date. The arrows step a day, a week or a month, so planning any day ahead is a few clicks. The view switch now reads Day, Week, Month.

## 1.3.1 (2026-11-14)

- A cleaner name in the top bar: **deepcus.** with an ember full stop. The ring icon stays as the app's icon on your taskbar and desktop.

## 1.3.0 (2026-11-14)

- **Nook is now Deepcus.** New name, new logo: the timer rings sinking to one ember point. Your tasks, habits, goals and settings stay exactly where they are. The update swaps the app, the shortcuts and the icon for you.
- For agents: the `nook` command and the `nook` MCP server keep their names, so nothing you set up breaks.

## 1.2.3 (2026-11-14)

- **Tasks have a description.** Keep the title short and put the detail under it: what to do, which file, the steps. Right-click a task and pick Description. A small lines mark shows on tasks that have one; click it to open or close. It saves when you click away. In Calendar, point at a task to read it.
- **Agents write short titles.** Claude, bots and the `nook` command can read and write the description, and a title over 60 characters is refused with a note to put the detail in the description. Your own typing has no limit.

## 1.2.2 (2026-11-13)

- **Fixed: the Claude rings stopped updating.** After the PC slept or the screen changed, the bar checked your Claude usage several times over, got told "too many requests", and the reading froze. It now checks once, and if Claude is busy it says "Busy, retrying" instead of looking stuck.
- **New `nook` command** for bots and agents that can run commands: `py nook.py add_task title="Gym" start=18:00`. It uses the running app, never the database.

## 1.2.1 (2026-11-12)

- **The taskbar bar no longer goes blank.** It now runs on its own, apart from the Nook window, so the Claude rings and the timer keep working even if the window freezes or restarts. If the bar ever stops, Nook starts it again within seconds.
- **The bar shows up faster** after you turn on the PC, because it no longer waits for the window to load.
- If the Nook window ever freezes, Nook now writes down what was stuck in `hang.log` in its data folder, so the cause can be fixed for good.

- **Work with an AI helper.** Claude (through MCP) or your own bot can now read your day and add, move, finish or delete tasks, tick habits, log goals and start a focus session. It only listens on your own PC and needs a secret key that Nook keeps in its data folder. See "Use Nook with Claude" in the README.

## 1.2.0 (2026-11-12)

- **Vision Board**: a new tab for pictures and words of what you are working for. Add by button, drag or Ctrl+V. Link a card to a goal. Press Show for a slow slideshow. Pictures stay on your PC.
- **Goals count themselves.** Pick what moves a goal: all focus time, focus on some tasks, ticked tasks, calendar events with a word, sales calls from Fathom (a no-show does not count), a number that moves (like weight), a list of steps, or just add it yourself.
- Goals: a + button on each goal, weekly or monthly goals that start over, "on track / behind / ahead", a page for each goal with the last 12 weeks, and pause, done and archive.
- **Calendar**: right-click a task for Start, Done, Rename, Move to tomorrow, Move to a date, Duplicate, Remove time and Delete. Right-click a Google event to hide it in Nook. The month view can add tasks.
- No more popups: delete is the x, then the small word Delete. The update notice is one thin line at the bottom.
- The underline when you point at a goal or habit is gone.

## 1.1.5 (2026-11-12)

- Fixed: "Restart now" did not update. The installer saw Nook still closing and gave up.
- Updates are found 5 seconds after Nook opens, then every hour.
- Delete and sign-out now ask in Nook's own popup instead of the browser box.

## 1.1.4 (2026-11-12)

- First public release.
- When an update is ready, Nook asks in a small popup: Later or Restart now.

## 1.1.3 (2026-11-12)

- Google sign-in now uses Nook's own Google app.
- Privacy policy added (PRIVACY.md).

## 1.1.2 (2026-11-12)

- Your own sounds: put any `.wav` file in `%LOCALAPPDATA%\FocusOS\sounds` and it shows up in Settings → Sounds. They stay on your PC.

## 1.1.1 (2026-11-12)

- New name: **Nook**, Focus & Productivity Tool (was FocusOS). Existing installs upgrade in place and keep all data.
- Now free for personal and noncommercial use under the PolyForm Noncommercial License 1.0.0.

## 1.1.0 (2026-11-12)

- Change the focus time by scrolling on the ring, or click the time and type it.
- Each task can have its own focus length.
- "Focusing on" box: type any name, or pick from matching tasks.
- 11 soft notification sounds, with a picker for each moment.
- Sign in with any Google account, or use Nook without one.
- Nook now updates itself from GitHub Releases.

## 1.0.0 (2026-11-11)

- First Windows app: Today, Calendar, Habits, Goals, Progress, taskbar timer, tray icon, per-user installer.
