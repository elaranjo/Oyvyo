import { expect, it } from "vitest";
import { matchingEvidence, rememberEvidence, type SourceEvidence } from "../attachments/evidence";
import type { AttachmentFile } from "../attachments/store";

const file = (id: string): AttachmentFile => ({
  info: { id, kind: "pdf", mode: "text", name: "ficha.pdf", size: 3 },
  data: Buffer.from("pdf"),
  lifetime: new AbortController()
});
it("keeps conflicting namesakes, locations and partial coverage bound to immutable source versions", () => {
  const a = file("a"),
    b = file("b");
  const date: SourceEvidence = {
    version: 1,
    sourceId: "a",
    partDigest: "first",
    page: 2,
    mode: "text",
    partial: true,
    question: "Qual o prazo?",
    quote: "Prazo 17/09",
    observation: "17/09",
    facts: [{ label: "Prazo", value: "17/09" }]
  };
  rememberEvidence(a, date);
  rememberEvidence(b, date);
  expect(matchingEvidence(b, "text")).toEqual([]);
  rememberEvidence(b, {
    ...date,
    sourceId: "b",
    partDigest: "second",
    quote: "Prazo 18/09",
    observation: "18/09",
    facts: [{ label: "Prazo", value: "18/09" }]
  });
  expect(matchingEvidence(a, "text", [2])).toEqual([date]);
  expect(matchingEvidence(b, "text", [2])[0].observation).toBe("18/09");
  expect(matchingEvidence(a, "visual", [2])).toEqual([]);
  expect(matchingEvidence(a, "text", [1])).toEqual([]);
  a.lifetime.abort();
  expect(matchingEvidence(a, "text")).toEqual([]);
});
