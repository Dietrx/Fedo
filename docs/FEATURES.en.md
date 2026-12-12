# What Contra does and which problem it solves

When you scroll a personalised feed, you decide in seconds what deserves your attention, what seems credible and what
you share: a claim feels plausible because it keeps showing up, a video feels authentic because it looks personal, and a
headline pulls the click with fear, urgency or outrage. The question we share is: “While I scroll, how can I tell how a
post is shaping what I perceive?” Within seconds and without a click, Contra shows the strongest persuasion technique
under each post, such as “● Scapegoating +3”, and highlights the words that carry it.

Built first for people who use X regularly in Chrome.

State: 10 December 2026, 7:15 am. Contra (formerly Fedo Shield) is an extension for browsers such as Comet, Chrome, Edge
or Brave. With today's state it ran only in a test browser (Chromium); those browsers are not tested one by one. While you
scroll, it shows how a post is trying to persuade you, checks claims against sources on the web, adds context and counts
what your feed shows you. It speaks English or German, following your browser's language. Its motto is in the product
too: “Techniques, not opinions”.

Contra stays quiet: it never moves a post and never deletes anything. Marks, cards and bars sit in a layer of their own
above the page. Inside the post itself Contra only sets invisible markers (`data-fedo-*`). All you see on the post itself
are the marks in the text and a coloured frame that flashes for about a second when you open the Details or click a
technique. On X it covers two kinds of posts by itself, with a
bar: posts with a possible scam link and mass-produced posts that push a link. Posts that match your own content filter
are covered too, but only if you switch the filter on. One click on “Show” brings the post back. On news sites, “Check for
AI” appears by itself on a large picture when your mouse rests on it. Contra's names and texts in quotation marks appear
exactly like this on screen when Contra is set to English. The lines under “The problem” and the question above are
written in your own words instead.

**What “Status” means:**
- **measured:** counted on a fixed sample. The number and the sample are given each time.
- **checked in the test browser:** the developer watched it run in a real browser (Chromium), on offline test pages that
  imitate X or a news site.
- **checked in automated tests:** the tests in the code pass. Nobody has looked at it in a browser with today's state.
- **built but off:** the code is finished and tested, but switched off.
- **not tested on real X:** this applies to everything in this list. The real X with a login and the live site of
  The Sun refuse the test browser. Firefox and Safari are not tested with today's state either.

The automated tests passed on the morning of 10 December: 1,915 passed and 5 skipped (they only apply when a switch in the
code is set the other way), plus 86 of 86 regression cases.

**The two modes:** “Local” checks with word lists right in your browser, and nothing leaves it. “Cloud” sends the text to
an AI service. Fact-checks, picture checks, context and video only work in “Cloud”. The default is “Local”.

---

## Pillar 1: Live analysis while you scroll

### “Under each post”: dot, name and “Details”

- **The problem:** Some posts make me angry or scared, and only later do I notice why.
- **What Contra does:** Under each post sits a small mark: a coloured dot, the name of the strongest persuasion technique
  and how many more Contra found, for example “● Scapegoating +3”. Other techniques include “Fear framing” (using fear
  to make a point), “Us vs. them” and “Urgency”. Calm posts get a grey dot with no word. If the mark carries a notice,
  such as “Link?” for a suspicious link or “Ad”, it keeps the dot, the number and that word. In calm mode you see only the
  number. Point at the mark and a line unfolds. Click it and the “Details” open: the level, under it a caption such as
  “Persuasion in the wording · techniques found: 4”, percentages, the exact quote from the post and “What it does to
  you”.
- **Where:** X. (Contra also runs on TikTok and Reddit, and on Facebook and Instagram only with a switch. None of that is
  rated here.)
- **Mode:** Local (word lists, instant) and Cloud (an AI service reads the text, which takes a few seconds).
- **Status:** checked in the test browser, today also with the name on the mark. Not tested on real X. Until now the mark
  showed only the number, such as “● 4”; a switch in the code (`REST_NAMES_TECHNIQUE`) brings that back.
- **Limit:** Contra describes how a text tries to persuade, not whether it is true, and the percentages are estimates
  that can be off. A long name ends in “…”. The mark is wider now, so the unfolded line next to it has less room. How
  that feels on X is not measured.

### “Marks in the post text”

- **The problem:** I can't see which words in a post set the mood.
- **What Contra does:** Contra puts a highlighter on loaded words, a wavy line under a claim you can check, and a dotted
  line under advertising or bait. Click a technique in the Details and its words are marked more strongly, and the post
  gets a frame in that technique's colour for about a second.
- **Where:** X and news sites.
- **Mode:** Local and Cloud.
- **Status:** checked in the test browser (today). Not tested on real X.
- **Limit:** “Marks show wording, not whether something is true.” (The product says exactly that.)

### “Contra at the top right”

- **The problem:** I want to see the result without pointing at every post.
- **What Contra does:** A small pill sits at the top right, for example “Contra ● 5 ˅”, and shows the post that is most in
  view. It shows the number, not the technique's name. Click it (or press Alt+Shift+C) and a card pins below it and
  follows you from post to post as you scroll; the × closes it. The first time you pin it, a short tip explains the card,
  and “Got it” closes the tip for good. The card starts folded, with one line (level, strongest techniques). The arrow
  unfolds it, and Contra remembers your choice.
- **Where:** X; on news articles the pill shows “Contra Page ● n”.
- **Mode:** Local and Cloud.
- **Status:** checked in the test browser (today: the pill and the pinned card). Not tested on real X.
- **Limit:** Whether the pill stays clear of the search field on X with a login is still open. It hides in very narrow
  windows, in full screen and behind open dialogs.

---

## Pillar 2: Fact-check

### “Fact-check”

- **The problem:** There's a number in the post, and I don't know if it's right.
- **What Contra does:** One click searches the web for sources on a checkable claim, while the card counts down
  “15 s left”. After about 4 seconds you get a verdict (“Supported by sources”, “Not supported by sources”, “Disputed” or
  “Not checkable”), a short reason in your language, a line such as “How sure the AI is: 99% (a rough estimate)” and up to
  three sources. The links come only from the source notes the search service attaches to its answer, never from text the
  AI writes. Without a source the verdict is always “Not checkable”. Contra tidies the source titles: a date at the start
  is dropped, and a cut-off last letter becomes “…”.
- **How the check reaches the web:** Contra first asks the AI service's ordinary text model and lets it search the web
  itself (the `Responses API` with the `web_search` tool). This route fits into the provider's per-minute limit far more
  often. Only when it fails, or brings no verdict or no source, does the dedicated search model answer as before, within
  the same time limit. At most two checks run at once, and each one ends after 14 seconds at the latest. If the limit
  turns a check away, Contra waits as long as the provider asks and tries again. If it is still turned away, the card
  says “Too many checks in a short time.” A switch in the code (`OPENAI_RESPONSES_SEARCH`) turns the new route off.
- **Where:** Under a post on X, the unfolded line has the “Fact-check” button. It checks the most important claim. In the
  Details, “Checkable claims” lists up to three sentences, each with “Check”. On an article with “Contra Page” at the top
  right, click that pill, unfold the card with the arrow and click “Check” under “Checkable claims”. You can also check a
  marked sentence with a right-click (see below).
- **Mode:** Cloud. In Local mode the card names the exact way there: “open the Contra popup, click the gear, set Analysis
  to Cloud.”
- **Status:** measured with the real AI service on 48 test claims (24 in English, 24 in German): all 48 got an answer from
  the web, and all 48 verdicts were the expected ones (20 supported, 20 not supported, 8 not checkable). A check took 3.8
  seconds on average, none longer than 15. Before this change only 5 of 12 got through, because the search model's limit
  refused the rest. Checked in the test browser: “Check” shows verdict, reason and source links after about 4 seconds, in
  German and in English. Not tested on real X. The “Too many checks in a short time.” message is only checked in automated
  tests. On 10 December also measured on 10 posts the developer wrote in feed style (5 in English, 5 in German, with emojis,
  “BREAKING”, appeals and chatter around the claim): for 8 Contra offered a claim, all 8 got an answer from the web, and 6 of
  them were the expected ones. Of the other two, one was “Disputed” because the sources found disagree, and one was once
  “Not checkable” without a source; repeated four times it came back “Supported by sources”. Here a check took 6.1 seconds
  on average, 9.6 at most. The 48 and the 10 were measured before the AI changed the shape of its answer on 10 December:
  now it writes its reasons with sources first and the verdict last. Measured after that: of 12 of the 48 test claims
  (every fourth), all 12 got an answer from the web and the expected verdict, 4.0 seconds on average, and the false sentence
  about Lake Constance came back as not supported 5 times out of 5 (before: 3 of 5). Real Cloud runs in the browser gave
  the verdict not supported after 3.9 seconds each: in German for Lake Constance (“Von Quellen nicht gestützt”) and in
  English for the Great Wall of China (“Not supported by sources”).
  Since 10 December Contra checks a German date such as “Am 4. Oktober 1990 wurde Deutschland
  wiedervereinigt.” (Germany was reunified on 4 October 1990) with its day; in a real run in the browser the answer was
  “Von Quellen nicht gestützt” (Not supported by sources), because it was 3 October.
- **Limit:** The verdict says what the sources found say, not what is true. The test claims are clean textbook sentences,
  and the 10 messy posts were written by the developer; the fact-check is not measured on real posts from a feed. The
  percentage is the AI's own estimate. A claim in a grey area can get different verdicts on different tries: “honey never
  spoils, edible honey was found in Egyptian tombs” came back over eight answers five times as not supported, twice as
  disputed and once as not checkable. Picking the claim has known gaps: “Berlin ist die Hauptstadt von Deutschland.” is
  not offered by itself, because a single German name does not count as a name yet. A joking tone (“lol”, 😂) drops the
  whole sentence. A verdict word that is not on Contra's list (“das größte Problem”, the biggest problem) can be offered.
  For a sentence without a button: mark it, right-click, “Check with Contra”.

### “Checkable claims”: the concrete statement first

- **The problem:** I want to check the statement that matters, not the shouting around it.
- **What Contra does:** Contra no longer offers appeals and vague accusations such as “WAKE UP: they are hiding it from
  you!” or “Share before it gets deleted!” as claims to check, because the only possible answer would be “Not checkable”.
  An appeal at the start of a sentence is cut off and only the rest counts. Sentences with a name, a number or a date come
  first. An accusation with a number or a date goes to the very end. The “Fact-check” button under the post takes the
  first claim on the list.
- **Where:** X and news articles, in the Details under “Checkable claims”.
- **Mode:** Local and Cloud both find the claims. Checking them needs Cloud.
- **Status:** built and checked in automated tests. Not measured: the English and German word lists are written by hand
  and not tried on real feeds. Not tested on real X.
- **Limit:** An appeal in other words can slip through, and a real statement can be dropped by mistake.

### “Check with Contra” (right-click) and “Fact-check a link or a sentence” (popup)

- **The problem:** I read a sentence somewhere and want to check it without opening ten tabs.
- **What Contra does:** Mark a sentence, right-click and choose “Check with Contra: “…””, and a small “Fact-check” card
  appears on the page with a countdown, a verdict and sources. In the popup, “Fact-check a link or a sentence” opens the
  page “Check something yourself”, where you paste a sentence or a link. Both take the same route to the web as the
  “Fact-check”.
- **Where:** any web page (right-click) and the popup.
- **Mode:** Cloud for the check with sources. A pasted link opens in a new tab; there Contra finds techniques and claims
  in Local mode too, but does not check them against sources.
- **Status:** checked in automated tests, not seen in a browser. The check itself takes the same route as the
  “Fact-check”, which ran in the test browser today. Not tested on real X.
- **Limit:** Marked text is checked as one single statement, at most 600 characters.

---

## Pillar 3: Context

### “Context” (a line in the Details)

- **The problem:** I can't tell at a glance whether a post is about an election, a fundraiser or a court case.
- **What Contra does:** The Details then show a quiet line, for example “Context  Election or referendum · an estimate”.
  There are four kinds: “Election or referendum”, “Call for donations”, “Call to petition, protest or boycott” and
  “Court case or investigation”.
- **Where:** X and news articles, only in the Details.
- **Mode:** Cloud.
- **Status:** measured on 9 December with the real AI service: 16 of 16 test posts recognised correctly, 12 of 12 neutral
  posts left without a line. Nobody has looked at the line in a browser yet. Not tested on real X.
- **Limit:** The line is an AI model's estimate. It appears only when one kind is clearly ahead, and it never names a
  side or an intention.

---

## Pillar 4: Transparency

### “Analysis dashboard” (popup, “Open dashboard”)

- **The problem:** I have no idea what my feed actually shows me every day.
- **What Contra does:** The dashboard counts what Contra analysed: how many posts (“Analyzed”), what share had signals
  (“With signals”, “… of feed”), how often “Heavy use” came up, which techniques and which topics over the months
  (“Your topics”), and the “Advertising you were shown”. Click a technique under “Techniques · click to filter posts” and
  only those posts remain. The “Content filter” and “Panda-Buddy” cards live here too (both further down).
- **Where:** its own tab, time window “Today”, “7 days” or “All”.
- **Mode:** Local and Cloud. The numbers stay in your browser.
- **Status:** checked in automated tests. In the test browser only the content filter's switch was seen today, not the
  rest of the dashboard. Not tested on real X.
- **Limit:** It only counts what Contra analysed in your browser, and “Reset” deletes all numbers. The popup puts it this
  way: “Counts, never a score for your feed.”

---

## More features

### “Check for AI” (on a picture)

- **The problem:** I want to know whether a picture is labelled or stated to be AI-made.
- **What Contra does:** A small “Check for AI” button sits on a picture you have opened. One click counts down
  “Checking … 10”, “9”, “8”. Then you get one of three answers: “Yes: AI-made” only with evidence (the platform's label, a
  statement in the post, a Community Note, a caption, or a generator's mark such as “Grok” that both of the model's looks
  read), “Probably AI” or “Cannot tell from looks”, never “real”. “Details” shows the evidence, what the picture shows and
  any text in it.
- **Where:** X (click a picture, then in X's own picture view), news sites (let the mouse rest on a large picture),
  anywhere with the right-click “Check with Contra: is this picture AI?”, and in the popup with “Check a picture for AI”
  (drop the picture in).
- **Mode:** Cloud. In Local mode you only get a “Yes” when the post says so itself, otherwise “Picture check needs Cloud
  mode”.
- **Status:** measured on 120 pictures from Wikimedia Commons: of 50 AI-made pictures, 3 got “Yes: AI-made”, 5 “Probably
  AI” and 42 “Cannot tell from looks”. None of 50 ordinary real photos was flagged, and 1 of 20 unusual real photos got
  “Probably AI”. Checked in the test browser (today). Not tested on real X, including its picture view.
- **Limit:** Contra cannot spot most AI pictures from their looks. So “Cannot tell from looks” does not mean the picture is
  real.

### “News sites, automatically”

- **The problem:** News articles try to persuade too, not just posts.
- **What Contra does:** On the front page, the same small mark as on X sits under the article cards. On an article page
  Contra reads the whole article, the pill at the top right shows “Contra Page ● n”, and a click shows the card with the
  result.
- **Where:** www.thesun.co.uk runs by itself. Other sites only through “Check this page”.
- **Mode:** Local and Cloud. In Cloud mode the article's text goes to the AI service without a click.
- **Status:** checked in the test browser (on an earlier day, without a login and before the cookie consent). Today the
  live site refuses the test browser. The mark with the technique's name is not tested on the front page's narrow cards.
- **Limit:** Nobody has checked The Sun after the cookie consent, or members-only articles.

### “Listening to the video” (video posts)

- **The problem:** People talk in videos, and nobody reads along.
- **What Contra does:** When a video plays with sound, Contra listens, turns the speech into text and checks it like a
  post. The mark shows an ear with a countdown, for example “6s”. The unfolded line says “next result in 6s”.
- **Where:** videos in the X feed.
- **Mode:** Cloud.
- **After the video (new on 10 Dec):** When Contra found something, the mark says “Learn more”. A click opens the
  details with the section “Video and text”: which technique is in the text that comes with the video, which is said in
  the video and which is shown in the picture. Contra compares the wording only; it does not check whether the text
  describes the video correctly. Nothing opens by itself, nothing lies over the video.
- **“In the video” (new on 12 Dec):** In the details, a cheap AI model writes short lines while Contra listens: what the
  video is about, and for every marked moment one sentence on what the words do. At the end everything stays readable.
  Below it always: “Written by an AI from what Contra heard. It can contain errors and says nothing about whether it is
  true.” Seen on 12 Dec in the test browser with the real AI service.
- **Status:** checked in automated tests and, on the evening of 10 Dec, seen in the test browser on a rebuilt page with
  the real AI service (every sentence heard, “Learn more” and the section appear, the post does not move). Not tested on
  real X.
- **Limit:** Contra does not listen to muted videos (“Unmute the video to analyze the speech”), and it listens to at most
  180 seconds per video and 60 minutes per day. When it heard only a part (pause, scrolled away), it says “Video heard up
  to 00:04” instead of “Whole video analyzed”. Contra does not check whether a video is AI-made; it only shows a platform
  label or a statement in the post. Details: `docs/KONZEPT-VIDEO-UND-KI-ERKENNUNG.md` (German).

### “Check this page” (popup)

- **The problem:** On a site where Contra doesn't run by itself, I still want to know what's going on.
- **What Contra does:** One click in the popup starts a countdown, for example “15 s left · 1 of 8 checked”. Then the popup
  shows the result: how many posts were checked, how many had signals and which techniques came up most.
- **Where:** any ordinary web page.
- **Mode:** Local and Cloud.
- **Status:** checked in automated tests, not seen in a browser.
- **Limit:** It checks what is on the screen and just below it, not the whole page, and a fact-check only starts when you
  click.

### The popup (the Contra icon in the toolbar)

- **The problem:** I want to see quickly what Contra found on this page, and set everything in one place.
- **What Contra does:** At the top it says “This page: n analysed · m with signals”, below it the buttons “Check this
  page”, “Fact-check a link or a sentence”, “Check a picture for AI” and “Open dashboard”, plus the short guide “How to
  use Contra”. When a content filter is on, a line under the first one says, for example, “1 content filter on · 3
  covered on this page”; clicking it opens the filter in the dashboard. Along the top sit the language, the gear for
  “Settings” and, at the far right, the switch that turns Contra on and off. It has no label; hovering shows “Enabled”.
- **Where:** on every page.
- **Mode:** applies to both.
- **Status:** checked in automated tests, not seen in a browser with today's state.
- **Limit:** Contra cannot start on browser pages or in extension stores.

### “Analysis”: “Local” or “Cloud”

- **The problem:** I don't want an extension sending everything I read somewhere.
- **What Contra does:** “Local” is the default: Contra checks with word lists right in your browser, and nothing leaves
  it. With “Cloud” an AI service reads the text, and only then do fact-checks, picture checks, context and video work.
- **Where:** popup, gear, the row “Analysis (Cloud = AI service on the internet)”.
- **Mode:** this is where you set it.
- **Status:** checked in automated tests, not looked at separately in a browser.
- **Limit:** In Cloud mode the text goes to the AI service. For posts on X, the web addresses of up to two pictures go
  along and the provider loads them itself. On news sites only the text goes along while you scroll, also for a video
  there: neither still frames nor sound. “Check for AI” sends a reduced copy of the picture, sometimes only its web
  address. For videos on X and the other platforms the sound goes, and still frames go along so that Contra can read text
  shown in the video. A fact-check sends the page address without anything after a “?” or “#”, because an invite or
  access code, for example, can sit there.

### “Content filter” (dashboard)

- **The problem:** There are topics I don't want to see right now, without anything being deleted or reported.
- **What Contra does:** The dashboard has a “Content filter” card with three switches: “Politics”, “War and conflict” and
  “Possible scam and phishing links”. Politics and war stay off until you switch them on. The third is the same switch as
  in the popup and is on from the start. Over a matching post Contra lays a quiet bar in its own layer, for example
  “Covered by your filter: Politics”, with a “Show” button. One click shows the post. Nothing is deleted or reported, and
  the post underneath keeps its size and place. While a post is covered, Contra's card and the pill at the top right say only that
  one line, nothing about the author, the words or the techniques. The dashboard card also counts how many analysed
  posts in the chosen time window matched each category.
- **Built but off:** Two more categories, “Sexual content” and “Calls to violence or dehumanising language”, are
  finished but switched off and not shown in the dashboard, because they are not measured on the real AI model
  (`ASK_FILTER = false`). A switch in the code turns the whole filter off (`CONTENT_FILTER`).
- **Where:** X and the front pages of news sites. An article you open is never covered. Scam links are covered on X only.
- **Mode:** Local (short word lists, instant) and Cloud (an AI model also reads the text; it can lift a wrong cover or
  cover a post the word lists missed).
- **Status:** checked in the test browser (today: the cover, “Show” and the switch in the dashboard). Not measured. Not
  tested on real X.
- **Limit:** Word lists can be wrong, so a post can be covered by mistake or missed. In Cloud mode, if only the AI model
  finds a match, a post you can already see usually stays uncovered; a bar should never drop onto a post you are reading.
  The cover is for the eye only: a screen reader still reads the post aloud, and with the keyboard “Show” comes last, at
  the very end of the page.

### “Panda-Buddy” (prototype, dashboard)

- **The problem:** I want to sense at a glance how charged the post in front of me is, without reading numbers.
- **What Contra does:** A little panda peeks over Contra's pinned card at the top right, with two paws on its edge. It
  stays relaxed on calm posts, turns attentive while Contra reads and at a medium level, and goes wide-eyed at a high
  level. When a new post comes into view, it nods once. Every movement plays once and then stops; if you turn on “reduce
  motion” in your system, it stands still. It never takes a click from you, and it stays calm on a covered post.
- **Where:** only on the pinned card (click “Contra” at the top right), with “Under each post” chosen and “Contra at the
  top right” switched on.
- **Mode:** applies to both.
- **Status:** prototype, off by default: you switch it on in the dashboard on the “Panda-Buddy” card. Checked in the test
  browser (today). Not tested on real X. A switch in the code (`PANDA_ON`) removes it completely.
- **Limit:** It shows only the level the card already shows, nothing new. If there is no room above the card, it stays
  behind it.

### “Language”: English and German

- **The problem:** I want Contra in my language, and my feed is half English, half German.
- **What Contra does:** Contra speaks English or German. The default is “Automatic”: your browser's language if it is
  English or German, otherwise English. You switch it at the top of the popup. It applies to the popup, the results on
  the page, the dashboard, the page “Check something yourself”, the right-click menu and the text the AI writes (such as
  the reason in a fact-check). Posts and quotes stay in their own language. The word lists know English and German.
- **Where:** everywhere.
- **Mode:** applies to both.
- **Status:** seen in the test browser today in both languages for the fact-check. Automated tests check that each
  language has every text. The fact-check is measured in English and German (24 claims each, see above). Not tested on
  real X.
- **Limit:** There are no other languages, and the word lists in Local mode only know English and German.

### Simpler at first sight

- **The problem:** The first time, I don't immediately get what the dot, the number and the card mean.
- **What Contra does:** Four trial walk-throughs as a first-time user, in German and English, led to ten small changes.
  Among them: the one-time tip when you first pin the card is shorter, and its “Got it” button looks like a button. Under
  the level in the Details, a caption says what the number counts (“Persuasion in the wording · techniques found: 4”).
  The fact-check says “How sure the AI is: 99% (a rough estimate)”. In Local mode it names the exact way to Cloud. The
  explanation line for the marks wraps instead of being cut off. The “Content filter” card opens with a shorter text, and
  the note for screen readers now sits below the switches. The English texts say “Click” instead of “Press”, for example
  “Click the dot under a post for Details.”
- **Where:** Details, the card at the top right, the fact-check, the dashboard.
- **Mode:** applies to both.
- **Status:** built and checked in automated tests. Not measured whether newcomers find their way faster. Not tested on
  real X.
- **Limit:** This is polish, not a new feature. A few English texts still say “press”, such as the guide in the popup.
  The same guide still describes the mark as a number, not by the technique's name.

---

## Problem → feature

| Problem | Feature |
|---|---|
| A post makes me angry or scared, and I don't notice how. | “Under each post” with “Details” and “What it does to you” |
| I want to see at a glance which technique a post uses. | the mark with the name, such as “● Scapegoating +3” |
| I can't see which words set the mood. | “Marks in the post text” |
| I want the result without pointing at every post. | “Contra at the top right” |
| There's a number, and I don't know if it's right. | “Fact-check” (48 of 48 test claims got the expected verdict; clean test sentences, not measured on real posts; 3.8 s on average) |
| I want to check the statement, not the shouting around it. | “Checkable claims”, the concrete one first |
| I want to check a sentence anywhere on the web. | “Check with Contra”, “Fact-check a link or a sentence” |
| I can't tell at a glance what a post is about. | “Context” |
| I don't know what my feed shows me every day. | “Analysis dashboard” |
| I want to know whether a picture is labelled or stated to be AI-made. | “Check for AI” (says Yes only with evidence; it cannot spot most AI pictures from their looks) |
| News articles try to persuade too. | “News sites, automatically”, “Check this page” |
| People talk in videos, and nobody reads along. | “Listening to the video” |
| I don't want everything I read to go somewhere. | “Analysis”: “Local” |
| There are topics I don't want to see right now. | “Content filter”: “Politics”, “War and conflict”, “Possible scam and phishing links” |
| I want to sense a post's mood without reading numbers. | “Panda-Buddy” (prototype, off by default) |
| I want Contra in English or German. | “Language” |
| The first time, I don't get the signs right away. | Simpler at first sight (polish) |

---

## What Contra does not do

- **It does not tell you whether a post is true.** The mark describes how a text tries to persuade. The fact-check says
  what the sources it found say, and it is measured only on clean test claims, not on real posts.
- **It does not judge people, opinions or intentions.** It names techniques, never camps or motives.
- **It does not delete, report or move any post.** Every cover sits in Contra's own layer and goes away with one click.
  Inside the post it only sets invisible markers; all you see there are the marks in the text and the short frame after
  a click.
- **It cannot spot most AI pictures from their looks,** and it never says “real”.
- **It keeps no log outside your browser.** Which posts it analysed (author, link and the start of the text) is kept only
  in your browser; you see it in the dashboard. In Cloud mode, though, the text of those posts goes to the AI service.
- **The content filter does not judge pictures or videos,** only text. It does not filter sexual content or calls to
  violence yet.
- **Without “Cloud” there is no fact-check, no picture check, no context and no video.** Contra never listens to muted
  videos.
- **It is not tested on real X.** The real X with a login and the live site of The Sun refuse the test browser. Firefox,
  Safari and the new mark on narrow cards are not tested with today's state.
- **It is not ready to hand out.** The key for the AI service is inside every build. Never share the build folders
  (`dist`, `dist-firefox`, `dist-safari`) or the folder Fedo-Shield-Comet in your user folder.
