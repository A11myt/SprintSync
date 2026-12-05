import { describe, expect, it } from "vitest";
import {
  applyMention, findMentions, mentionQueryAt, splitMentions, suggestMentions,
} from "../mentions";

const users = ["anna", "ann", "anna maria", "Bob", "bob", "jason"];

describe("findMentions", () => {
  it("finds known usernames after @", () => {
    expect(findMentions("@jason can you check? cc @anna", users)).toEqual(["jason", "anna"]);
  });

  it("prefers the longest username and respects name boundaries", () => {
    expect(findMentions("ping @anna maria", users)).toEqual(["anna maria"]);
    expect(findMentions("ping @annabel", users)).toEqual([]);
    expect(findMentions("ping @ann, @anna", users)).toEqual(["ann", "anna"]);
  });

  it("ignores unknown names, e-mail addresses and dotted continuations", () => {
    expect(findMentions("@nobody here", users)).toEqual([]);
    expect(findMentions("mail jason@anna.de", users)).toEqual([]);
    expect(findMentions("see @anna.dev", users)).toEqual([]);
    expect(findMentions("@@anna", users)).toEqual([]);
  });

  it("accepts punctuation after a mention", () => {
    expect(findMentions("thanks @anna.", users)).toEqual(["anna"]);
    expect(findMentions("(@jason)", users)).toEqual(["jason"]);
    expect(findMentions("@jason:\n@anna!", users)).toEqual(["jason", "anna"]);
  });

  it("matches case-insensitively but prefers the exact case", () => {
    expect(findMentions("@BOB", users)).toEqual(["Bob"]);
    expect(findMentions("@bob @Bob", users)).toEqual(["bob", "Bob"]);
    expect(findMentions("@JASON", users)).toEqual(["jason"]);
  });

  it("returns each user once", () => {
    expect(findMentions("@anna @anna @anna", users)).toEqual(["anna"]);
  });

  it("handles empty user lists and texts without @", () => {
    expect(findMentions("@anna", [])).toEqual([]);
    expect(findMentions("no mention", users)).toEqual([]);
  });
});

describe("splitMentions", () => {
  it("keeps the full text and marks mentions", () => {
    const text = "hi @anna, see @nobody and @jason";
    const segs = splitMentions(text, users);
    expect(segs.map(s => s.text).join("")).toBe(text);
    expect(segs.filter(s => s.mention)).toEqual([
      { text: "@anna", mention: "anna" },
      { text: "@jason", mention: "jason" },
    ]);
  });

  it("returns no segments for an empty text", () => {
    expect(splitMentions("", users)).toEqual([]);
  });
});

describe("autocomplete", () => {
  it("detects the mention being typed at the caret", () => {
    expect(mentionQueryAt("hello @an", 9)).toEqual({ start: 6, query: "an" });
    expect(mentionQueryAt("@", 1)).toEqual({ start: 0, query: "" });
    expect(mentionQueryAt("mail a@b", 8)).toBeNull();
    expect(mentionQueryAt("@anna\nnext", 10)).toBeNull();
    expect(mentionQueryAt("no at", 5)).toBeNull();
  });

  it("suggests prefix matches first, then substring matches, without the author", () => {
    expect(suggestMentions("an", users)).toEqual(["ann", "anna", "anna maria"]);
    expect(suggestMentions("son", users)).toEqual(["jason"]);
    expect(suggestMentions("", ["b", "a", "me"], "me")).toEqual(["a", "b"]);
    expect(suggestMentions("anna m", users)).toEqual(["anna maria"]);
    expect(suggestMentions("", users, undefined, 2)).toHaveLength(2);
  });

  it("replaces the typed query with the username and a space", () => {
    const text = "hi @an how are you";
    const q = mentionQueryAt(text, 6)!;
    expect(applyMention(text, 6, q, "anna maria")).toEqual({
      text: "hi @anna maria how are you", caret: 15,
    });
    expect(applyMention("@j", 2, { start: 0, query: "j" }, "jason")).toEqual({ text: "@jason ", caret: 7 });
  });
});
