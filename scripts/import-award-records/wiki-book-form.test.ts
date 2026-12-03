import assert from "node:assert/strict";
import test from "node:test";
import {
  type WikiArticle,
  bookFormsFromArticles,
  classifyBookArticle,
  findTitleFormInAuthorArticle,
  leadFirstSentence,
  wikiLinkTarget,
  wikipediaUrl,
} from "./wiki-book-form";

const novel = `{{Short description|1954 novel by Kingsley Amis}}
{{Infobox book
| name = Lucky Jim
| author = [[Kingsley Amis]]
| genre = [[Campus novel]]
| publisher = [[Victor Gollancz Ltd|Gollancz]]
}}
'''''Lucky Jim''''' is a novel by [[Kingsley Amis]], first published in 1954 by [[Victor Gollancz]].<ref>{{cite web|title=x}}</ref> It was Amis's first novel.

== Plot ==
Jim Dixon is a junior lecturer.`;

const film = `{{Infobox film
| name = The Last King of Scotland
| based_on = {{based on|''The Last King of Scotland''|Giles Foden}}
}}
'''''The Last King of Scotland''''' is a 2006 historical drama film directed by Kevin Macdonald, adapted from [[Giles Foden]]'s 2000 novel.`;

const memoir = `'''''Birdgirl''''' is a 2022 [[memoir]] by British ornithologist Mya-Rose Craig.`;
const nonfictionBook = `{{Infobox book | author = Alice Albinia | genre = }}
'''''Empires of the Indus: The Story of a River''''' is a non-fiction book by Alice Albinia published in 2008.`;
const poems = `{{Infobox book | author = [[Ted Hughes]] | genre = [[Poetry]] }}
'''''The Hawk in the Rain''''' is the first collection of poems by [[Ted Hughes]], published in 1957.`;
const play = `{{Infobox play | name = Tussy | writer = Someone }}
'''''Tussy''''' is a 1971 play by Michael Hastings.`;
const initials = `{{Infobox book | genre = }}
'''''Innocents''''' is a 1947 collection of short stories by A. L. Barker. It won a prize.`;
const conflicting = `{{Infobox book | author = Jane Doe | genre = [[Memoir]] }}
'''''Two Lives''''' is a 2001 novel by Jane Doe.`;
const disambiguation = `'''The Impressionist''' may refer to:
* ''[[The Impressionist (novel)]]'', a 2002 novel by Hari Kunzru
* ''[[The Impressionist (film)]]''`;

test("classifyBookArticle reads the infobox and the lead's head noun", () => {
  assert.equal(classifyBookArticle(novel), "fiction");
  assert.equal(classifyBookArticle(memoir), "nonfiction");
  assert.equal(classifyBookArticle(nonfictionBook), "nonfiction");
  assert.equal(classifyBookArticle(poems), "poetry");
  assert.equal(classifyBookArticle(play), "drama");
  assert.equal(classifyBookArticle(initials), "fiction");
});

test("classifyBookArticle refuses films, disambiguation pages and disagreeing signals", () => {
  assert.equal(classifyBookArticle(film), undefined);
  assert.equal(classifyBookArticle(film, { author: "Giles Foden" }), undefined);
  assert.equal(classifyBookArticle(disambiguation), undefined);
  assert.equal(classifyBookArticle(conflicting), undefined);
});

test("classifyBookArticle with an author requires the article to name that author", () => {
  assert.equal(classifyBookArticle(novel, { author: "Kingsley Amis" }), "fiction");
  assert.equal(classifyBookArticle(novel, { author: "Martin Amis" }), "fiction"); // surname only
  assert.equal(classifyBookArticle(novel, { author: "Francis King" }), undefined);
  assert.equal(classifyBookArticle(initials, { author: "A. L. Barker" }), "fiction");
});

test("leadFirstSentence skips templates and does not stop at initials", () => {
  assert.equal(leadFirstSentence(initials), "SUBJECT is a 1947 collection of short stories by A. L. Barker.");
  assert.equal(leadFirstSentence(novel), "SUBJECT is a novel by Kingsley Amis, first published in 1954 by Victor Gollancz.");
});

const authorArticle = `{{Infobox writer | name = Jane Doe | notable_works = ''Fiction Prize Winner'' }}
'''Jane Doe''' (born 1970) is an English writer and poet. Her debut novel, ''Winter Animals'' (2024), won a [[Somerset Maugham Award]].
She received the Jerwood Fiction Prize for ''Lolito''. Her first collection of essays, ''Time of Arrival'', appeared in 1964.
''Dark Glasses'' (1984), a collection of poems, followed. Her verse novel ''The Broken Word'' was praised.
Her novel ''Mixed Up'' was later reissued as her memoir ''Mixed Up''.`;

test("findTitleFormInAuthorArticle needs a form noun right beside the title", () => {
  assert.deepEqual(findTitleFormInAuthorArticle(authorArticle, "Winter Animals"), { form: "fiction", phrase: "Her debut novel" });
  assert.deepEqual(findTitleFormInAuthorArticle(authorArticle, "Time of Arrival"), { form: "nonfiction", phrase: "Her first collection of essays" });
  assert.deepEqual(findTitleFormInAuthorArticle(authorArticle, "Dark Glasses"), { form: "poetry", phrase: "a collection of poems" });
  // A prize name is not a statement of form.
  assert.equal(findTitleFormInAuthorArticle(authorArticle, "Lolito"), undefined);
  // Mixed forms in one phrase, or mentions that disagree, give nothing.
  assert.equal(findTitleFormInAuthorArticle(authorArticle, "The Broken Word"), undefined);
  assert.equal(findTitleFormInAuthorArticle(authorArticle, "Mixed Up"), undefined);
  // Titles only in the infobox are not used, and absent titles give nothing.
  assert.equal(findTitleFormInAuthorArticle(authorArticle, "Fiction Prize Winner"), undefined);
  assert.equal(findTitleFormInAuthorArticle(authorArticle, "Not Mentioned"), undefined);
});

test("wikiLinkTarget reads links and sortname templates", () => {
  assert.equal(wikiLinkTarget("''[[Metroland (novel)|Metroland]]''"), "Metroland (novel)");
  assert.equal(wikiLinkTarget("''[[Lucky Jim]]''"), "Lucky Jim");
  assert.equal(wikiLinkTarget("''{{sortname|1=The|2=Rachel Papers|nolink=|link=The Rachel Papers (novel)}}''"), "The Rachel Papers (novel)");
  assert.equal(wikiLinkTarget("''{{sortname|1=The|2=Hawk in the Rain|nolink=}}''"), "The Hawk in the Rain");
  assert.equal(wikiLinkTarget("''{{sortname|1=A|2=Way of Looking|nolink=1}}''"), undefined);
  assert.equal(wikiLinkTarget("''Innocents''"), undefined);
  assert.equal(wikiLinkTarget("{{sortname|last=Barker|first=A. L.}}"), "A. L. Barker");
  assert.equal(wikiLinkTarget("{{sortname|last=King|first=Francis|dab=novelist}}"), "Francis King (novelist)");
  assert.equal(wikiLinkTarget("{{sortname|last=Hastings|first=Max|link=}}"), "Max Hastings");
  assert.equal(wikiLinkTarget("{{sortname|Charlotte|Bacon|Charlotte Bacon (author)}}"), "Charlotte Bacon (author)");
  assert.equal(wikiLinkTarget("{{sortname|last=Paine|first=Tom|nolink=1}}"), undefined);
});

test("bookFormsFromArticles marks missing and redirected-away targets unusable", () => {
  const article = (target: string, extra: Partial<WikiArticle>): WikiArticle => ({
    target,
    title: target,
    url: wikipediaUrl(target),
    missing: false,
    redirectedAway: false,
    ...extra,
  });
  const articles = new Map<string, WikiArticle>([
    ["Lucky Jim", article("Lucky Jim", { wikitext: novel })],
    ["Some Book", article("Some Book", { title: "Some Author", url: wikipediaUrl("Some Author"), redirectedAway: true, wikitext: "'''Some Author''' is a novelist." })],
    ["Red Link", article("Red Link", { missing: true })],
  ]);
  const forms = bookFormsFromArticles(
    [{ target: "Lucky Jim", author: "Kingsley Amis" }, { target: "Some Book" }, { target: "Red Link" }, { target: "Never Fetched" }],
    articles,
  );
  assert.deepEqual(forms.get("Lucky Jim"), { usable: true, url: "https://en.wikipedia.org/wiki/Lucky_Jim", form: "fiction" });
  assert.deepEqual(forms.get("Some Book"), { usable: false, url: "https://en.wikipedia.org/wiki/Some_Author" });
  assert.equal(forms.get("Red Link")?.usable, false);
  assert.deepEqual(forms.get("Never Fetched"), { usable: false });
  assert.equal(wikipediaUrl("What Price Liberty?"), "https://en.wikipedia.org/wiki/What_Price_Liberty%3F");
  assert.equal(wikipediaUrl("First Love, Last Rites"), "https://en.wikipedia.org/wiki/First_Love%2C_Last_Rites");
});

test("an alternative-history genre does not count as nonfiction history", () => {
  const article = `{{Infobox book
|author    = [[Philip Roth]]
|genre     = [[Counterfactual history|Alternative history]]
}}
'''''The Plot Against America''''' is a novel by [[Philip Roth]] published in 2004.`;
  assert.equal(classifyBookArticle(article, { author: "Philip Roth" }), "fiction");
  const history = `{{Infobox book | author = [[Simon Schama]] | genre = [[History]] }}
'''''Citizens''''' is a history of the French Revolution by [[Simon Schama]].`;
  assert.equal(classifyBookArticle(history, { author: "Simon Schama" }), "nonfiction");
});
