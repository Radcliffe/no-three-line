const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const { projectRoot, startApp } = require("./helpers/app-harness");

test("code query parameter loads its grid, symmetry, and cells", () => {
  const elements = startApp("?code=o3545011706672324");
  assert.equal(elements.gridSize.value, "8");
  assert.equal(elements.symmetry.value, "rot4");
  assert.equal(elements.activeCount.textContent, "16");
  assert.equal(elements.configurationCode.value, "o3545011706672324");
  assert.equal(elements.codeStatus.textContent, "Loaded 8 × 8 configuration.");
  assert.equal(elements.codeStatus.classList.contains("error"), false);
  assert.equal(elements.undoBtn.disabled, true);
  assert.equal(elements.redoBtn.disabled, true);
  assert.equal(elements.copyLinkBtn.disabled, false);
  assert.equal(elements.__createdButtons(), 64);
  assert.equal(
    elements.grid.children.filter((cell) => cell.classList.contains("active")).length,
    16,
  );
});

test("loading a same-size configuration reuses the existing grid", () => {
  const elements = startApp("?code=o3545011706672324");
  const firstCell = elements.grid.children[0];
  elements.configurationCode.value = "o2423670617014535";
  elements.loadCodeBtn.dispatch("click");
  assert.equal(elements.grid.children[0], firstCell);
  assert.equal(elements.activeCount.textContent, "16");
  assert.equal(elements.configurationCode.value, "o2423670617014535");
});

test("a large-grid edit only patches cells whose display state changed", () => {
  const elements = startApp("");
  elements.gridSize.value = "90";
  elements.gridSize.dispatch("change");
  assert.equal(elements.grid.children.length, 8100);
  for (const cell of elements.grid.children) cell.setAttributeCount = 0;

  elements.grid.dispatch("click", { target: elements.grid.children[0] });
  const updatedCells = elements.grid.children.filter(
    (cell) => cell.setAttributeCount > 0,
  );
  assert.equal(updatedCells.length, 1);
  assert.equal(updatedCells[0], elements.grid.children[0]);
});

test("URL-encoded symmetry punctuation is decoded before loading", () => {
  const elements = startApp("?code=%2B010212");
  assert.equal(elements.gridSize.value, "3");
  assert.equal(elements.symmetry.value, "ort2");
  assert.equal(elements.configurationCode.value, "+010212");
});

test("orbit-aware marking scales to the largest bundled configuration", () => {
  const source = fs.readFileSync(
    path.join(projectRoot, "optimal-solutions.generated.js"),
    "utf8",
  );
  const context = vm.createContext({});
  vm.runInContext(`${source}\nthis.solutions = optimalSolutions;`, context);
  const size = Math.max(...Object.keys(context.solutions).map(Number));
  const code = context.solutions[size];
  let descriptions = 0;
  const elements = startApp(`?code=${encodeURIComponent(code)}`, {
    configureCodec(codec) {
      const original = codec.LineIndex.prototype.describeLine;
      codec.LineIndex.prototype.describeLine = function (...args) {
        descriptions++;
        return original.apply(this, args);
      };
    },
  });
  assert.equal(elements.gridSize.value, String(size));
  assert.equal(elements.activeCount.textContent, String(2 * size));
  assert.equal(elements.configurationCode.value, code);
  assert.equal(descriptions, 0, "loading should not calculate explanations");
  const blocked = elements.grid.children.find((cell) => cell.classList.contains("blocked"));
  elements.grid.dispatch("pointerover", { target: blocked });
  assert.ok(descriptions > 0);
  assert.equal(elements.lineExplanation.classList.contains("visible"), true);
  const afterHover = descriptions;
  elements.grid.dispatch("pointerout", { target: blocked });
  elements.grid.dispatch("focusin", { target: blocked });
  assert.equal(descriptions, afterHover, "focus should reuse the hover explanation");
});

test("an invalid code query reports an error without changing the default grid", () => {
  const elements = startApp("?code=bad");
  assert.equal(elements.gridSize.value, "3");
  assert.equal(elements.grid.children.length, 9);
  assert.equal(elements.activeCount.textContent, "0");
  assert.match(elements.codeStatus.textContent, /unknown symmetry character/);
  assert.equal(elements.codeStatus.classList.contains("error"), true);
});

test("move prevention cannot be bypassed by symmetry-generated cells", () => {
  const elements = startApp("");
  elements.symmetry.value = "rot2";
  elements.symmetry.dispatch("change");

  const center = elements.grid.children.find(
    (cell) => cell.dataset.row === "1" && cell.dataset.col === "1",
  );
  const corner = elements.grid.children.find(
    (cell) => cell.dataset.row === "0" && cell.dataset.col === "0",
  );
  elements.grid.dispatch("click", { target: center });
  assert.equal(corner.disabled, true);
  assert.equal(corner.classList.contains("blocked"), true);
  elements.grid.dispatch("click", { target: corner });

  assert.equal(elements.activeCount.textContent, "1");
  assert.equal(elements.lineWarning.classList.contains("visible"), false);
  assert.equal(corner.classList.contains("active"), false);
});

test("changing symmetry refreshes orbit-aware illegal cells", () => {
  const elements = startApp("");
  const center = elements.grid.children.find(
    (cell) => cell.dataset.row === "1" && cell.dataset.col === "1",
  );
  const corner = elements.grid.children.find(
    (cell) => cell.dataset.row === "0" && cell.dataset.col === "0",
  );
  elements.grid.dispatch("click", { target: center });
  assert.equal(corner.disabled, false);

  elements.symmetry.value = "rot2";
  elements.symmetry.dispatch("change");
  assert.equal(corner.disabled, true);
  assert.match(corner.attributes.get("aria-label"), /symmetry orbit/);
  elements.grid.dispatch("pointerover", { target: corner });
  const oppositeCorner = elements.grid.children.find(
    (cell) => cell.dataset.row === "2" && cell.dataset.col === "2",
  );
  assert.equal(oppositeCorner.classList.contains("orbit-explained"), true);
  assert.match(elements.lineExplanation.textContent, /outlined symmetry orbit/);
});

test("lazy orbit explanations are shared and invalidated by state changes", () => {
  let explanations = 0;
  const elements = startApp("", {
    configureCodec(codec) {
      const original = codec.LineIndex.prototype.findViolationLinesAfterAdding;
      codec.LineIndex.prototype.findViolationLinesAfterAdding = function (...args) {
        explanations++;
        return original.apply(this, args);
      };
    },
  });
  const center = elements.__cellAt(1, 1);
  const corner = elements.__cellAt(0, 0);
  const opposite = elements.__cellAt(2, 2);
  const hoverCorner = () => elements.grid.dispatch("pointerover", { target: corner });
  elements.grid.dispatch("click", { target: center });
  elements.symmetry.value = "rot2";
  elements.symmetry.dispatch("change");
  assert.equal(explanations, 0);
  hoverCorner();
  assert.equal(explanations, 1);
  elements.grid.dispatch("focusin", { target: opposite });
  assert.equal(explanations, 1, "orbit members should share an explanation");
  assert.equal(center.classList.contains("line-source"), true);

  elements.symmetry.value = "iden";
  elements.symmetry.dispatch("change");
  hoverCorner();
  assert.equal(elements.lineExplanation.classList.contains("visible"), false);
  elements.symmetry.value = "rot2";
  elements.symmetry.dispatch("change");
  hoverCorner();
  assert.equal(explanations, 2);

  elements.disableBlockedCells.checked = false;
  elements.disableBlockedCells.dispatch("change");
  hoverCorner();
  assert.equal(elements.lineExplanation.classList.contains("visible"), false);
  elements.disableBlockedCells.checked = true;
  elements.disableBlockedCells.dispatch("change");
  hoverCorner();
  assert.equal(explanations, 3);

  elements.grid.dispatch("click", { target: center });
  hoverCorner();
  assert.equal(elements.lineExplanation.classList.contains("visible"), false);
  elements.undoBtn.dispatch("click");
  hoverCorner();
  assert.equal(explanations, 4);
  assert.equal(center.classList.contains("line-source"), true);
});

test("violating-point explanations are lazy and refresh after editing", () => {
  let descriptions = 0;
  const elements = startApp("", {
    configureCodec(codec) {
      const original = codec.LineIndex.prototype.describeLine;
      codec.LineIndex.prototype.describeLine = function (...args) {
        descriptions++;
        return original.apply(this, args);
      };
    },
  });
  elements.disableBlockedCells.checked = false;
  elements.disableBlockedCells.dispatch("change");
  for (let col = 0; col < 3; col++) {
    elements.grid.dispatch("click", { target: elements.__cellAt(0, col) });
  }
  assert.equal(descriptions, 0);
  elements.grid.dispatch("focusin", { target: elements.__cellAt(0, 1) });
  assert.equal(descriptions, 1);
  assert.match(elements.lineExplanation.textContent, /This point belongs to a violating line/);
  for (let col = 0; col < 3; col++) {
    assert.equal(elements.__cellAt(0, col).classList.contains("line-source"), true);
  }
  elements.grid.dispatch("click", { target: elements.__cellAt(0, 2) });
  elements.grid.dispatch("focusin", { target: elements.__cellAt(0, 1) });
  assert.equal(elements.lineExplanation.classList.contains("visible"), false);
  assert.equal(descriptions, 1);
});

test("line violation highlights can be hidden and are enabled by default", () => {
  const elements = startApp("");
  const cellAt = (row, col) => elements.grid.children.find(
    (cell) => cell.dataset.row === String(row) && cell.dataset.col === String(col),
  );
  elements.disableBlockedCells.checked = false;
  elements.disableBlockedCells.dispatch("change");
  elements.grid.dispatch("click", { target: cellAt(0, 0) });
  elements.grid.dispatch("click", { target: cellAt(0, 1) });
  elements.grid.dispatch("click", { target: cellAt(0, 2) });

  assert.equal(elements.showLineViolations.checked, true);
  assert.equal(cellAt(0, 0).classList.contains("line-hit"), true);
  assert.equal(elements.lineWarning.classList.contains("visible"), true);

  elements.showLineViolations.checked = false;
  elements.showLineViolations.dispatch("change");
  assert.equal(cellAt(0, 0).classList.contains("line-hit"), false);
  assert.equal(elements.lineWarning.classList.contains("visible"), false);
  elements.grid.dispatch("pointerover", { target: cellAt(0, 0) });
  assert.equal(elements.lineExplanation.classList.contains("visible"), false);

  elements.showLineViolations.checked = true;
  elements.showLineViolations.dispatch("change");
  assert.equal(cellAt(0, 0).classList.contains("line-hit"), true);
  assert.equal(elements.lineWarning.classList.contains("visible"), true);
});

test("active cells turn green when a player reaches an optimal solution", () => {
  const elements = startApp("");
  const cellAt = (row, col) => elements.grid.children.find(
    (cell) => cell.dataset.row === String(row) && cell.dataset.col === String(col),
  );
  const optimalCells = [[0, 0], [0, 1], [1, 0], [1, 2], [2, 1], [2, 2]];

  for (const [row, col] of optimalCells) {
    elements.grid.dispatch("click", { target: cellAt(row, col) });
  }

  assert.equal(elements.activeCount.textContent, "6");
  assert.equal(elements.grid.classList.contains("optimal"), true);

  elements.grid.dispatch("click", { target: cellAt(0, 0) });
  assert.equal(elements.grid.classList.contains("optimal"), false);
});

test("showing a bundled optimal solution turns its active cells green", () => {
  const elements = startApp("", { solutions: { 3: "x010212" } });

  elements.solutionBtn.dispatch("click");

  assert.equal(elements.activeCount.textContent, "6");
  assert.equal(elements.grid.classList.contains("optimal"), true);
});

test("optimal solution information includes known discoverer and date", () => {
  const code = "o2423670617014535";
  const elements = startApp(`?code=${code}`, {
    solutions: { 8: code },
    attributions: {
      8: { discoverer: "H. E. Dudeney", date: "November 7, 1906" },
    },
  });
  assert.equal(elements.solutionBtn.disabled, false);
  assert.equal(elements.solutionPanel.classList.contains("visible"), true);
  assert.match(elements.solutionText.textContent, /8 × 8: 16 points/);
  assert.match(elements.solutionText.textContent, /90° rotational symmetry/);
  assert.match(elements.solutionText.textContent, /Discoverer: H\. E\. Dudeney/);
  assert.match(elements.solutionText.textContent, /Date: November 7, 1906/);
  assert.doesNotMatch(elements.solutionText.textContent, /maximum possible/);

  elements.gridSize.value = "71";
  elements.gridSize.dispatch("change");
  assert.equal(elements.solutionBtn.disabled, true);
  assert.match(elements.solutionText.textContent, /No bundled 142-point optimal solution/);
});

test("optimal solution information omits an unavailable discoverer", () => {
  const code = "x010212";
  const elements = startApp(`?code=${code}`, {
    solutions: { 3: code },
    attributions: { 3: { date: "By 1975" } },
  });
  assert.doesNotMatch(elements.solutionText.textContent, /Discoverer:/);
  assert.match(elements.solutionText.textContent, /Date: By 1975/);
});

test("every bundled solution has a dated attribution summary", () => {
  const context = vm.createContext({});
  const solutionSource = fs.readFileSync(
    path.join(projectRoot, "optimal-solutions.generated.js"),
    "utf8",
  );
  const attributionSource = fs.readFileSync(
    path.join(projectRoot, "optimal-solution-attributions.js"),
    "utf8",
  );
  vm.runInContext(
    `${solutionSource}\n${attributionSource}\n` +
      `this.solutions = optimalSolutions; this.attributions = optimalSolutionAttributions;`,
    context,
  );
  const documentedDates = new Map(
    fs.readFileSync(path.join(projectRoot, "ATTRIBUTION.md"), "utf8")
      .split("\n")
      .filter((line) => /^\| \d+ \|/.test(line))
      .map((line) => {
        const columns = line.split("|").map((column) => column.trim());
        return [columns[1], columns[4]];
      }),
  );
  for (const size of Object.keys(context.solutions)) {
    assert.match(context.attributions[size]?.date ?? "", /\S/, `missing app attribution for size ${size}`);
    assert.match(documentedDates.get(size) ?? "", /\S/, `missing documented attribution for size ${size}`);
    assert.equal(
      context.attributions[size]?.date,
      documentedDates.get(size),
      `size ${size}`,
    );
  }
});

test("the app displays its copyright and repository link", () => {
  const html = fs.readFileSync(path.join(projectRoot, "index.html"), "utf8");
  assert.match(html, /Copyright © 2026 David Radcliffe/);
  assert.match(html, /https:\/\/github\.com\/Radcliffe\/no-three-line\//);
  assert.match(html, />Radcliffe\/no-three-line</);
});

test("hovering a blocked cell highlights and explains its responsible line", () => {
  const elements = startApp("");
  const cellAt = (row, col) => elements.grid.children.find(
    (cell) => cell.dataset.row === String(row) && cell.dataset.col === String(col),
  );
  elements.grid.dispatch("click", { target: cellAt(0, 0) });
  elements.grid.dispatch("click", { target: cellAt(2, 2) });
  const blockedCenter = cellAt(1, 1);
  elements.grid.dispatch("pointerover", { target: blockedCenter });

  assert.match(elements.lineExplanation.textContent, /highlighted line/);
  assert.equal(blockedCenter.classList.contains("line-explained"), true);
  assert.equal(cellAt(0, 0).classList.contains("line-source"), true);
  assert.equal(cellAt(2, 2).classList.contains("line-source"), true);

  elements.grid.dispatch("pointerout", { target: blockedCenter });
  assert.match(elements.lineExplanation.textContent, /Hover over a gray or red cell/);
  assert.equal(blockedCenter.classList.contains("line-explained"), false);
});

test("board changes synchronize the URL and can be undone and redone", () => {
  const code = "o3545011706672324";
  const elements = startApp(`?theme=light&code=${code}`);
  const activeCell = elements.grid.children.find((cell) =>
    cell.classList.contains("active"),
  );

  elements.grid.dispatch("click", { target: activeCell });
  assert.equal(new URL(elements.__window.location.href).searchParams.get("code"), null);
  assert.equal(
    new URL(elements.__window.location.href).searchParams.get("theme"),
    "light",
  );
  assert.equal(elements.undoBtn.disabled, false);
  assert.equal(elements.redoBtn.disabled, true);

  elements.undoBtn.dispatch("click");
  assert.equal(elements.activeCount.textContent, "16");
  assert.equal(
    new URL(elements.__window.location.href).searchParams.get("code"),
    code,
  );
  assert.equal(elements.redoBtn.disabled, false);

  elements.redoBtn.dispatch("click");
  assert.equal(elements.activeCount.textContent, "12");
  assert.equal(new URL(elements.__window.location.href).searchParams.get("code"), null);
});

test("copy link writes the synchronized URL to the clipboard", async () => {
  const elements = startApp("?code=o3545011706672324");
  await elements.copyLinkBtn.dispatch("click");
  assert.deepEqual(elements.__clipboardWrites, [elements.__window.location.href]);
  assert.equal(elements.codeStatus.textContent, "Link copied.");
});

test("copy link falls back when the modern clipboard API is unavailable", async () => {
  const elements = startApp(
    "?code=o3545011706672324",
    { clipboardFails: true },
  );
  await elements.copyLinkBtn.dispatch("click");
  assert.deepEqual(elements.__clipboardWrites, [elements.__window.location.href]);
  assert.equal(elements.codeStatus.textContent, "Link copied.");
  assert.equal(elements.codeStatus.classList.contains("error"), false);
});

test("keyboard shortcuts undo and redo outside form controls", () => {
  const elements = startApp("");
  const cell = elements.grid.children[0];
  elements.grid.dispatch("click", { target: cell });
  let prevented = 0;

  elements.__window.dispatch("keydown", {
    ctrlKey: true,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    key: "z",
    target: { tagName: "BODY" },
    preventDefault() { prevented++; },
  });
  assert.equal(elements.activeCount.textContent, "0");

  elements.__window.dispatch("keydown", {
    ctrlKey: true,
    metaKey: false,
    altKey: false,
    shiftKey: true,
    key: "z",
    target: { tagName: "BODY" },
    preventDefault() { prevented++; },
  });
  assert.equal(elements.activeCount.textContent, "1");
  assert.equal(prevented, 2);
});
