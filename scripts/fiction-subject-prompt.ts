import { llmCostUsd, QUERY_REASONING_EFFORT, type LlmModelId } from "../lib/llm-models";

/**
 * Prompt and response schema for classifying fiction into genres (subjects) and
 * secondary-only tags. Written against the hand labels in sources/gold/ and
 * scored with `npm run gold:eval`; subjects:classify will use it for fiction once
 * calibration settles.
 */
export type FictionOption = { name: string; description: string };

export type FictionClassification = {
  primarySubject: string;
  secondarySubjects: string[];
  tags: string[];
  confidence: "high" | "medium" | "low";
  rationale: string;
};

/** A hand-labelled book shown to the model as a worked example of the editor's judgement. */
export type FictionExample = { title: string; authors: string[]; year?: number; primary: string; secondary: string[]; tags: string[] };

export function fictionExampleLines(examples: FictionExample[]) {
  return examples.map((example) => {
    const parts = [`primary ${example.primary}`];
    if (example.secondary.length) parts.push(`secondary ${example.secondary.join(", ")}`);
    if (example.tags.length) parts.push(`tags ${example.tags.join(", ")}`);
    return `- ${example.title} (${example.authors.join(", ")}${example.year ? `, ${example.year}` : ""}): ${parts.join("; ")}`;
  });
}

export function fictionSystemPrompt(examples: FictionExample[] = []) {
  return [
    "You classify prize-recognized fiction for a book prize index. From the lists provided, choose one primarySubject, up to two secondarySubjects, and zero to three tags. Never invent names.",
    "Choosing the primary subject:",
    "- Ask how the book is chiefly read: the shelf a knowledgeable bookseller would put it on.",
    "- Historical Fiction is primary when the main draw is immersion in a recreated past world: its events, people, and texture are what the book is about. The setting need not predate the author's lifetime. A novel set in the past stays Literary Fiction, with Historical Fiction as a secondary, when it is formally ambitious (fragmented, multi-voiced, essayistic, built on documents) or when the past is the occasion for an inner, moral, or philosophical story. A novel set within a generation of when it was written is rarely Historical Fiction.",
    "- For novels set in roughly their own time, choose between Literary Fiction and Contemporary Fiction. Literary Fiction when the book is distinguished by ambitious style, structure, or ideas: an experimental form, an unusual voice, allegorical or philosophical reach. Contemporary Fiction for realist novels whose draw is their characters, families, relationships, and social world, told straightforwardly. Prize recognition alone does not make a book Literary Fiction.",
    "- A genre is primary when the book is read as that genre: a detective novel or thriller, science fiction or fantasy, a horror novel, a war novel, or a multi-generational family saga. A literary or contemporary novel that only uses genre materials (a killing, a speculative premise, a haunting, a darkly gothic mood) keeps its literary or contemporary primary, with the genre as a secondary. Comic & Satirical Fiction is primary only for books read mainly as comic novels or satires; a literary novel with a comic tone keeps its literary primary.",
    "- Short Stories & Novellas is primary for collections of separate stories and for standalone novellas. Linked stories that read as one book, and novels told in fragments, take their genre instead.",
    "Secondary subjects: add one only when a reader browsing that genre's page would expect to find this book there. Most books need zero or one.",
    "Tags: add one only when the supplied text clearly supports it.",
    "Judge from the supplied text. Confidence: high when the choice is clear; medium when two primaries are about equally plausible; low when the text is thin.",
    "Return compact JSON with primarySubject, secondarySubjects, tags, confidence, and a one-sentence rationale.",
    ...(examples.length
      ? ["The index's editor labelled these books by hand. Where the rules above leave room for judgement, follow the editor's pattern:", ...fictionExampleLines(examples)]
      : []),
  ].join("\n");
}

export function fictionUserContent(bookText: string, subjects: FictionOption[], tags: FictionOption[]) {
  return JSON.stringify({ book: bookText, subjects, tags });
}

export function fictionResponseFormat(subjects: FictionOption[], tags: FictionOption[]) {
  const subjectNames = subjects.map((subject) => subject.name);
  return {
    type: "json_schema",
    name: "fiction_subjects",
    strict: true,
    schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        primarySubject: { type: "string", enum: subjectNames },
        secondarySubjects: { type: "array", items: { type: "string", enum: subjectNames }, maxItems: 2 },
        tags: { type: "array", items: { type: "string", enum: tags.map((tag) => tag.name) }, maxItems: 3 },
        confidence: { type: "string", enum: ["high", "medium", "low"] },
        rationale: { type: "string" },
      },
      required: ["primarySubject", "secondarySubjects", "tags", "confidence", "rationale"],
    },
  } as const;
}

/** Drops repeats, the primary itself, and anything off the lists from a model answer. */
export function cleanFictionClassification(answer: FictionClassification, subjects: FictionOption[], tags: FictionOption[]): FictionClassification {
  const subjectNames = new Set(subjects.map((subject) => subject.name));
  const tagNames = new Set(tags.map((tag) => tag.name));
  return {
    ...answer,
    secondarySubjects: [...new Set(answer.secondarySubjects)].filter((name) => subjectNames.has(name) && name !== answer.primarySubject).slice(0, 2),
    tags: [...new Set(answer.tags)].filter((name) => tagNames.has(name)).slice(0, 3),
    rationale: answer.rationale.slice(0, 400),
  };
}

/** One call to the OpenAI Responses API, retried on rate limits and server errors. */
export async function requestFictionClassification(model: LlmModelId, systemPrompt: string, userContent: string, format: ReturnType<typeof fictionResponseFormat>) {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      body: JSON.stringify({
        model,
        ...(QUERY_REASONING_EFFORT[model] ? { reasoning: { effort: QUERY_REASONING_EFFORT[model] } } : {}),
        input: [{ role: "system", content: systemPrompt }, { role: "user", content: userContent }],
        text: { format },
      }),
    });
    if (response.ok) {
      const json = (await response.json()) as { output_text?: string; output?: Array<{ content?: Array<{ text?: string }> }>; usage?: { input_tokens?: number; output_tokens?: number } };
      const text = json.output_text ?? json.output?.flatMap((item) => item.content ?? []).map((item) => item.text ?? "").join("") ?? "";
      return { result: JSON.parse(text) as FictionClassification, cost: llmCostUsd(model, json.usage?.input_tokens ?? 0, json.usage?.output_tokens ?? 0) };
    }
    if (attempt >= 4 || (response.status !== 429 && response.status < 500)) throw new Error(`OpenAI ${response.status}: ${(await response.text()).slice(0, 300)}`);
    await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
  }
}
