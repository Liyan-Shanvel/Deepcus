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


def chat(system, user, timeout=120, temperature=0.0):
    """One reply from the local model. Raises OSError if it can't be reached."""
    body = {"model": MODEL, "temperature": temperature, "reasoning_effort": "none",
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}]}
    req = urllib.request.Request(URL, json.dumps(body).encode(), {"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        text = json.loads(r.read())["choices"][0]["message"]["content"] or ""
    return re.sub(r"<think>.*?</think>", "", text, flags=re.S).strip()


def chat_json(system, user, timeout=120, temperature=0.0):
    """The first JSON object in the model's reply, or {}."""
    m = re.search(r"\{.*\}", chat(system, user, timeout, temperature), re.S)
    if not m:
        return {}
    try:
        out = json.loads(m.group(0))
    except ValueError:
        return {}
    return out if isinstance(out, dict) else {}


def up(timeout=2):
    """True when the local model server answers."""
    try:
        with urllib.request.urlopen(URL.split("/v1/")[0] + "/api/tags", timeout=timeout) as r:
            return any(m.get("name") == MODEL or m.get("model") == MODEL for m in json.loads(r.read()).get("models", []))
    except (OSError, ValueError):
        return False


def ask(names, timeout=120):
    """{name: category} for the names the model answered. Raises OSError if the model can't be reached."""
    if not names:
        return {}
    return parse(chat(SYSTEM, json.dumps({"items": names}, ensure_ascii=False), timeout), names)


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
