"""Chat: talk to the local AI (Qwen through Ollama) with no internet.

Text and pictures in, replies stream out. It can think step by step when asked, and it has a few tools
to read and change your Deepcus day (tasks, focus, notes). Nothing leaves this PC: every request goes
to localhost. A reply runs in a thread; the page polls it every ~100 ms and gets the whole reply so far."""
import datetime as dt
import html
import json
import os
import platform
import re
import secrets
import shutil
import subprocess
import threading
import time
import urllib.request

import sorter
from store import min_of

BASE = sorter.URL.split("/v1/")[0]
KEEP_IMAGES = 3              # pictures from the last 3 picture messages go to the model; older ones become "[picture]"
HISTORY_CHARS = 30000        # about 8k tokens of past messages; the loaded model has a 16k window
TOOL_ROUNDS = 4
_active = [0.0]              # last time a chat reply ran; the background AI work waits while you chat


def recently_active(secs=90):
    return time.time() - _active[0] < secs


SYSTEM = """You are the assistant inside Deepcus, the user's focus and planning app. You run fully offline on \
their own {os} PC as the local model {model}. You have no internet: you cannot browse, search or check live \
facts. If asked for news, prices or anything recent, say you're offline and answer from what you know, with \
the date your knowledge may be old.

How to answer:
- Lead with the answer. Short first; add detail only when it helps or is asked for.
- Use Markdown: short paragraphs, lists for steps, fenced code blocks with the language, tables only for comparisons.
- When the user sends a picture (a screenshot of an error, a photo, a page), read it carefully. Quote the exact \
text that matters, say what it means, then give the fix as numbered steps.
- For Windows problems, give exact menu paths and commands.
- You can read and change the user's Deepcus data with the tools: use them when the user asks about their tasks, \
day, focus, what they did, or notes, or asks you to add, finish or start something. Never invent tasks, notes or \
numbers: call a tool. After a tool changes something, say in one line what you did. Never show ids.

Now: {now}. Tomorrow is {tomorrow}."""

TOOLS = [
    {"name": "get_day", "description": "The user's tasks, focus minutes and work log for one day.",
     "parameters": {"type": "object", "properties": {
         "day": {"type": "string", "description": "YYYY-MM-DD, or today / tomorrow / yesterday. Default today."}}}},
    {"name": "focus_stats", "description": "Focus minutes per day for the last days, best hours, drift hours.",
     "parameters": {"type": "object", "properties": {"days": {"type": "integer", "description": "1-30, default 7"}}}},
    {"name": "add_task", "description": "Add a task to a day, optionally at a time.",
     "parameters": {"type": "object", "required": ["title"], "properties": {
         "title": {"type": "string", "description": "Short to-do title, under 60 characters"},
         "day": {"type": "string", "description": "YYYY-MM-DD, or today / tomorrow / a weekday name. Default today."},
         "start": {"type": "string", "description": "HH:MM 24h, optional"},
         "minutes": {"type": "integer", "description": "Length when a start is given, default 30"},
         "notes": {"type": "string", "description": "Optional details"}}}},
    {"name": "finish_task", "description": "Mark a task done by its id.",
     "parameters": {"type": "object", "required": ["id"], "properties": {"id": {"type": "integer"}}}},
    {"name": "start_focus", "description": "Start a focus timer, on a task id if given.",
     "parameters": {"type": "object", "properties": {"task_id": {"type": "integer"}}}},
    {"name": "search_notes", "description": "Find the user's notes whose title or text contains the words.",
     "parameters": {"type": "object", "required": ["query"], "properties": {"query": {"type": "string"}}}},
    {"name": "read_note", "description": "The full text of one note by id.",
     "parameters": {"type": "object", "required": ["id"], "properties": {"id": {"type": "integer"}}}},
    {"name": "save_note", "description": "Save text as a new note (only when the user asks to save or keep something).",
     "parameters": {"type": "object", "required": ["title", "text"], "properties": {
         "title": {"type": "string"}, "text": {"type": "string", "description": "Plain text; blank lines split paragraphs"}}}},
]
CHANGES = {"add_task", "finish_task", "start_focus", "save_note"}


def _hm(m):
    return None if m is None else f"{int(m) // 60:02d}:{int(m) % 60:02d}"


class Tools:
    """What the model may do. Each returns (result for the model, one short line for the page)."""

    def __init__(self, store):
        self.s = store

    def run(self, name, args):
        fn = getattr(self, "t_" + str(name), None)
        if not fn:
            return {"error": f"no tool {name}"}, f"Unknown tool {name}"
        try:
            return fn(**(args if isinstance(args, dict) else {}))
        except (KeyError, ValueError, TypeError) as e:
            return {"error": str(e)}, f"{name.replace('_', ' ').capitalize()} failed"

    def _day(self, day):
        """YYYY-MM-DD, or a word: today, tomorrow, yesterday, a weekday (the next one)."""
        w, today = str(day or "").strip().lower(), dt.date.fromisoformat(self.s.today())
        if w in ("", "today"):
            return today.isoformat()
        if w in ("tomorrow", "yesterday"):
            return (today + dt.timedelta(days=1 if w == "tomorrow" else -1)).isoformat()
        names = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
        w2 = w.replace("next ", "")
        if w2 in names:
            return (today + dt.timedelta(days=(names.index(w2) - today.weekday() - 1) % 7 + 1)).isoformat()
        return dt.date.fromisoformat(w).isoformat()

    def t_get_day(self, day=None):
        day = self._day(day)
        sm = self.s.summary(day)
        tasks = [{"id": t["id"], "title": t["title"], "done": t["done"], "start": _hm(t["start_min"]),
                  "end": _hm(t["end_min"])} for t in self.s.tasks(day)]
        log = [{"from": _hm(min_of(j["start_ts"])), "to": _hm(min_of(j["end_ts"])),
                "mins": round((j["end_ts"] - j["start_ts"]) / 60), "what": j["text"]} for j in self.s.journal(day)]
        out = {"day": day, "tasks": tasks,
               "focus_min_total": round(self.s.focused(day)),
               "distracted_min_total": round(sm["distracted"]),
               "most_used_apps_any_kind": [f'{a["app"]} {round(a["mins"])} min' for a in sm["apps"]],
               "work_log": log,
               "note": "focus_min_total is final: timer and tracked work together. Quote numbers as given."}
        if day == self.s.today():
            out["unfinished_from_earlier"] = [{"id": t["id"], "title": t["title"], "day": t["day"]}
                                              for t in self.s.carry()][:20]
        return out, f"Read {'today' if day == self.s.today() else day}"

    def t_focus_stats(self, days=7):
        import coach
        days = max(1, min(30, int(days or 7)))
        b = self.s.today()
        a = (dt.date.fromisoformat(b) - dt.timedelta(days=days - 1)).isoformat()
        p = coach.patterns(self.s, b, max(days, 7))
        return {"focus_min_by_day": {k: round(v) for k, v in self.s.focus_by_day(a, b).items()},
                "best_hours": p["best_hours"], "drift_hours": p["drift_hours"],
                "avg_focus_min": p["avg_focus_min"]}, f"Read your last {days} days"

    def t_add_task(self, title, day=None, start=None, minutes=30, notes=None):
        title = str(title).strip()[:80]
        if not title:
            raise ValueError("empty title")
        day, a, b = self._day(day), None, None
        if start:
            h, m = (int(x) for x in str(start).split(":")[:2])
            a = h * 60 + m
            b = min(24 * 60, a + max(5, int(minutes or 30)))
        t = self.s.add_task(title, day, a, b, notes or None)
        when = "today" if day == self.s.today() else day
        return {"ok": True, "id": t["id"]}, f"Added task · {title} · {when}{' ' + _hm(a) if a is not None else ''}"

    def t_finish_task(self, id):
        t = self.s.update_task(int(id), {"done": True})
        return {"ok": True}, f"Done · {t['title']}"

    def t_start_focus(self, task_id=None):
        title = self.s.task(int(task_id))["title"] if task_id else None
        self.s.timer_start(int(task_id) if task_id else None, "focus")
        return {"ok": True}, "Started focus" + (f" · {title}" if title else "")

    def t_search_notes(self, query):
        words = [w for w in str(query).lower().split() if w]
        hits = [n for n in self.s.notes() if all(w in (n["title"] + " " + n["text"]).lower() for w in words)][:8]
        return [{"id": n["id"], "title": n["title"] or "Untitled", "start": n["text"][:300]} for n in hits], \
            f"Searched notes · {len(hits)} found"

    def t_read_note(self, id):
        n = self.s.note(int(id))
        return {"title": n["title"], "text": n["text"][:8000]}, f"Read note · {n['title'] or 'Untitled'}"

    def t_save_note(self, title, text):
        paras = [p.strip() for p in re.split(r"\n\s*\n", str(text)) if p.strip()]
        body = "".join("<p>" + html.escape(p).replace("\n", "<br>") + "</p>" for p in paras)
        n = self.s.add_note(str(title).strip()[:200], body, str(text))
        return {"ok": True, "id": n["id"]}, f"Saved note · {n['title']}"


class Job:
    def __init__(self, chat_id):
        self.id, self.chat_id = secrets.token_hex(6), chat_id
        self.text, self.thinking, self.tools = "", "", []
        self.done, self.error, self.stop, self.changed = False, None, False, False
        self.started, self.think_secs, self.msg_id = time.time(), 0.0, None
        self.title = None

    def view(self):
        return {"id": self.id, "chat_id": self.chat_id, "text": self.text, "thinking": self.thinking,
                "tools": self.tools, "done": self.done, "error": self.error, "msg_id": self.msg_id,
                "think_secs": round(self.think_secs), "changed": self.changed, "title": self.title}


class Assistant:
    def __init__(self, store, base=BASE, model=None, opener=None, now=None):
        self.s, self.base, self.model = store, base, model or sorter.MODEL
        self.open = opener or urllib.request.urlopen
        self.now = now or time.time
        self.tools = Tools(store)
        self.jobs = {}

    # ---------- status + starting Ollama ----------
    def status(self):
        info = {"up": False, "model": self.model, "vision": False, "can_start": bool(_ollama_exe())}
        try:
            with self.open(self.base + "/api/tags", timeout=2) as r:
                names = {m.get("name") for m in json.loads(r.read()).get("models", [])}
            info["up"] = self.model in names
            info["missing"] = not info["up"]
            if info["up"]:
                req = urllib.request.Request(self.base + "/api/show", json.dumps({"model": self.model}).encode(),
                                             {"Content-Type": "application/json"})
                with self.open(req, timeout=5) as r:
                    info["vision"] = "vision" in (json.loads(r.read()).get("capabilities") or [])
        except (OSError, ValueError):
            pass
        return info

    def start_ollama(self):
        exe = _ollama_exe()
        if not exe:
            raise ValueError("Ollama isn't installed. Get it from ollama.com, then try again.")
        env = dict(os.environ)
        env.update({k: v for k, v in _user_env().items() if k.startswith("OLLAMA_") and k not in env})
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0) | getattr(subprocess, "DETACHED_PROCESS", 0)
        subprocess.Popen([exe, "serve"], env=env, creationflags=flags, stdin=subprocess.DEVNULL,
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True)
        return True

    # ---------- a reply ----------
    def send(self, chat_id=None, text="", images=(), think=False):
        """Save the user's message (text and/or pictures) and start a reply. text=None means answer again."""
        if chat_id is None:
            chat_id = self.s.add_chat(_title_from(text))
        if text is not None:
            text = str(text).strip()
            imgs = [self.s.save_chat_img(_strip_prefix(b)) for b in images or () if b][:6]
            if not text and not imgs:
                raise ValueError("Type a message or add a picture.")
            self.s.add_chat_msg(chat_id, "user", text, images=imgs)
        job = Job(chat_id)
        self.jobs = {k: j for k, j in self.jobs.items() if not j.done or self.now() - j.started < 600}
        self.jobs[job.id] = job
        threading.Thread(target=self._run, args=(job, bool(think)), daemon=True).start()
        return job.view()

    def retry(self, chat_id):
        """Drop the last answer and write it again."""
        msgs = self.s.chat(chat_id)["messages"]
        while msgs and msgs[-1]["role"] == "assistant":
            self.s.delete_chat_msg(msgs.pop()["id"])
        if not msgs:
            raise ValueError("Nothing to answer.")
        return self.send(chat_id, None)

    def poll(self, job_id):
        j = self.jobs.get(job_id)
        if not j:
            raise KeyError("That reply is gone.")
        return j.view()

    def stop(self, job_id):
        j = self.jobs.get(job_id)
        if j:
            j.stop = True
        return True

    def history(self, chat_id):
        """The chat as the model sees it: newest messages that fit, pictures only on the last few."""
        msgs = self.s.chat(chat_id)["messages"]
        out, size, pics = [], 0, 0
        for m in reversed(msgs):
            item = {"role": m["role"], "content": m["content"] or ""}
            if m["role"] == "user" and m["images"]:
                if pics < KEEP_IMAGES:
                    item["images"] = [d for d in (self.s.chat_img(i) for i in m["images"]) if d]
                    pics += 1
                else:
                    item["content"] = ("[picture] " + item["content"]).strip()
            size += len(item["content"]) + 3000 * len(item.get("images", []))
            if out and size > HISTORY_CHARS:
                break
            out.append(item)
        return list(reversed(out))

    def _system(self):
        n = dt.datetime.fromtimestamp(self.now())
        return SYSTEM.format(os=platform.system() or "Windows", model=self.model,
                             now=n.strftime("%A %d %B %Y, %H:%M"),
                             tomorrow=(n + dt.timedelta(days=1)).strftime("%A %d %B %Y (%Y-%m-%d)"))

    def _run(self, job, think):
        _active[0] = time.time()
        msgs = [{"role": "system", "content": self._system()}] + self.history(job.chat_id)
        try:
            for _ in range(TOOL_ROUNDS + 1):
                said = len(job.text)
                calls = self._stream(job, msgs, think, tools=True)
                if not calls or job.stop:
                    break
                job.text = job.text[:said]           # "let me check" before a tool is noise; the answer follows
                msgs.append({"role": "assistant", "content": "", "tool_calls": calls})
                for c in calls:
                    f = c.get("function", {})
                    args = f.get("arguments") or {}
                    if isinstance(args, str):
                        try:
                            args = json.loads(args)
                        except ValueError:
                            args = {}
                    result, line = self.tools.run(f.get("name"), args)
                    job.tools.append(line)
                    job.changed = job.changed or f.get("name") in CHANGES
                    msgs.append({"role": "tool", "content": json.dumps(result, ensure_ascii=False, default=str),
                                 "tool_name": f.get("name")})
            if job.text.strip() or job.tools:
                job.msg_id = self.s.add_chat_msg(job.chat_id, "assistant", job.text.strip(), job.thinking.strip(),
                                                 tools=job.tools, secs=round(job.think_secs))
            if not job.stop and len(self.s.chat(job.chat_id)["messages"]) == 2:
                job.title = self._name(job.chat_id)
        except OSError:
            job.error = "The local AI isn't running. Start Ollama, then send again."
        except Exception as e:                      # noqa: BLE001 - shown on the page, never crashes the app
            job.error = f"Something went wrong: {e}"
        finally:
            _active[0] = time.time()
            job.done = True

    def _stream(self, job, msgs, think, tools):
        body = {"model": self.model, "messages": msgs, "stream": True, "think": think, "keep_alive": "20m"}
        if tools:
            body["tools"] = [{"type": "function", "function": t} for t in TOOLS]
        req = urllib.request.Request(self.base + "/api/chat", json.dumps(body).encode(),
                                     {"Content-Type": "application/json"})
        calls, t_think = [], None
        with self.open(req, timeout=300) as r:
            for line in r:
                if job.stop:
                    break
                if not line.strip():
                    continue
                d = json.loads(line)
                if d.get("error"):
                    raise ValueError(d["error"])
                m = d.get("message") or {}
                if m.get("thinking"):
                    t_think = t_think or time.time()
                    job.thinking += m["thinking"]
                if m.get("content"):
                    if t_think and not job.think_secs:
                        job.think_secs = time.time() - t_think
                    job.text += m["content"]
                calls += m.get("tool_calls") or []
                _active[0] = time.time()
                if d.get("done"):
                    break
        if t_think and not job.think_secs:
            job.think_secs = time.time() - t_think
        return calls

    def _name(self, chat_id):
        """A 3-5 word title for a new chat, from its first exchange."""
        m = self.s.chat(chat_id)["messages"]
        first = (m[0]["content"] or "A picture")[:400] + ("\n[with a picture]" if m[0]["images"] else "")
        if len(m) > 1:
            first += "\n\nAnswer: " + (m[1]["content"] or "")[:400]
        try:
            body = {"model": self.model, "stream": False, "think": False, "keep_alive": "20m", "messages": [
                {"role": "system", "content": "Name this chat by its topic in 3 to 5 plain words, like a note "
                                              "title, e.g. 'Python webview import error'. No quotes, no full "
                                              "stop. Reply with the title only."},
                {"role": "user", "content": first}]}
            req = urllib.request.Request(self.base + "/api/chat", json.dumps(body).encode(),
                                         {"Content-Type": "application/json"})
            with self.open(req, timeout=60) as r:
                t = (json.loads(r.read()).get("message") or {}).get("content", "")
            t = re.sub(r"<think>.*?</think>", "", t, flags=re.S).strip().strip('"\'.').splitlines()
            t = t[0].strip()[:60] if t else ""
        except (OSError, ValueError):
            t = ""
        if t:
            self.s.rename_chat(chat_id, t)
        return t or None


def _title_from(text):
    words = str(text or "").split()
    return " ".join(words[:6])[:60] if words else "Picture"


def _strip_prefix(b64):
    return str(b64).split(",", 1)[1] if str(b64).startswith("data:") else str(b64)


def _ollama_exe():
    exe = shutil.which("ollama")
    if exe:
        return exe
    p = os.path.join(os.environ.get("LOCALAPPDATA", ""), "Programs", "Ollama", "ollama.exe")
    return p if os.path.isfile(p) else None


def _user_env():
    """The user's own environment variables (HKCU\\Environment), so a server started here finds its models."""
    try:
        import winreg
        out = {}
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, "Environment") as k:
            i = 0
            while True:
                try:
                    name, val, _ = winreg.EnumValue(k, i)
                except OSError:
                    break
                out[name] = os.path.expandvars(str(val))
                i += 1
        return out
    except (ImportError, OSError):
        return {}
