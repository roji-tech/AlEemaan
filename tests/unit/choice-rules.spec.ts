import { test, expect } from "@playwright/test";
import { addPrevious, choiceKey, copyChoices, limitWarning } from "../../src/lib/academics/choice-rules";

// Task 0162: the counting and copying behind the pupil chooser.

const science = { name: "Science", min: 8, max: 10 };

test("a count outside the category's fewest and most is warned about; inside, or with no limit, it is not", () => {
  expect(limitWarning(7, science)).toBe("fewer than 8 for Science");
  expect([limitWarning(8, science), limitWarning(10, science)]).toEqual([null, null]);
  expect(limitWarning(11, science)).toBe("more than 10 for Science");
  expect([limitWarning(0, null), limitWarning(99, { name: "Art", min: null, max: null })]).toEqual([null, null]);
});

test("copying gives the others the same subjects, adding and removing, but never takes off one that unpublished marks hold", () => {
  const key = choiceKey;
  const chosen = new Set([key("ada", "french"), key("bola", "arabic"), key("chi", "arabic"), key("dan", "arabic")]);
  const bola = { id: "bola", held: [], chosen: ["arabic"] };
  const chi = { id: "chi", held: ["arabic"], chosen: ["arabic"] }; // saved and held: it stays
  const dan = { id: "dan", held: ["arabic"], chosen: [] }; // ticked but not saved: nothing is holding it yet
  const next = copyChoices(chosen, "ada", [bola, chi, dan, { id: "ada", held: [], chosen: [] }], ["french", "arabic"]);
  expect([...next].sort()).toEqual(
    [key("ada", "french"), key("bola", "french"), key("chi", "arabic"), key("chi", "french"), key("dan", "french")].sort(),
  );
  expect(chosen.size).toBe(4); // the set given is not changed
});

test("last session's choices are added to what is ticked, never taken away", () => {
  const chosen = new Set([choiceKey("ada", "arabic")]);
  const next = addPrevious(chosen, [
    { id: "ada", previous: ["french"] },
    { id: "bola", previous: [] },
  ]);
  expect([...next].sort()).toEqual([choiceKey("ada", "arabic"), choiceKey("ada", "french")]);
});
