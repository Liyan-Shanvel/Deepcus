"""Work without the timer counts as focus; the local AI sorts names the rules don't know."""
import datetime as dt
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import app  # noqa: E402
from store import Store, DEFAULT_RULES  # noqa: E402
import sorter  # noqa: E402
import tracker  # noqa: E402

T0 = dt.datetime(2026, 11, 11, 13, 0).timestamp()
DAY = "2026-11-11"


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


def work(s, ts, mins, app="VS Code", cat="focus"):
    for _ in range(int(mins * 12)):
        s.track_sample(app, app, cat, ts)
        ts += 5
    return ts


def test_long_stretch_counts_short_one_does_not(s):
    ts = work(s, T0, 5)                       # 5 min: too short to count
    ts = work(s, ts + 600, 20)                # gap, then 20 min of work
    s.c.t = ts
    assert abs(s.focused(DAY) - 20) < 0.3


def test_short_break_keeps_the_stretch_but_is_not_counted(s):
    ts = work(s, T0, 6)
    ts = work(s, ts, 1, "YouTube", "distracted")   # 1-min break
    ts = work(s, ts, 6)
    s.c.t = ts
    assert abs(s.focused(DAY) - 12) < 0.3          # 13-min stretch, only the 12 work minutes count


def test_timer_time_is_not_counted_twice(s):
    t = s.add_task("Build")
    s.timer_start(t["id"])
    ts = work(s, T0, 20)                      # tracker sees work during the 25-min timer
    s.c.t = T0 + 25 * 60
    s.timer_state()
    assert abs(s.focused(DAY) - 25) < 0.3
    assert abs(s.focus_by_day(DAY, DAY)[DAY] - 25) < 0.3


def test_tracking_off_counts_only_the_timer(s):
    s.c.t = work(s, T0, 20)
    s.set_setting("tracking", False)
    assert s.focused(DAY) == 0


def page(s, ts, mins, app, title, cat="other"):
    for _ in range(int(mins * 12)):
        s.track_sample(app, app, cat, ts, title=title)
        ts += 5
    return ts


def test_ai_judges_each_page_and_refiles_last_week(s):
    ts = page(s, T0, 10, "YouTube", "(3) Cold email that works - YouTube - Google Chrome", "distracted")
    s.c.t = page(s, ts, 5, "YouTube", "Funny cats - YouTube - Google Chrome", "distracted")
    rules = s.settings()["rules"]
    assert s.unjudged(rules) == [("YouTube", "Cold email that works"), ("YouTube", "Funny cats")]
    seen = {}

    def ai(items, about, examples):
        seen["about"] = about
        return {items[0]: "focus", items[1]: "other"}
    s.set_setting("work_about", "I send cold email")
    assert app.sort_pages(s, rules, ai) is False and "I send cold email" in seen["about"]
    m = s.summary(DAY)
    assert m["focus"] > 9 and 4 < m["distracted"] < 6 and s.unjudged(rules) == []     # neutral on YouTube = a distraction


def test_a_bad_ai_reply_is_asked_again(s):
    s.c.t = page(s, T0, 10, "Acme", "Acme board")
    assert app.sort_pages(s, DEFAULT_RULES, lambda *a: {}) is False
    assert s.unjudged(DEFAULT_RULES) == [("Acme", "Acme board")]


def test_your_fix_beats_the_ai_and_teaches_it(s):
    s.c.t = page(s, T0, 10, "Acme", "Acme board")
    s.add_verdicts({("Acme", "Acme board"): "distracted"})
    s.fix_item("Acme", "Acme board", "focus")
    s.add_verdicts({("Acme", "Acme board"): "distracted"})            # the AI can't take it back
    assert s.verdict("Acme", "Acme board") == ("focus", "you") and s.summary(DAY)["focus"] > 9
    assert s.examples() == [("acme", "Acme board", "focus")]


def test_fixing_a_whole_app_makes_a_rule(s):
    s.c.t = page(s, T0, 10, "WhatsApp", "WhatsApp")
    s.fix_item("WhatsApp", "WhatsApp", "distracted", True)
    assert s.settings()["rules"][0] == ["whatsapp", "distracted"] and s.summary(DAY)["distracted"] > 9
    s.fix_item("YouTube", "YouTube", "focus", True)                   # never opens all of YouTube
    assert ["youtube", "ai"] in s.settings()["rules"]


def test_your_rule_beats_the_ai():
    rules = [["instahyre", "distracted"]] + DEFAULT_RULES
    assert tracker.classify("chrome.exe", "Instahyre - Google Chrome", rules, {"instahyre": "focus"}, ("focus", "ai"))[1] == "distracted"


def test_timer_time_is_never_refiled(s):
    for i in range(60):
        s.track_sample("YouTube", "Build the deck", "focus", T0 + 5 * i, title="Funny - YouTube")
    s.c.t = T0 + 300
    s.add_verdicts({("YouTube", "Funny"): "distracted"})
    s.refile(DEFAULT_RULES)
    assert s.summary(DAY)["distracted"] == 0


def test_tracked_items_names_what_is_inside(s):
    ts = page(s, T0, 6, "Acme", "Acme board - Acme")
    s.c.t = page(s, ts, 3, "File Explorer", "Downloads")
    got = s.tracked_items(DAY, "other")
    assert [(x["title"], x["whole"]) for x in got] == [("Acme board", False), ("File Explorer", True)]


def test_titles_lose_the_browser_words():
    assert tracker.clean_title("YouTube", "(12) A - B - YouTube - Google Chrome") == "A - B"
    assert tracker.app_name("chrome.exe", "(1) Home / X - Google Chrome") == "X"
    assert tracker.clean_title("X", "(1) Home / X - Google Chrome") == "Home"
    assert tracker.app_name("ApplicationFrameHost.exe", "Media Player") == "Media Player"


def test_old_saved_rules_get_the_new_ones_once(tmp_path):
    p = str(tmp_path / "o.db")
    a = Store(p, clock=Clock(T0))
    a.set_setting("rules", [["youtube", "distracted"], ["netflix", "distracted"]])
    a._set("rules_v", 1)
    rules = Store(p, clock=Clock(T0)).settings()["rules"]
    assert rules[:2] == [["youtube", "ai"], ["netflix", "distracted"]] and ["chatgpt", "focus"] in rules
    b = Store(p, clock=Clock(T0))
    b.set_setting("rules", [["youtube", "distracted"]])
    assert Store(p, clock=Clock(T0)).settings()["rules"] == [["youtube", "distracted"]]


def test_parse_keeps_only_what_was_asked():
    items = [("A", "a"), ("B", "b"), ("C", "c")]
    reply = '<think>hmm</think>```json\n{"items":[{"i":1,"is":"work"},{"i":"2","is":"fun"},{"i":9,"is":"work"},{"i":3,"is":"maybe"}]}\n```'
    assert sorter.parse(reply, items) == {("A", "a"): "focus", ("B", "b"): "distracted"}
    assert sorter.parse("no json here", items) == {}


def test_all_focus_goal_counts_work_without_timer(s):
    g = s.add_goal({"title": "Deep work", "target": 10, "source": "focus_all", "start": DAY})
    s.c.t = work(s, T0, 30)
    assert abs(s.goal(g["id"])["done"] - 0.5) < 0.02
