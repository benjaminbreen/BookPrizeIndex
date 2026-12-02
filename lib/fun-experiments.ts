/** The live "For fun" experiments, shared by the /fun page and the footer card. */

export type FunPreviewKind = "spectrum" | "galaxy" | "talks" | "llmChoice" | "libraryShelf";

export type FunExperiment = {
  title: string;
  description: string;
  href: string;
  preview: FunPreviewKind;
};

export const LIVE_FUN_EXPERIMENTS: FunExperiment[] = [
  {
    title: "The Chromatic Index",
    description: "Every locally cached cover arranged into a screen-sized spectrum by hue and brightness.",
    href: "/fun/chromatic-index",
    preview: "spectrum",
  },
  {
    title: "The Nonfiction Galaxy",
    description: "A semantic map where nearby books share subjects, topics, people, and ideas.",
    href: "/fun/nonfiction-galaxy",
    preview: "galaxy",
  },
  {
    title: "The LLM's Choice",
    description: "Which books a language model is drawn to, and where that pulls away from public recognition.",
    href: "/fun/llm-choice",
    preview: "llmChoice",
  },
  {
    title: "What Nonfiction Talks About",
    description: "Every argument the corpus makes, one mark per book, placed in the year it was published.",
    href: "/fun/what-nonfiction-talks-about",
    preview: "talks",
  },
  {
    title: "The Library of Congress Shelf",
    description: "Reshelve prize-recognized books by Library of Congress class and call number, from A to Z.",
    href: "/fun/library-of-congress-shelf",
    preview: "libraryShelf",
  },
];

/** The shape of public/fun/previews.json (built by scripts/build-fun-previews.ts). */
export type FunPreviews = {
  spectrum: { covers: string[] };
  galaxy: { dots: number[][] };
  talks: { rows: number[][]; maxRow: number };
  llmChoice: { covers: string[] };
  libraryShelf: { covers: string[] };
};
