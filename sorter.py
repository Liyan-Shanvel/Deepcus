"""Decide if what was open is work or a distraction, with a local AI model (Ollama, Qwen by default).

Nothing leaves this PC: the request goes to localhost. The model sees the app, the page or video title, and
what your work is (your own line from Settings, your goals, your recent tasks). Each page is asked once; the
answer is saved and the last week's time for it is re-filed. If Ollama isn't running, it tries again later."""
import json
import os
import re
import urllib.request

URL = os.environ.get("DEEPCUS_LLM_URL", "http://localhost:11434/v1/chat/completions")
MODEL = os.environ.get("DEEPCUS_LLM_MODEL", "qwen3.5:9b")

SYSTEM = (
    "You sort what one person had open on their computer, for a focus tracker. Each item has an app or website "
    "and the title of the page, video, chat or file.\n"
    "work = it helps their job, business, projects, job search, skills or planning: coding, AI tools and chats, docs, sheets, "
    "research, companies and people they look up, email, sales tools, calendars, courses, language practice, "
    "tutorials and talks about their field.\n"
    "fun = entertainment or drifting: movies, recaps, series, clips, reactions, gaming, music, memes, sports, "
    "celebrity or general news, social feeds, shopping for fun, adult.\n"
    "neutral = only when it is truly neither: personal chat apps, banking and bills, health, "
    "system windows, blank or login pages.\n"
    "Judge by the title, not by the site: a YouTube video that teaches something for their work is work, "
    "any other YouTube video is fun. A page that looks like a document, a dashboard, a project or a tool is work. "
    "Decide; use neutral rarely.\n"
    'Reply with JSON only, one entry per item: {"items":[{"i":1,"is":"work|fun|neutral"}]}'
)
CAT = {"work": "focus", "fun": "distracted", "neutral": "other"}
WORD = {v: k for k, v in CAT.items()}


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


def ask(items, about="", examples=(), timeout=180):
    """items = [(app, title)]. Returns {(app, title): category} for what the model answered.
    Raises OSError if it can't be reached."""
    if not items:
        return {}
    user = ""
    if about:
        user += "About this person:\n" + about + "\n\n"
    if examples:
        user += "How they sorted things themselves (follow this):\n" + "\n".join(
            f"- {a} | {t} = {WORD[c]}" for a, t, c in examples) + "\n\n"
    user += "Items:\n" + "\n".join(f"{i}. {a} | {t}" for i, (a, t) in enumerate(items, 1))
    return parse(chat(SYSTEM, user, timeout), items)


def parse(text, items):
    """Pull the answers out of the model's reply; ignore numbers we didn't send and unknown words."""
    text = re.sub(r"<think>.*?</think>", "", text, flags=re.S)
    m = re.search(r"\{.*\}", text, re.S)
    if not m:
        return {}
    try:
        got = json.loads(m.group(0)).get("items", [])
    except ValueError:
        return {}
    out = {}
    for it in got if isinstance(got, list) else []:
        if not isinstance(it, dict) or not str(it.get("i", "")).isdigit():
            continue
        i, cat = int(it["i"]), CAT.get(str(it.get("is", "")).lower())
        if cat and 1 <= i <= len(items):
            out[items[i - 1]] = cat
    return out
