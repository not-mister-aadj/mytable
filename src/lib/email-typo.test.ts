import { test } from "node:test";
import assert from "node:assert/strict";
import { blockedEmailTypo, suggestEmailFix } from "./email-typo";

test("suggestEmailFix: typos of known providers get the real address", () => {
  assert.equal(suggestEmailFix("naomi@gmsil.com"), "naomi@gmail.com");
  assert.equal(suggestEmailFix("a@gmai.com"), "a@gmail.com");
  assert.equal(suggestEmailFix("a@hotmail.coma"), "a@hotmail.com");
  assert.equal(suggestEmailFix("a@hotmal.nl"), "a@hotmail.nl");
  assert.equal(suggestEmailFix("a@gmail.nl"), "a@gmail.com");
  assert.equal(suggestEmailFix("a@gmailcom"), "a@gmail.com");
  assert.equal(suggestEmailFix("a@zigo.nl"), "a@ziggo.nl");
  assert.equal(suggestEmailFix(" A@Gamil.com "), "a@gmail.com");
});

test("suggestEmailFix: real addresses are left alone", () => {
  for (const ok of ["a@gmail.com", "a@hotmail.co.uk", "a@live.nl", "a@mail.com", "a@email.com", "a@ymail.com", "m@xs4smit.nl", "a@student.uva.nl", "a@mytable.club", "a@me.com"]) {
    assert.equal(suggestEmailFix(ok), null, ok);
  }
});

test("blockedEmailTypo: only typos of the big providers are refused", () => {
  assert.equal(blockedEmailTypo("naomi@gmsil.com"), "naomi@gmail.com");
  assert.equal(blockedEmailTypo("a@outlok.com"), "a@outlook.com");
  assert.equal(blockedEmailTypo("a@zigo.nl"), null);
  assert.equal(blockedEmailTypo("a@gmail.com"), null);
});
