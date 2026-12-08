"""The coach: nudges, work log, evening review, plan tomorrow. The AI is faked; the numbers are real."""
import datetime as dt
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from store import Store  # noqa: E402
import coach  # noqa: E402

T0 = dt.datetime(2026, 11, 11, 13, 0).timestamp()     # Wed 11 Nov 2026, 1 PM
DAY, TMR = "2026-11-11", "2026-11-12"
IDLE = {"running": False, "mode": "focus"}


class Clock:
    def __init__(self, t):
        self.t = t

    def __call__(self):
        return self.t


@pytest.fixture
def s(tmp_path):
    c = Clock(T0)
    st = Store(str(tmp_path / "t.db"), clock=c)
    st.c = c
    return st


def work(s, ts, mins, app="VS Code", cat="focus", title=""):
    for _ in range(int(mins * 12)):
        s.track_sample(app, app, cat, ts, title=title)
        ts += 5
    return ts


def feed(n, ts, mins, cat, label, hwnd=0, timer=IDLE, task=None):
    out = None
    for _ in range(int(mins * 12)):
        out = n.step(ts, cat, label, hwnd, timer, task)
        ts += 5
    return ts, out


# ---------- nudges ----------
def test_drift_after_work_points_back_to_that_window():
    n = coach.Nudger()
    ts, _ = feed(n, T0, 20, "focus", "VS Code", hwnd=42)
    ts, out = feed(n, ts, 2.5, "distracted", "YouTube")
    assert out is None                                   # 2.5 min: not yet
    ts, out = feed(n, ts, 1, "distracted", "YouTube")
    assert out["kind"] == "drift" and out["back"] == "VS Code" and out["hwnd"] == 42


def test_drift_clears_when_you_go_back_and_waits_before_asking_again():
    n = coach.Nudger()
    ts, _ = feed(n, T0, 10, "focus", "VS Code", hwnd=42)
    ts, out = feed(n, ts, 4, "distracted", "YouTube")
    assert out
    ts, out = feed(n, ts, 0.1, "focus", "VS Code", hwnd=42)
    assert out is None
    ts, out = feed(n, ts, 4, "distracted", "YouTube")
    assert out is None                                   # asked under 15 min ago
    ts, out = feed(n, ts, 12, "distracted", "YouTube")
    assert out and out["kind"] == "drift"


def test_no_drift_nudge_on_a_break_and_offers_a_task_with_no_recent_work():
    n = coach.Nudger()
    _, out = feed(n, T0, 10, "distracted", "YouTube", timer={"running": True, "mode": "short"})
    assert out is None
    _, out = feed(n, T0, 4, "distracted", "YouTube", task={"id": 7, "title": "Apply to SigNoz"})
    assert out["back"] == "Apply to SigNoz" and out["task_id"] == 7 and out["hwnd"] is None


def test_rest_after_90_min_and_a_short_pause_does_not_reset():
    n = coach.Nudger()
    ts, out = feed(n, T0, 50, "focus", "VS Code")
    ts, _ = feed(n, ts, 2, "other", "File Explorer")          # 2 min is not a real break
    ts, out = feed(n, ts, 37, "focus", "VS Code")
    assert out is None                                         # 89 min since the run began
    ts, out = feed(n, ts, 1.5, "focus", "VS Code")
    assert out["kind"] == "rest" and out["mins"] >= 90


def test_a_real_break_resets_the_rest_count():
    n = coach.Nudger()
    ts, _ = feed(n, T0, 60, "focus", "VS Code")
    ts += 600                                                  # away 10 min
    _, out = feed(n, ts, 60, "focus", "VS Code")
    assert out is None


def test_dismissed_nudge_does_not_come_straight_back():
    n = coach.Nudger()
    ts, _ = feed(n, T0, 10, "focus", "VS Code", hwnd=1)
    ts, out = feed(n, ts, 4, "distracted", "YouTube")
    n.dismissed()
    _, out = feed(n, ts, 5, "distracted", "YouTube")
    assert out is None


# ---------- work log ----------
def test_journal_writes_finished_stretches_once_and_names_the_lane(s):
    t = s.add_task("Apply to SigNoz")
    ts = work(s, T0, 30, "Chrome", title="AI GTM Engineer @ SigNoz - Google Chrome")
    seen = []

    def ask(system, user):
        seen.append(user)
        return {"text": "Job hunt: applied to SigNoz", "task_id": t["id"]}
    assert coach.write_journal(s, ts + 60, DAY, ask) == 0          # just ended: wait
    assert coach.write_journal(s, ts + 700, DAY, ask) == 1
    assert coach.write_journal(s, ts + 900, DAY, ask) == 0          # already written
    assert "SigNoz" in seen[0]
    j = s.journal(DAY)[0]
    assert j["text"] == "Job hunt: applied to SigNoz" and j["task_id"] == t["id"] and abs(j["secs"] - 1800) < 10
    assert s.lane(DAY)[0]["label"] == "Job hunt: applied to SigNoz"


def test_journal_ignores_a_made_up_task_and_counts_toward_a_word_goal(s):
    g = s.add_goal({"title": "Job hunt", "target": 10, "source": "focus_word", "match": "job hunt", "start": DAY})
    ts = work(s, T0, 30)
    coach.write_journal(s, ts + 700, DAY, lambda a, b: {"text": "Job hunt: cover letters", "task_id": 999})
    assert s.journal(DAY)[0]["task_id"] is None
    assert abs(s.goal(g["id"])["done"] - 0.5) < 0.02


# ---------- review ----------
def test_review_is_due_after_9pm_and_saved(s):
    work(s, T0, 40)
    assert coach.review_due(s, T0 + 3600) is None                     # 2 PM
    late = dt.datetime(2026, 11, 11, 21, 5).timestamp()
    assert coach.review_due(s, late) == DAY
    got = {}

    def ask(system, user):
        got["facts"] = user
        return {"good": "40 min on code.", "leak": "Little leaked.", "change": "Start at 10 AM."}
    r = coach.write_review(s, DAY, ask)
    assert r["good"] == "40 min on code." and s.review(DAY)["change"] == "Start at 10 AM."
    assert '"focus_min": 40' in got["facts"]
    assert coach.review_due(s, late) is None


def test_empty_ai_review_is_an_error(s):
    with pytest.raises(ValueError):
        coach.write_review(s, DAY, lambda a, b: {"good": "", "leak": "x", "change": "y"})


# ---------- plan tomorrow ----------
def test_plan_puts_first_task_in_best_hours_around_meetings_and_undoes(s):
    for back in range(1, 6):                    # past week: work at 10-12
        d0 = dt.datetime(2026, 11, 11 - back, 10, 0).timestamp()
        work(s, d0, 120)
    s._q("INSERT INTO meeting(id,title,day,start_min,end_min) VALUES('m1','Call',?,?,?)", (TMR, 600, 630))
    a, b = s.add_task("Quick admin"), s.add_task("Write proposal")
    r = coach.plan_tomorrow(s, lambda sy, u: {"order": [{"id": b["id"], "min": 60}, {"id": a["id"], "min": 15}]})
    assert r["ai"] and [p["title"] for p in r["placed"]][0] in ("Write proposal", "Quick admin")
    pb = s.task(b["id"])
    assert pb["day"] == TMR and pb["end_min"] - pb["start_min"] == 60
    assert 640 <= pb["start_min"] and pb["end_min"] <= 12 * 60             # best hours, after the 10:00 call
    pa = s.task(a["id"])
    assert pa["day"] == TMR and not (pa["start_min"] < pb["end_min"] and pa["end_min"] > pb["start_min"])
    assert coach.undo_plan(s) == 2
    assert s.task(b["id"])["day"] == DAY and s.task(b["id"])["start_min"] is None


def test_plan_works_without_the_ai(s):
    s.add_task("One")

    def down(system, user):
        raise OSError("ollama off")
    r = coach.plan_tomorrow(s, down)
    assert not r["ai"] and r["placed"][0]["start_min"] == 9 * 60


def test_plan_with_nothing_open_says_so(s):
    with pytest.raises(ValueError):
        coach.plan_tomorrow(s, lambda a, b: {})


def test_ai_brief_counts_today_in_code(s):
    """The AI pop-up's opening card: numbers from the store, no model needed."""
    from app import Api
    api = Api(s, None)
    a = s.add_task("Write the deck")
    s.add_task("Call the bank")
    s.update_task(a["id"], {"done": True})
    ts = work(s, T0 - 3 * 3600, 40)
    work(s, ts, 12, app="YouTube", cat="distracted")
    b = api.ai_brief()
    assert b["today"] == DAY and b["done"] == 1 and b["total"] == 2
    assert b["next"] == "Call the bank"
    assert b["leak"]["what"] == "YouTube" and b["leak"]["mins"] >= 10
    assert b["review"] is None and b["can_write"] is True       # 52 min tracked, no review yet
    s.set_review(DAY, {"good": "g", "leak": "l", "change": "c", "at": T0})
    b = api.ai_brief()
    assert b["review"]["when"] == "Today" and b["can_write"] is False
    assert "carry" not in api.today_data()
