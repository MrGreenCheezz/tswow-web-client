// 12.19 (09.12): the widget vocabulary's membership test. It answers as FrameXML's case-insensitive parser does, and a
// spelling that is not a member as written is looked up once: the interface load asks it of every XML element.
import assert from "node:assert/strict";
import test from "node:test";
import {
  FRAME_XML_WIDGET_TYPES, canonicalFrameXmlWidgetType,
} from "../dist/code/browser/ui/framexml_compat/FrameXmlTypes.js";

/** Counts how many times `operation` walks the vocabulary's members. */
function walksDuring(operation) {
  const set = FRAME_XML_WIDGET_TYPES;
  const walk = Set.prototype[Symbol.iterator];
  let walks = 0;
  Object.defineProperty(set, Symbol.iterator, {
    configurable: true,
    value() {
      walks += 1;
      return walk.call(this);
    },
  });
  try {
    operation();
  } finally {
    delete set[Symbol.iterator];
  }
  return walks;
}

test("a member is found as written, in any case and with spaces around it", () => {
  for (const name of ["Frame", "Button", "FontString", "GameTooltip", "ScrollingMessageFrame"]) {
    assert.equal(FRAME_XML_WIDGET_TYPES.has(name), true, name);
    assert.equal(FRAME_XML_WIDGET_TYPES.has(name.toUpperCase()), true, name.toUpperCase());
    assert.equal(FRAME_XML_WIDGET_TYPES.has(` ${name.toLowerCase()}\t`), true, `spaced ${name}`);
  }
});

test("what the corpus spells that is not a widget is not a member, however often it is asked", () => {
  for (let round = 0; round < 3; round += 1) {
    for (const name of ["Size", "Anchors", "Layers", "Scripts", "AbsDimension", "Ui", "", "  ", "Frames", "Fram"]) {
      assert.equal(FRAME_XML_WIDGET_TYPES.has(name), false, `${JSON.stringify(name)}, round ${round}`);
    }
  }
});

test("a member as written is answered without walking the vocabulary", () => {
  assert.equal(walksDuring(() => {
    for (let count = 0; count < 50; count += 1) assert.equal(FRAME_XML_WIDGET_TYPES.has("Texture"), true);
  }), 0);
});

test("a spelling that is not a member as written walks the vocabulary once, not once per question", () => {
  const miss = "Probe12-19Miss";
  const cased = "sLiDeR";
  const walks = walksDuring(() => {
    for (let count = 0; count < 200; count += 1) {
      assert.equal(FRAME_XML_WIDGET_TYPES.has(miss), false);
      assert.equal(FRAME_XML_WIDGET_TYPES.has(cased), true);
    }
  });
  assert.equal(walks, 2, "one walk for each of the two spellings");
});

test("a change of the vocabulary is seen by the spellings answered before it", () => {
  const name = "Probe1219Widget";
  const set = FRAME_XML_WIDGET_TYPES;
  assert.equal(set.has(name.toLowerCase()), false);
  try {
    set.add(name);
    assert.equal(set.has(name.toLowerCase()), true, "added: the earlier 'no' is not kept");
    assert.equal(set.has(name), true);
    set.delete(name);
    assert.equal(set.has(name.toLowerCase()), false, "deleted: the earlier 'yes' is not kept");
    assert.equal(set.has(name), false);
  } finally {
    set.delete(name);
  }
});

test("the memo of spellings does not grow past any real corpus", () => {
  // More distinct spellings than the cap; every answer stays right and the early ones are still answered.
  for (let index = 0; index < 5000; index += 1) assert.equal(FRAME_XML_WIDGET_TYPES.has(`Probe1219Element${index}`), false);
  assert.equal(FRAME_XML_WIDGET_TYPES.has("Probe1219Element0"), false);
  assert.equal(FRAME_XML_WIDGET_TYPES.has("checkbutton"), true);
  assert.ok(FRAME_XML_WIDGET_TYPES.answers.size <= 4096, `memo holds ${FRAME_XML_WIDGET_TYPES.answers.size}`);
});

test("the canonical spelling is the vocabulary's own", () => {
  assert.equal(canonicalFrameXmlWidgetType(" checkBUTTON "), "CheckButton");
  assert.equal(canonicalFrameXmlWidgetType("Size"), undefined);
  assert.equal(canonicalFrameXmlWidgetType(""), undefined);
});
