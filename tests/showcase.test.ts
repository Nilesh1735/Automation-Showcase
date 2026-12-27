import { describe, expect, it } from "vitest";
import { sampleBuilds } from "@/lib/sample-builds";
import {
  entryHref,
  hubPageEntries,
  isListed,
  listedEntriesFrom,
  privateHubPaths,
  privateHubPathsFrom,
  publicEntries,
  publicSections,
  type ShowcaseEntry,
  sectionPageAfter,
  sectionsPhraseFrom,
  showcaseEntries,
  showcaseSections,
  visibleSectionsFrom
} from "@/lib/showcase";

function fixture(overrides: Partial<ShowcaseEntry>): ShowcaseEntry {
  return {
    slug: "fixture",
    name: "Fixture Build",
    section: "workflow-automation",
    label: "Our own site",
    description: "A build used only by the tests.",
    screenshot: null,
    liveUrl: "https://example.com/",
    kind: "site",
    tryLive: "Open it and look around.",
    builtWith: "Next.js",
    public: true,
    ...overrides
  };
}

const hiddenClient = fixture({
  slug: "sample-x",
  name: "Secret Client Name",
  label: "Client site",
  section: "crm",
  kind: "sample-build",
  liveUrl: "/showcase/sample-x",
  public: false
});
const fixtures = [fixture({ slug: "one", name: "One", section: "ai-assistants" }), fixture({ slug: "two", name: "Two" }), hiddenClient];

describe("listing rules", () => {
  it("lists only public entries", () => {
    const listed = listedEntriesFrom(fixtures);
    expect(listed.map((entry) => entry.slug)).toEqual(["one", "two"]);
    expect(listed.every((entry) => entry.public)).toBe(true);
  });

  it("never lists a non-public name", () => {
    expect(JSON.stringify(listedEntriesFrom(fixtures))).not.toContain("Secret Client Name");
    expect(JSON.stringify(visibleSectionsFrom(fixtures))).not.toContain("Secret Client Name");
  });

  it("does not list a public entry that is incomplete", () => {
    expect(isListed(fixture({ liveUrl: "" }))).toBe(false);
    expect(isListed(fixture({ description: "" }))).toBe(false);
  });

  it("keeps unlisted sample builds out of search", () => {
    expect(privateHubPathsFrom(fixtures)).toEqual(["/showcase/sample-x"]);
  });

  it("sends outside tools to their own address and sample builds to their page here", () => {
    expect(entryHref(fixture({}))).toBe("https://example.com/");
    expect(entryHref(hiddenClient)).toBe("/showcase/sample-x");
  });
});

describe("section visibility", () => {
  it("hides a section with no public entries", () => {
    const sections = visibleSectionsFrom(fixtures);
    expect(sections.map((section) => section.id)).toEqual(["ai-assistants", "workflow-automation"]);
    expect(visibleSectionsFrom([])).toEqual([]);
  });

  it("gives a section its own page once it has more entries than sectionPageAfter", () => {
    const onPage = visibleSectionsFrom(fixtures, 0);
    expect(onPage.every((section) => section.hasPage)).toBe(true);
    expect(onPage[0]?.href).toBe("/ai-assistants");
    const offPage = visibleSectionsFrom(fixtures, 1);
    expect(offPage.every((section) => !section.hasPage)).toBe(true);
    expect(offPage[0]?.href).toBe("/#ai-assistants");
  });

  it("shows at most three cards per section on the home page", () => {
    const many = Array.from({ length: 5 }, (_, index) => fixture({ slug: `w${index}` }));
    const [section] = visibleSectionsFrom(many);
    expect(section?.entries).toHaveLength(5);
    expect(section?.homeEntries).toHaveLength(3);
  });

  it("notes when a section has sample builds", () => {
    const [section] = visibleSectionsFrom([fixture({ kind: "sample-build", liveUrl: "/showcase/one" })]);
    expect(section?.hasSamples).toBe(true);
    expect(visibleSectionsFrom([fixture({})])[0]?.hasSamples).toBe(false);
  });

  it("names the visible sections in one phrase", () => {
    expect(sectionsPhraseFrom([{ phrase: "AI assistants" }])).toBe("AI assistants");
    expect(sectionsPhraseFrom([{ phrase: "AI assistants" }, { phrase: "CRMs" }])).toBe("AI assistants and CRMs");
    expect(sectionsPhraseFrom([{ phrase: "AI assistants" }, { phrase: "CRMs" }, { phrase: "workflow automation" }])).toBe(
      "AI assistants, CRMs and workflow automation"
    );
  });
});

describe("the real data file", () => {
  it("lists the three own tools and the four sample builds", () => {
    expect(publicEntries().map((entry) => entry.slug)).toEqual([
      "lumanguide",
      "omnicrew-ai",
      "tablenine",
      "assistant",
      "crm",
      "syncnine",
      "workflow"
    ]);
  });

  it("shows the three sections in the brief's order, each with its own page", () => {
    expect(publicSections().map((section) => section.id)).toEqual(["ai-assistants", "crm", "workflow-automation"]);
    expect(sectionPageAfter).toBe(0);
    expect(publicSections().every((section) => section.hasPage)).toBe(true);
  });

  it("uses only the three labels", () => {
    for (const entry of showcaseEntries) expect(["Our own site", "Client site", "Sample build"]).toContain(entry.label);
  });

  it("gives every entry a screenshot with alt text and a known section", () => {
    const ids = showcaseSections.map((section) => section.id);
    for (const entry of showcaseEntries) {
      expect(ids).toContain(entry.section);
      expect(entry.screenshot?.alt.length).toBeGreaterThan(10);
    }
  });

  it("marks LumanGuide as needing a sign-in", () => {
    expect(showcaseEntries.find((entry) => entry.slug === "lumanguide")?.needsSignIn).toBe(true);
  });

  it("gives every sample build in the browser catalogue a page here, and nothing else", () => {
    expect(hubPageEntries().map((entry) => entry.slug)).toEqual(sampleBuilds.map((sample) => sample.slug));
  });

  it("keeps no unlisted pages while every sample build is public", () => {
    expect(privateHubPaths()).toEqual([]);
  });

  it("uses https for outside tools", () => {
    for (const entry of showcaseEntries.filter((item) => item.kind === "site")) expect(entry.liveUrl).toMatch(/^https:\/\//);
  });
});
