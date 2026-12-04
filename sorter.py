"""Sort apps and sites the rules don't know, with a local AI model (Ollama, Qwen by default).

Nothing leaves this PC: the request goes to localhost. Only the app or page name is sent, never times.
Each name is asked once; the answer is saved and the last week's time for it is re-filed.
If Ollama isn't running, nothing happens and it tries again later."""
import json
import os
import re
import urllib.request

URL = os.environ.get("DEEPCUS_LLM_URL", "http://localhost:11434/v1/chat/completions")
MODEL = os.environ.get("DEEPCUS_LLM_MODEL", "qwen3.5:9b")

SYSTEM = (
    "You sort what a person had open on their computer, for a focus tracker. Each item is an app name, "
    "a website name, or a browser tab title.\n"
    "focus = work: coding, writing, docs, sheets, research, reading articles or docs for work, search, email, "
    "sales and outreach tools, CRMs, job search and job posts, applications, interviews, courses, AI assistants, "
    "planning, calendars, meetings, business tools.\n"
    "distracted = entertainment: video and streaming sites, social feeds, memes, games, sports, shopping, "
    "celebrity or general news browsing, adult.\n"
    "other = neutral or can't tell: system screens, settings, file managers, chat apps, a new tab, the desktop.\n"
    "When unsure, answer other.\n"
    'Reply with JSON only: {"items":[{"name":"<exact name>","cat":"focus|distracted|other"}]}'
)


def ask(names, timeout=120):
    """{name: category} for the names the model answered. Raises OSError if the model can't be reached."""
    if not names:
        return {}
    body = {"model": MODEL, "temperature": 0, "reasoning_effort": "none",
            "messages": [{"role": "system", "content": SYSTEM},
                         {"role": "user", "content": json.dumps({"items": names}, ensure_ascii=False)}]}
    req = urllib.request.Request(URL, json.dumps(body).encode(), {"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        text = json.loads(r.read())["choices"][0]["message"]["content"] or ""
    return parse(text, names)


def parse(text, names):
    """Pull the answers out of the model's reply; ignore names we didn't ask about and unknown categories."""
    text = re.sub(r"<think>.*?</think>", "", text, flags=re.S)
    m = re.search(r"\{.*\}", text, re.S)
    if not m:
        return {}
    try:
        items = json.loads(m.group(0)).get("items", [])
    except ValueError:
        return {}
    asked = {n.lower(): n for n in names}
    out = {}
    for it in items if isinstance(items, list) else []:
        if not isinstance(it, dict):
            continue
        name, cat = asked.get(str(it.get("name", "")).strip().lower()), it.get("cat")
        if name and cat in ("focus", "distracted", "other"):
            out[name] = cat
    return out
