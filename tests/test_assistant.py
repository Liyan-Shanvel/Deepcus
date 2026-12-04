"""Chat with the local AI. Ollama is faked: each request gets the next scripted reply."""
import datetime as dt
import io
import json
import os
import sys
import time

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from store import Store  # noqa: E402
import assistant  # noqa: E402

T0 = dt.datetime(2026, 11, 11, 13, 0).timestamp()     # Wed 11 Nov 2026
DAY = "2026-11-11"


class Clock:
    def __init__(self, t):
        self.t = t

    def __call__(self):
        return self.t


class FakeOllama:
    """Scripted replies. A reply is a list of message chunks (streamed) or a dict (one answer)."""

    def __init__(self, *replies):
        self.replies, self.sent = list(replies), []

    def __call__(self, req, timeout=None):
        url = req if isinstance(req, str) else req.full_url
        if url.endswith("/api/tags"):
            return io.BytesIO(json.dumps({"models": [{"name": "qwen3.5:9b"}]}).encode())
        if url.endswith("/api/show"):
            return io.BytesIO(json.dumps({"capabilities": ["completion", "vision", "tools"]}).encode())
        body = json.loads(req.data)
        self.sent.append(body)
        r = self.replies.pop(0) if self.replies else {"message": {"content": "Title"}}
        if isinstance(r, Exception):
            raise r
        if isinstance(r, dict):
            return io.BytesIO(json.dumps(r).encode())
        lines = [json.dumps({"message": m, "done": False}) for m in r] + [json.dumps({"message": {}, "done": True})]
        return io.BytesIO(("\n".join(lines) + "\n").encode())


@pytest.fixture
def s(tmp_path):
    return Store(str(tmp_path / "t.db"), clock=Clock(T0))


def wait(a, job):
    for _ in range(200):
        v = a.poll(job["id"])
        if v["done"]:
            return v
        time.sleep(0.01)
    raise AssertionError("reply never finished")


def test_a_reply_streams_is_saved_and_the_chat_gets_a_name(s):
    fake = FakeOllama([{"content": "A DNS server "}, {"content": "turns names into addresses."}],
                      {"message": {"content": "DNS server basics."}})
    a = assistant.Assistant(s, opener=fake, now=lambda: T0)
    v = wait(a, a.send(None, "What is DNS?"))
    assert v["text"] == "A DNS server turns names into addresses." and not v["error"]
    c = s.chat(v["chat_id"])
    assert [m["role"] for m in c["messages"]] == ["user", "assistant"]
    assert c["title"] == "DNS server basics" and v["title"] == "DNS server basics"
    assert fake.sent[0]["stream"] is True and "tools" in fake.sent[0]
    assert "Wednesday 11 November 2026" in fake.sent[0]["messages"][0]["content"]


def test_a_tool_call_adds_a_task_for_tomorrow_and_drops_the_filler(s):
    fake = FakeOllama(
        [{"content": "Let me add that."}, {"tool_calls": [{"function": {"name": "add_task", "arguments": {
            "title": "Call the bank", "day": "tomorrow", "start": "10:00"}}}]}],
        [{"content": "Added Call the bank for tomorrow at 10."}])
    a = assistant.Assistant(s, opener=fake, now=lambda: T0)
    v = wait(a, a.send(None, "Add call the bank tomorrow 10am"))
    t = s.tasks("2026-11-12")[0]
    assert t["title"] == "Call the bank" and t["start_min"] == 600 and t["end_min"] == 630
    assert v["changed"] and v["tools"] == ["Added task · Call the bank · 2026-11-12 10:00"]
    assert v["text"] == "Added Call the bank for tomorrow at 10."
    tool_msg = fake.sent[1]["messages"][-1]
    assert tool_msg["role"] == "tool" and tool_msg["tool_name"] == "add_task"


def test_pictures_are_kept_and_only_the_last_three_go_to_the_model(s):
    a = assistant.Assistant(s, opener=FakeOllama(*[[{"content": "ok"}] for _ in range(10)]), now=lambda: T0)
    cid = None
    for i in range(4):
        v = wait(a, a.send(cid, f"pic {i}", [f"data:image/jpeg;base64,QUJD{i}"]))
        cid = v["chat_id"]
    h = a.history(cid)
    users = [m for m in h if m["role"] == "user"]
    assert "images" not in users[0] and users[0]["content"] == "[picture] pic 0"
    assert [u["images"] for u in users[1:]] == [["QUJD1"], ["QUJD2"], ["QUJD3"]]
    img = s.chat(cid)["messages"][0]["images"][0]
    assert s.chat_img(img) == "QUJD0"
    s.delete_chat(cid)
    assert s.chat_img(img) is None and s.chats() == []


def test_ollama_off_is_a_plain_error_and_the_question_stays(s):
    a = assistant.Assistant(s, opener=FakeOllama(ConnectionRefusedError()), now=lambda: T0)
    v = wait(a, a.send(None, "hello"))
    assert "isn't running" in v["error"]
    assert [m["role"] for m in s.chat(v["chat_id"])["messages"]] == ["user"]


def test_retry_replaces_the_last_answer(s):
    fake = FakeOllama([{"content": "first"}], {"message": {"content": "Name"}}, [{"content": "second"}])
    a = assistant.Assistant(s, opener=fake, now=lambda: T0)
    v = wait(a, a.send(None, "hi"))
    v2 = wait(a, a.retry(v["chat_id"]))
    msgs = s.chat(v["chat_id"])["messages"]
    assert [m["content"] for m in msgs] == ["hi", "second"] and v2["text"] == "second"


def test_think_mode_keeps_the_thinking(s):
    fake = FakeOllama([{"thinking": "Step one. "}, {"thinking": "Step two."}, {"content": "42"}])
    a = assistant.Assistant(s, opener=fake, now=lambda: T0)
    v = wait(a, a.send(None, "hard sum", think=True))
    assert fake.sent[0]["think"] is True
    m = s.chat(v["chat_id"])["messages"][1]
    assert m["thinking"] == "Step one. Step two." and m["content"] == "42"


def test_empty_message_is_refused(s):
    a = assistant.Assistant(s, opener=FakeOllama(), now=lambda: T0)
    with pytest.raises(ValueError):
        a.send(None, "   ")


def test_tool_words_for_days(s):
    t = assistant.Tools(s)
    assert t._day("") == DAY and t._day("tomorrow") == "2026-11-12" and t._day("yesterday") == "2026-11-10"
    assert t._day("monday") == "2026-11-16" and t._day("wednesday") == "2026-11-18"
    out, line = t.run("search_notes", {"query": "nothing"})
    assert out == [] and "0 found" in line
    _, line = t.run("finish_task", {"id": 999})
    assert line == "Finish task failed"


def test_status_sees_the_model_and_its_eyes(s):
    a = assistant.Assistant(s, opener=FakeOllama(), now=lambda: T0)
    st = a.status()
    assert st["up"] and st["vision"]
