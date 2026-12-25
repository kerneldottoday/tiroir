"""The page in a real browser: mail, live updates, conflicts, threads, agents. Skipped where Chromium is not installed."""
import json
import re
from pathlib import Path

import pytest

from tiroir.model import INBOX_ID
from tiroir.tokens import Tokens

sync_api = pytest.importorskip("playwright.sync_api")
expect = sync_api.expect
expect.set_options(timeout=30_000)


@pytest.fixture(scope="module")
def chromium():
    with sync_api.sync_playwright() as p:
        try:
            browser = p.chromium.launch()
        except sync_api.Error as exc:
            pytest.skip(f"no browser: {exc.message.splitlines()[0]}")
        yield browser
        browser.close()


def _note(title, folder, n, **kw):
    return {"title": title, "body": "", "status": "info", "tag": "", "folder": folder, "x": 40 + n * 300, "y": 60, "z": n, "n": n,
            "createdAt": n, "updatedAt": n, "src": "", **kw}


BOARD = {
    "cabinets": {"cmain": {"name": "main", "order": 0}},
    "projects": {"pa": {"name": "kitchen", "order": 0, "cabinet": "cmain"}, "pb": {"name": "garden", "order": 1, "cabinet": "cmain"},
                 INBOX_ID: {"name": "inbox", "order": 9}},
    "folders": {"fa": {"name": "general", "order": 0, "project": "pa"}, "fb": {"name": "general", "order": 0, "project": "pb"},
                "fi": {"name": "SCOUT", "order": 0, "project": INBOX_ID}},
    "notes": {"n1": _note("Oak worktop", "fa", 1, body="3 m"), "n2": _note("Electrician", "fa", 2, status="todo"),
              "a1": _note("Garlic prices", "fi", 3, tag="SCOUT", src="from-agents/scout/1.md"),
              "a2": _note("Old report", "fi", 4, tag="SCOUT", src="from-agents/scout/2.md"),
              "a3": _note("Which supplier?", "fi", 5, tag="SCOUT", src="from-agents/scout/3.md", ask=True, status="todo")},
    "imported": {},
}


@pytest.fixture
def site(make, chromium):
    """open(path) = a signed-in page; every page error or refused resource fails the test."""
    s = make(notes=json.loads(json.dumps(BOARD)))
    s.admin = s.login()
    problems, contexts = [], []

    def open_page(path="/", **kw):
        ctx = chromium.new_context(**{"locale": "en-GB", "viewport": {"width": 1280, "height": 800}, "reduced_motion": "reduce", **kw})
        ctx.add_cookies([{"name": "tiroir", "value": s.admin, "url": s.base}])
        contexts.append(ctx)
        ctx.set_default_timeout(40_000)
        page = ctx.new_page()
        page.on("pageerror", lambda e: problems.append(str(e)))
        page.on("console", lambda m: problems.append(m.text) if "Content Security" in m.text else None)
        page.on("requestfailed", lambda r: print("request failed:", r.url, r.failure))  # shown by pytest when the test fails
        page.goto(s.base + path)
        return page

    s.open = open_page
    yield s
    for ctx in contexts:
        ctx.close()
    assert problems == []


def _saved(s, nid):
    return s.board(s.admin)[2][nid]


def _until(page, check, tries=200):
    for _ in range(tries):
        if check():
            return
        page.wait_for_timeout(50)
    raise AssertionError("it never happened")


def test_mail_is_sorted_from_the_keyboard(site):
    page = site.open()
    expect(page.locator("#cMailN")).to_have_text("3")
    page.keyboard.press("c")
    card = page.locator(".m-card")
    expect(card).to_contain_text("Which supplier?")  # questions first
    page.keyboard.press("r")
    page.keyboard.type("The first one, 2 euros")  # digits typed in the answer do not file the note
    page.keyboard.press("Control+Enter")
    expect(card).to_contain_text("Garlic prices")
    page.keyboard.press("Digit2")
    expect(card).to_contain_text("Old report")
    page.keyboard.press("f")
    expect(card).to_contain_text("all sorted")
    _until(page, lambda: _saved(site, "a2")["status"] == "done")
    _until(page, lambda: _saved(site, "a1")["folder"] == "fb" and _saved(site, "a3")["answer"] == "The first one, 2 euros")
    page.keyboard.press("z")  # one mistake: the last one comes back
    expect(card).to_contain_text("Old report")
    _until(page, lambda: _saved(site, "a2")["status"] == "info")
    page.keyboard.press("Delete")
    _until(page, lambda: bool(_saved(site, "a2").get("deletedAt")))
    page.keyboard.press("Escape")
    expect(page.locator(".m-root")).to_be_hidden()
    expect(page.locator("#cMail")).to_be_hidden()


def test_one_failed_request_does_not_turn_you_into_a_guest(site):
    page = site.open("/static/theme.js")
    failed = []

    def once(route):
        if failed:
            route.continue_()
        else:
            failed.append(1)
            route.abort()

    page.route("**/api/me", once)
    page.goto(site.base + "/")
    expect(page.locator("#cShare")).to_be_visible()
    assert failed


def test_mail_later_and_focus_stays_inside(site):
    page = site.open()
    page.locator("#cMail").click()
    for _ in range(3):
        page.keyboard.press("ArrowRight")
    expect(page.locator(".m-card")).to_contain_text("the rest waits for later")
    page.get_by_role("button", name="see them again").click()
    expect(page.locator(".m-card")).to_contain_text("Which supplier?")
    for _ in range(25):
        page.keyboard.press("Tab")
        assert page.evaluate("!!document.activeElement.closest('.m-root')")


def test_a_change_made_elsewhere_shows_at_once(site):
    page = site.open("/#/f/fa")
    expect(page.locator(".note")).to_have_count(2)
    page.wait_for_timeout(300)
    site.call("PATCH", "/api/notes/n1", site.admin, {"title": "Walnut worktop"})
    expect(page.locator(".note[data-id=n1] .nt")).to_have_text("Walnut worktop")


def test_two_people_typing_in_one_note_keep_both_texts(site):
    page = site.open("/#/f/fa")
    page.locator(".note[data-id=n1]").click()
    page.locator("#fBody").click()
    page.keyboard.press("End")
    page.wait_for_timeout(700)
    held = []

    def first_is_slow(route):  # more text is already queued behind it
        if held:
            route.continue_()
        else:
            held.append(route)

    page.route("**/api/notes/n1", first_is_slow)
    page.keyboard.type(", from the laptop")
    _until(page, lambda: held)
    page.keyboard.type(" and")
    page.wait_for_timeout(900)
    site.call("PATCH", "/api/notes/n1", site.admin, {"body": "3 m, from the phone"})
    held[0].continue_()
    expect(page.locator(".note")).to_have_count(3)
    page.keyboard.type(" more")
    _until(page, lambda: any(n["body"] == "3 m, from the laptop and more" for n in site.board(site.admin)[2].values()))
    assert _saved(site, "n1")["body"] == "3 m, from the phone" and len(site.board(site.admin)[2]) == 6


def test_the_open_note_follows_changes_made_elsewhere(site):
    page = site.open("/#/f/fa")
    page.locator(".note[data-id=n1]").click()
    body = page.locator("#fBody")
    body.click()
    page.keyboard.press("End")
    page.wait_for_timeout(700)
    site.call("PATCH", "/api/notes/n1", site.admin, {"body": "3 m, oiled"})
    expect(body).to_have_value("3 m, oiled")
    page.keyboard.press("End")
    page.keyboard.type(", oak")
    _until(page, lambda: _saved(site, "n1")["body"] == "3 m, oiled, oak")
    assert len(site.board(site.admin)[2]) == 5  # no copy: nothing was in conflict


def test_an_answer_never_goes_to_the_next_question(site):
    ask = {"text": "Second question?", "ask": True}
    head = {"Authorization": "Bearer " + Tokens(site.data).add("scout")[1]}
    second = site.call("POST", "/api/drop", body=ask, headers=head).json["id"]
    page = site.open()
    expect(page.locator("#cMailN")).to_have_text("4")
    page.keyboard.press("c")
    card = page.locator(".m-card")
    first = "a3" if "Which supplier?" in card.inner_text() else second
    page.keyboard.press("r")
    page.keyboard.type("The first")
    before = card.inner_text()
    site.call("PATCH", "/api/notes/" + first, site.admin, {"answer": "settled on the phone", "status": "done"})
    expect(page.locator("#cMailN")).to_have_text("3")  # the news arrived, the card stays
    page.keyboard.type(" one")
    page.keyboard.press("Control+Enter")
    expect(page.locator("#toast")).to_contain_text("already settled")
    assert card.inner_text() == before
    page.keyboard.press("Escape")
    expect(card).to_contain_text("Second question?" if first == "a3" else "Which supplier?")
    answers = {n["title"]: n.get("answer", "") for n in site.board(site.admin)[2].values()}
    assert sorted(answers.values())[-1] == "settled on the phone" and list(answers.values()).count("") == 5


def test_a_change_made_offline_is_sent_later(site):
    page = site.open("/#/f/fa")
    page.locator(".note[data-id=n2]").click()
    page.context.set_offline(True)
    page.locator("#seg button[data-s=done]").click()
    expect(page.locator("#syncTxt")).to_have_text("Offline")
    page.wait_for_timeout(300)
    assert _saved(site, "n2")["status"] == "todo"
    page.context.set_offline(False)
    _until(page, lambda: _saved(site, "n2")["status"] == "done")


def test_tie_two_notes_and_cut_the_thread(site):
    page = site.open("/#/f/fa")
    page.locator(".note[data-id=n1]").click()
    page.locator("#wTie").click()
    page.locator(".note[data-id=n2]").click()
    expect(page.locator(".t-svg path")).to_have_count(1)
    expect(page.locator("#fid")).to_have_text("001")  # the first note stays open
    expect(page.locator("#wTies")).to_contain_text("Electrician")
    _until(page, lambda: _saved(site, "n1").get("links") == ["n2"])
    page.locator("#wTies").get_by_role("button", name=re.compile("Cut")).click()
    expect(page.locator(".t-svg path")).to_have_count(0)
    _until(page, lambda: _saved(site, "n1")["links"] == [])


def test_give_a_note_to_the_agents_and_follow_the_work(site):
    page = site.open("/#/f/fa")
    page.locator(".note[data-id=n1]").click()
    page.locator("#wOffer").check()
    _until(page, lambda: _saved(site, "n1").get("offer") is True and _saved(site, "n1")["status"] == "todo")
    head = {"Authorization": "Bearer " + Tokens(site.data).add("scout")[1]}
    assert site.call("POST", "/api/notes/n1/take", body={}, headers=head).code == 200
    expect(page.locator("#wOfferTxt")).to_contain_text("taken by scout")
    site.call("POST", "/api/notes/n1/report", body={"text": "Oiled or raw? <img src=x onerror=alert(1)>", "ask": True}, headers=head)
    expect(page.locator("#wList")).to_contain_text("<img src=x")  # agent text stays text
    page.locator("#fAnswer").fill("Oiled")
    page.locator("#fAnswerBtn").click()
    _until(page, lambda: _saved(site, "n1")["status"] == "doing" and _saved(site, "n1")["answer"] == "Oiled")
    page.locator("#wText").fill("Thanks")
    page.keyboard.press("Enter")
    expect(page.locator("#wList .mine")).to_have_count(2)
    page.goto(site.base + "/#/")
    page.locator("#cJournal").click()
    expect(page.locator(".j-list")).to_contain_text("scout took")
    expect(page.locator(".j-list")).to_contain_text("you answered")


def test_a_read_only_guest_sees_no_new_button(site):
    inv = site.call("PUT", "/api/invites/g", site.admin, {"label": "Guest", "role": "view", "folders": None}).json
    guest = site.call("GET", "/i/" + inv["token"]).cookie
    page = site.open()
    page.context.add_cookies([{"name": "tiroir", "value": guest, "url": site.base}])
    page.goto(site.base + "/#/f/fa")
    page.reload()
    page.locator(".note[data-id=n1]").click()
    for hidden in ("#wTie", "#wOfferRow", "#cMail", "#cJournal", "#fDel"):
        expect(page.locator(hidden)).to_be_hidden()


def test_static_files_named_in_the_page_are_served(server):
    admin = server.login()
    names = re.findall(r'/static/([\w.-]+)', (Path(__file__).parents[1] / "src/tiroir/static/index.html").read_text(encoding="utf-8"))
    assert len(names) > 15 and {n: server.call("GET", "/static/" + n, admin).code for n in names} == dict.fromkeys(names, 200)


def test_enter_files_the_note_in_the_suggested_drawer(site):
    site.call("PATCH", "/api/notes/a1", site.admin, {"body": "Purple cloves, planted in November"})
    for i in range(6):  # a big drawer does not attract everything
        site.call("PUT", f"/api/notes/k{i}", site.admin, {"title": f"November worktop {i}", "body": "oak planted sample", "folder": "fa"})
    site.call("PUT", "/api/notes/g1", site.admin, {"title": "Cloves", "body": "purple garlic", "folder": "fb"})
    page = site.open()
    expect(page.locator("#cMailN")).to_have_text("3")
    page.keyboard.press("c")
    card = page.locator(".m-card")
    expect(card).to_contain_text("Which supplier?")
    expect(page.locator(".m-hint")).to_have_count(0)  # nothing sure: no suggestion
    page.keyboard.press("ArrowRight")
    expect(card).to_contain_text("Garlic prices")
    expect(page.locator(".m-hint")).to_contain_text("garden")
    page.keyboard.press("Enter")
    expect(card).to_contain_text("Old report")
    _until(page, lambda: _saved(site, "a1")["folder"] == "fb")


def test_the_tenth_drawer_has_a_key(site):
    for i in range(3, 11):
        site.call("PUT", f"/api/projects/p{i}", site.admin, {"name": f"drawer {i}", "order": i, "cabinet": "cmain"})
        site.call("PUT", f"/api/folders/f{i}", site.admin, {"name": "general", "project": f"p{i}"})
    page = site.open()
    expect(page.locator("#cMailN")).to_have_text("3")
    page.keyboard.press("c")
    page.keyboard.press("ArrowRight")
    expect(page.locator(".m-card")).to_contain_text("Garlic prices")
    page.keyboard.press("Digit0")
    _until(page, lambda: _saved(site, "a1")["folder"] == "f10")


def test_dormant_notes_are_reviewed_in_the_same_screen(site):
    page = site.open()
    expect(page.locator("#cSleepN")).to_have_text("1")  # the electrician; info notes and mail do not count
    page.keyboard.press("d")
    card = page.locator(".m-card")
    expect(card).to_contain_text("Electrician")
    expect(card).to_contain_text("no change for")
    page.keyboard.press("g")
    expect(card).to_contain_text("nothing is dormant")
    _until(page, lambda: _saved(site, "n2")["updatedAt"] > 10**12)
    assert _saved(site, "n2")["status"] == "todo"
    page.keyboard.press("z")
    expect(card).to_contain_text("Electrician")
    page.keyboard.press("f")
    _until(page, lambda: _saved(site, "n2")["status"] == "done")
    page.keyboard.press("z")
    expect(card).to_contain_text("Electrician")  # undo puts it back to sleep, not to « changed today »
    page.keyboard.press("Digit2")
    _until(page, lambda: _saved(site, "n2")["folder"] == "fb")
    page.keyboard.press("Escape")
    expect(page.locator("#cSleep")).to_be_hidden()


def test_search_finds_words_without_accents_in_any_order(site):
    site.call("PATCH", "/api/notes/n2", site.admin, {"title": "Réseau électrique", "body": "Câble du dépôt"})
    page = site.open("/#/f/fa")
    expect(page.locator(".note[data-id=n2] .nt")).to_have_text("Réseau électrique")
    page.locator("#q").fill("cable reseau")
    expect(page.locator("#rows .row")).to_have_count(1)
    page.keyboard.press("Control+k")
    page.locator(".k-in").fill("depot reseau")
    expect(page.locator(".k-row")).to_contain_text("Câble du dépôt")


def test_drawers_and_tabs_from_the_page(site):
    page = site.open()
    expect(page.locator("#cMailN")).to_have_text("3")
    pid = page.evaluate("ndsHub.createProject('  attic   room ', 'cmain')")
    _until(page, lambda: site.board(site.admin)[0].get(pid, {}).get("name") == "attic room")
    _until(page, lambda: [f["project"] for f in site.board(site.admin)[1].values()].count(pid) == 3)
    page.evaluate("p => { ndsHub.renameProject(p, 'attic'); ndsHub.reorderProjects([p, 'pa', 'pb']); }", pid)
    page.evaluate("p => ndsHub.archiveProject(p, true)", pid)
    _until(page, lambda: {k: site.board(site.admin)[0][pid].get(k) for k in ("name", "order", "archived")}
           == {"name": "attic", "order": 0, "archived": True})
    page.evaluate("ndsHub.archiveFolder('fb', true); ndsHub.deleteProject('pa')")
    _until(page, lambda: _saved(site, "n1").get("trashedWith") == "fa" and site.board(site.admin)[1]["fb"].get("archived"))
    page.locator("#toast button").click()  # undo
    _until(page, lambda: not _saved(site, "n1").get("deletedAt"))
    page.evaluate("ndsHub.open('fa')")
    page.locator("#fRen").click()
    page.keyboard.type("quotes")
    page.keyboard.press("Enter")
    _until(page, lambda: site.board(site.admin)[1]["fa"]["name"] == "quotes")
    page.locator("#fDelF").click()
    page.locator("#fDelF").click()
    _until(page, lambda: bool(site.board(site.admin)[1]["fa"].get("deletedAt")))
    page.goto(site.base + "/#/trash")
    row = page.locator(".tf-row")
    expect(row).to_contain_text("quotes")
    row.get_by_role("button", name="Restore").click()
    _until(page, lambda: not _saved(site, "n2").get("deletedAt"))


def test_the_tabs_of_a_new_drawer_wait_for_it(site):
    page = site.open()
    expect(page.locator("#cMailN")).to_have_text("3")
    held = []
    page.route("**/api/projects/*", lambda route: held.append(route))
    pid = page.evaluate("ndsHub.createProject('attic', 'cmain')")
    _until(page, lambda: held)
    page.wait_for_timeout(600)  # time enough for the tabs, if they did not wait
    assert len(site.board(site.admin)[1]) == 3
    held[0].continue_()
    _until(page, lambda: [f["project"] for f in site.board(site.admin)[1].values()].count(pid) == 3)


def test_bold_and_code_are_shown_without_their_marks(site):
    text = "\n".join([
        "This is **not** done: run `a **b** c` now",
        "2**3 and 4**5, a ** b, `alone, **open",
        "- [ ] **bold** task",
        "```sh",
        "- [ ] **raw** <b>x</b>",
        "```",
        "**see https://example.org/x** end",
        "- [ ] first **half",
        "  second** half, then **lost",
        "",
        "found**",
        "``` never closed",
    ])
    site.call("PUT", "/api/notes/md", site.admin, {"title": "Marks", "body": text, "folder": "fa"})
    page = site.open()
    expect(page.locator("#cMailN")).to_have_text("3")
    page.evaluate("t => { const d = document.createElement('div'); d.id = 'md'; document.body.append(d); ndsText.body(d, t, null); }", text)
    rows = page.locator("#md > div")
    assert rows.evaluate_all("r => r.map(x => x.textContent)") == [
        "This is not done: run a **b** c now",
        "2**3 and 4**5, a ** b, `alone, **open",
        "bold task",
        "- [ ] **raw** <b>x</b>",
        "see example.org/x end",
        "first half",
        "  second half, then **lost",
        "\xa0",
        "found**",
        "``` never closed",
    ]
    assert page.locator("#md strong").all_inner_texts() == ["not", "bold", "see example.org/x", "half", "second"]
    assert page.locator("#md code").all_inner_texts() == ["a **b** c"]
    assert page.locator("#md strong a").get_attribute("href") == "https://example.org/x"
    assert page.evaluate("t => ndsText.progress(t)", text) == [0, 2]
    assert page.locator("#md input").first.get_attribute("aria-label") == "bold task"
    ticked = """t => { let out; const d = document.createElement('div'); document.body.append(d); ndsText.body(d, t, s => { out = s; });
        d.querySelectorAll('input')[1].click(); return out; }"""
    # the marks added on screen are not saved
    assert page.evaluate(ticked, text) == text.replace("- [ ] first **half", "- [x] first **half")
    slow = "for (const t of ['**a ', '` ', '**a`', '*']) ndsText.plain(t.repeat(20000 / t.length))"
    assert page.evaluate("() => { const t = performance.now(); " + slow + "; return performance.now() - t; }") < 500
    assert site.board(site.admin)[2]["md"]["body"] == text
