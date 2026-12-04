"""Work without the timer counts as focus; the local AI sorts names the rules don't know."""
import datetime as dt
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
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


def test_ai_answer_refiles_last_week(s):
    s.c.t = work(s, T0, 15, "Instahyre", "other")
    assert s.unsorted_apps(DEFAULT_RULES, tracker.rule_cat) == ["Instahyre"]
    s.set_ai_cats({"Instahyre": "focus"})
    assert s.summary(DAY)["focus"] > 14 and s.unsorted_apps(DEFAULT_RULES, tracker.rule_cat) == []
    assert tracker.classify("chrome.exe", "Jobs - Instahyre - Google Chrome", DEFAULT_RULES, s.ai_cats()) == ("Instahyre", "focus")


def test_your_rule_beats_the_ai(s):
    rules = [["instahyre", "distracted"]] + DEFAULT_RULES
    assert tracker.classify("chrome.exe", "Instahyre - Google Chrome", rules, {"instahyre": "focus"})[1] == "distracted"


def test_new_rule_refiles_old_other_time(s):
    s.c.t = work(s, T0, 15, "Google Gemini", "other")
    s.refile_by_rules(DEFAULT_RULES, tracker.rule_cat)
    assert s.summary(DAY)["focus"] > 14


def test_parse_keeps_only_what_was_asked():
    reply = '<think>hmm</think>```json\n{"items":[{"name":"instahyre","cat":"focus"},' \
            '{"name":"Pinterest","cat":"distracted"},{"name":"Made up","cat":"focus"},{"name":"F6S","cat":"maybe"}]}\n```'
    assert sorter.parse(reply, ["Instahyre", "Pinterest", "F6S"]) == {"Instahyre": "focus", "Pinterest": "distracted"}
    assert sorter.parse("no json here", ["a"]) == {}


def test_all_focus_goal_counts_work_without_timer(s):
    g = s.add_goal({"title": "Deep work", "target": 10, "source": "focus_all", "start": DAY})
    s.c.t = work(s, T0, 30)
    assert abs(s.goal(g["id"])["done"] - 0.5) < 0.02
