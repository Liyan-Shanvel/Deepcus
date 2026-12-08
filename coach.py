"""Deepcus's coach: brings you back when you drift, says when to rest, writes the work log, the evening
review and tomorrow's plan.

The numbers are worked out here in plain code. The local AI (sorter.chat_json, Qwen on this PC) only turns
them into words or picks an order, so a wrong AI answer can never break a number. Nothing leaves this PC."""
import datetime as dt
import json
import time

import sorter
from store import day_of, min_of

DRIFT_AFTER = 180       # 3 min on distracting sites ...
DRIFT_AGAIN = 900       # ... and again every 15 min while it goes on
WORK_RECENT = 3600      # the window you were working in, if you worked in the last hour
SHOW_FOR = 600          # a nudge goes away by itself after 10 min
REST_AFTER = 90 * 60    # 90 min of work with no real break
REST_AGAIN = 30 * 60
REAL_BREAK = 300        # 5 min away from work apps resets the count
BLOCK_GAP, BLOCK_MIN, BLOCK_SETTLE = 300, 600, 600   # work log: stretches of 10+ min, written 10 min after they end
REVIEW_HOUR, REVIEW_MIN_TRACKED = 21, 30
PLAN_FROM, PLAN_TO, PLAN_STEP, PLAN_GAP, PLAN_MAX = 9 * 60, 22 * 60, 15, 10, 10


# ---------- 1 + 5: nudges ----------
class Nudger:
    """Fed one look every few seconds; says which nudge the taskbar bar should show, if any."""

    def __init__(self):
        self.last_work = None       # (ts, label, hwnd) of the last work window
        self.drift_from = None
        self.run_from = None
        self.last_focus = None
        self.fired = {"drift": -1e18, "rest": -1e18}
        self.active = None

    def dismissed(self):
        """The bar acted on the nudge (you clicked it): drop it, don't ask again straight away."""
        self.active = None

    def step(self, now, cat, label, hwnd, timer, task=None):
        """cat None = you're away (no input) or nothing to read. timer = store.timer_state().
        task = the task to offer if there is no recent work window ({id, title}) or None."""
        on_break = bool(timer.get("running")) and timer.get("mode") != "focus"
        if cat == "focus":
            if self.last_focus is None or now - self.last_focus > REAL_BREAK:
                self.run_from = now
            self.last_focus = now
            self.last_work = (now, label, hwnd)
            self.drift_from = None
        elif cat == "distracted" and not on_break:
            if self.drift_from is None:
                self.drift_from = now
        if cat is None or on_break:
            self.drift_from = None
        if self.last_focus is not None and now - self.last_focus > REAL_BREAK:
            self.run_from = None

        a = self.active
        if a and (now - a["at"] > SHOW_FOR or on_break or cat is None
                  or (a["kind"] == "drift" and cat == "focus")
                  or (a["kind"] == "rest" and (self.last_focus is None or now - self.last_focus >= 120))):
            self.active = a = None
        if a:
            return a

        if self.drift_from is not None and now - self.drift_from >= DRIFT_AFTER and now - self.fired["drift"] >= DRIFT_AGAIN:
            recent = self.last_work if self.last_work and self.last_work[0] >= self.drift_from - WORK_RECENT else None
            self.fired["drift"] = now
            self.active = {"kind": "drift", "at": now, "mins": round((now - self.drift_from) / 60), "site": label,
                           "back": recent[1] if recent else (task or {}).get("title") or "a focus session",
                           "hwnd": recent[2] if recent else None,
                           "task_id": None if recent else (task or {}).get("id")}
        elif (self.run_from is not None and cat == "focus" and now - self.run_from >= REST_AFTER
              and now - self.fired["rest"] >= REST_AGAIN):
            self.fired["rest"] = now
            self.active = {"kind": "rest", "at": now, "mins": round((now - self.run_from) / 60)}
        return self.active


# ---------- patterns: when you work, when you drift ----------
def patterns(store, today, days=14):
    """Average minutes of work and of distraction in each hour of the day, over the last `days` days."""
    a = (dt.date.fromisoformat(today) - dt.timedelta(days=days)).isoformat()
    b = (dt.date.fromisoformat(today) - dt.timedelta(days=1)).isoformat()
    work, drift, seen = [0.0] * 24, [0.0] * 24, set()
    for r in store.track_rows_between(a, b):
        if r["category"] not in ("focus", "distracted"):
            seen.add(r["day"])
            continue
        seen.add(r["day"])
        into = work if r["category"] == "focus" else drift
        t = r["start_ts"]
        while t < r["end_ts"]:
            d = dt.datetime.fromtimestamp(t)
            nxt = min(r["end_ts"], (d.replace(minute=0, second=0, microsecond=0) + dt.timedelta(hours=1)).timestamp())
            into[d.hour] += (nxt - t) / 60
            t = nxt
    n = max(1, len(seen))
    work, drift = [w / n for w in work], [x / n for x in drift]
    best = sorted(h for h in sorted(range(24), key=lambda h: -work[h])[:3] if work[h] >= 5)
    worst = sorted(h for h in sorted(range(24), key=lambda h: -drift[h])[:2] if drift[h] >= 5)
    daily = store.focus_by_day(a, b)
    return {"days": len(seen), "work_by_hour": work, "drift_by_hour": drift, "best_hours": best,
            "drift_hours": worst, "avg_focus_min": round(sum(daily.values()) / n) if seen else 0}


def _hhmm(ts):
    return dt.datetime.fromtimestamp(ts).strftime("%H:%M")


def _hour(h):
    return f"{h % 12 or 12} {'AM' if h < 12 else 'PM'}"


# ---------- 2: the work log ----------
JOURNAL_SYSTEM = (
    "You write one line of a personal work log: what the person worked on in one stretch at the computer, "
    "from the windows they had open and the minutes in each.\n"
    "Rules: at most 8 words. Name the real project, company, document or topic from the window titles, e.g. "
    "'Job hunt: applied to SigNoz and DRG', 'Notes app: pop-up design', 'Cold email copy for coffee lane'.\n"
    "Apps like Terminal, Chrome, VS Code, Focus, Deepcus, ChatGPT, Gemini or Grok are tools, not the topic: never "
    "start the line with a tool's name. If the windows show only app names and no titles, describe the "
    "activity plainly, e.g. 'Coding in the terminal, AI research'.\n"
    "No filler like 'worked on' or 'various', no minutes. Never invent names that are not in the windows.\n"
    "If the work clearly belongs to one of the listed tasks, give its id, else null.\n"
    'Reply with JSON only: {"text": "...", "task_id": <id or null>}'
)


def work_blocks(rows, gap=BLOCK_GAP, min_len=BLOCK_MIN):
    """Join work rows across gaps up to `gap` s; keep stretches at least `min_len` s long."""
    out = []
    for r in rows:
        if out and r["start_ts"] - out[-1][1] <= gap:
            out[-1][1] = max(out[-1][1], r["end_ts"])
            out[-1][2].append(r)
        else:
            out.append([r["start_ts"], r["end_ts"], [r]])
    return [b for b in out if b[1] - b[0] >= min_len]


def _windows(rows, top=12):
    secs = {}
    for r in rows:
        k = (r["app"], (r.get("title") or r["label"])[:100])
        secs[k] = secs.get(k, 0) + r["end_ts"] - r["start_ts"]
    return [{"app": a, "title": t, "min": round(s / 60, 1)}
            for (a, t), s in sorted(secs.items(), key=lambda x: -x[1])[:top] if s >= 20]


def write_journal(store, now, day, ask=sorter.chat_json):
    """Describe each finished work stretch of `day` that has no log line yet. Returns how many were written."""
    have = store.journal(day)
    tasks = [{"id": t["id"], "title": t["title"]} for t in store.tasks(day)]
    ids = {t["id"] for t in tasks}
    wrote = 0
    for st, en, rows in work_blocks(store.track_rows(day, "focus")):
        if now - en < BLOCK_SETTLE:
            continue
        if any(min(en, j["end_ts"]) - max(st, j["start_ts"]) > (en - st) / 2 for j in have):
            continue
        user = json.dumps({"minutes": round((en - st) / 60), "windows": _windows(rows), "tasks": tasks},
                          ensure_ascii=False)
        out = ask(JOURNAL_SYSTEM, user)
        text = " ".join(str(out.get("text") or "").split())[:70].strip(" .")
        if not text:
            continue
        tid = out.get("task_id")
        tid = tid if isinstance(tid, int) and tid in ids else None
        store.add_journal(day, st, en, text, tid, store.work_secs(day, st, en))
        have = store.journal(day)
        wrote += 1
    return wrote


# ---------- 3: the evening review ----------
REVIEW_SYSTEM = (
    "You are a calm, direct focus coach. From the facts about the person's day, write their end-of-day review "
    "in exactly three short lines.\n"
    "good: what went well; name the real work from the work log.\n"
    "leak: where time leaked, with minutes and the time of day. If little leaked, say so.\n"
    "change: one concrete change for tomorrow that uses their patterns (best hours, when they usually drift).\n"
    "Plain words, talk to them as 'you', no praise words, no emojis, each line under 22 words. "
    "Use only the facts given.\n"
    'Reply with JSON only: {"good": "...", "leak": "...", "change": "..."}'
)


def review_facts(store, day):
    sm = store.summary(day)
    focus = store.focus_by_day(day, day).get(day, 0.0)
    timer = store.timer_focused(day) if day == store.today() else sum(
        r["s"] for r in store._all("SELECT end_ts-start_ts s FROM session WHERE kind='focus' AND day=?", (day,))) / 60
    lane = store.lane(day)
    leaks = sorted((b for b in lane if b["category"] == "distracted"), key=lambda b: -b["mins"])[:3]
    tasks = store.tasks(day)
    pat = patterns(store, day)
    return {
        "date": day, "focus_min": round(focus), "goal_min": store.settings()["goal_min"],
        "with_timer_min": round(timer), "without_timer_min": round(max(0.0, focus - timer)),
        "distracted_min": round(sm["distracted"]),
        "biggest_leaks": [{"what": b["label"], "from": f"{int(b['start_min']) // 60:02d}:{int(b['start_min']) % 60:02d}",
                           "min": round(b["mins"])} for b in leaks],
        "work_log": [{"from": _hhmm(j["start_ts"]), "min": round((j["end_ts"] - j["start_ts"]) / 60), "text": j["text"]}
                     for j in store.journal(day)],
        "tasks_done": [t["title"] for t in tasks if t["done"]],
        "tasks_open": [t["title"] for t in tasks if not t["done"]],
        "patterns_last_2_weeks": {"best_focus_hours": [_hour(h) for h in pat["best_hours"]],
                                  "usual_drift_hours": [_hour(h) for h in pat["drift_hours"]],
                                  "average_focus_min_per_day": pat["avg_focus_min"]},
    }


def write_review(store, day, ask=sorter.chat_json):
    out = ask(REVIEW_SYSTEM, json.dumps(review_facts(store, day), ensure_ascii=False))
    r = {k: " ".join(str(out.get(k) or "").split())[:220] for k in ("good", "leak", "change")}
    if not all(r.values()):
        raise ValueError("The AI didn't write a review. Try again.")
    r["at"] = time.time()
    store.set_review(day, r)
    return r


def review_due(store, now):
    """The day whose review should be written now, if any: today after 9 PM, or yesterday if it was missed."""
    today = day_of(now)
    yday = (dt.date.fromisoformat(today) - dt.timedelta(days=1)).isoformat()
    if store.review(yday) is None and store.summary(yday)["total"] >= REVIEW_MIN_TRACKED:
        return yday
    if (dt.datetime.fromtimestamp(now).hour >= REVIEW_HOUR and store.review(today) is None
            and store.summary(today)["total"] >= REVIEW_MIN_TRACKED):
        return today
    return None


# ---------- 4: plan tomorrow ----------
PLAN_SYSTEM = (
    "You order a person's to-do list for tomorrow. Put the most important and hardest thinking work first "
    "and quick admin last. Give each task a length in minutes between 15 and 180: keep 'min' if it is given, "
    "else guess from the title. Use every id exactly once.\n"
    'Reply with JSON only: {"order": [{"id": <id>, "min": <minutes>}]}'
)


def _candidates(store, today, tmr):
    seen, out = set(), []
    for t in store.tasks(today) + store.carry() + store.tasks(tmr):
        if t["done"] or t["id"] in seen or (t["day"] == tmr and t["start_min"] is not None):
            continue
        seen.add(t["id"])
        out.append(t)
    return out[:PLAN_MAX]


def _order(tasks, default_min, ask):
    """[(task, minutes)] in the order to do them. The AI picks the order; without it, the list order stays."""
    given = [{"id": t["id"], "title": t["title"], "min": t.get("focus_min")} for t in tasks]
    try:
        out = ask(PLAN_SYSTEM, json.dumps({"tasks": given}, ensure_ascii=False))
        order = out.get("order") if isinstance(out.get("order"), list) else []
    except OSError:
        order = []
    by_id, res = {t["id"]: t for t in tasks}, []
    for o in order:
        if isinstance(o, dict) and o.get("id") in by_id:
            t = by_id.pop(o["id"])
            m = t.get("focus_min") or o.get("min")
            res.append((t, m if isinstance(m, (int, float)) else default_min))
    ai = bool(res)
    res += [(t, t.get("focus_min") or default_min) for t in tasks if t["id"] in by_id]
    return [(t, int(max(15, min(180, round(m / PLAN_STEP) * PLAN_STEP)))) for t, m in res], ai


def plan_tomorrow(store, ask=sorter.chat_json):
    """Move open tasks to tomorrow and give each a time: hardest work in your best hours, around meetings.
    Returns what was planned; store keeps an undo."""
    today = store.today()
    tmr = (dt.date.fromisoformat(today) + dt.timedelta(days=1)).isoformat()
    tasks = _candidates(store, today, tmr)
    if not tasks:
        raise ValueError("Nothing to plan: no open tasks.")
    ordered, ai = _order(tasks, int(store.settings()["focus"]), ask)
    score = patterns(store, today)["work_by_hour"]
    busy = [(m["start_min"] - PLAN_GAP, m["end_min"] + PLAN_GAP) for m in store.meetings(tmr)]
    busy += [(t["start_min"] - PLAN_GAP, t["end_min"] + PLAN_GAP) for t in store.tasks(tmr) if t["start_min"] is not None]
    undo, placed = {}, []
    for t, mins in ordered:
        best, best_score = None, -1.0
        for s in range(PLAN_FROM, PLAN_TO - mins + 1, PLAN_STEP):
            if any(s < b1 and s + mins > b0 for b0, b1 in busy):
                continue
            sc = sum(score[(s + i) // 60] for i in range(0, mins, PLAN_STEP)) / max(1, mins // PLAN_STEP)
            if sc > best_score + 1e-9:
                best, best_score = s, sc
        undo[str(t["id"])] = [t["day"], t["start_min"], t["end_min"]]
        if best is None:
            store.update_task(t["id"], {"day": tmr, "start_min": None, "end_min": None})
            placed.append({"id": t["id"], "title": t["title"], "start_min": None, "end_min": None})
            continue
        busy.append((best - PLAN_GAP, best + mins + PLAN_GAP))
        store.update_task(t["id"], {"day": tmr, "start_min": best, "end_min": best + mins})
        placed.append({"id": t["id"], "title": t["title"], "start_min": best, "end_min": best + mins})
    store._set("plan_undo", undo)
    return {"day": tmr, "placed": sorted(placed, key=lambda p: (p["start_min"] is None, p["start_min"] or 0)), "ai": ai}


def undo_plan(store):
    undo = store._get("plan_undo", None) or {}
    for tid, (day, s, e) in undo.items():
        try:
            store.update_task(int(tid), {"day": day, "start_min": s, "end_min": e})
        except (KeyError, ValueError):
            pass
    store._set("plan_undo", None)
    return len(undo)


def first_open_task(store, timer):
    """The task to offer when you drift with no recent work window: the timer's task, else the first open one."""
    tasks = [t for t in store.tasks(store.today()) if not t["done"]]
    cur = next((t for t in tasks if t["id"] == timer.get("task_id")), None)
    t = cur or (tasks[0] if tasks else None)
    return {"id": t["id"], "title": t["title"]} if t else None


__all__ = ["Nudger", "patterns", "write_journal", "write_review", "review_due", "plan_tomorrow", "undo_plan",
           "first_open_task", "min_of"]
