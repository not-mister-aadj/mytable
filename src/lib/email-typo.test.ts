import { test } from "node:test";
import assert from "node:assert/strict";
import { blockedEmailTypo, suggestEmailFix } from "./email-typo";

test("suggestEmailFix: typos of known providers get the real address", () => {
  assert.equal(suggestEmailFix("naomi@gmsil.com"), "naomi@gmail.com");
  assert.equal(suggestEmailFix("a@gmai.com"), "a@gmail.com");
  assert.equal(suggestEmailFix("a@hotmail.coma"), "a@hotmail.com");
  assert.equal(suggestEmailFix("a@hotmal.nl"), "a@hotmail.nl");
  assert.equal(suggestEmailFix("a@zigo.nl"), "a@ziggo.nl");
  assert.equal(suggestEmailFix("a@icloud.con"), "a@icloud.com");
  assert.equal(suggestEmailFix("test@gmi.co"), "test@gmail.com");
  assert.equal(suggestEmailFix(" A@Gamil.com "), "a@gmail.com");
});

test("suggestEmailFix: real addresses are left alone", () => {
  for (const ok of ["a@gmail.com", "a@hotmail.nl", "a@live.nl", "a@ziggo.nl", "d@hslnet.nl", "h@mail.ru", "a@gmx.net", "a@caiway.net", "m@xs4smit.nl", "a@student.uva.nl", "a@neto.pt", "a@besquare.social", "a@mytable.club", "a@me.com"]) {
    assert.equal(suggestEmailFix(ok), null, ok);
  }
});

test("blockedEmailTypo: only the fixed list of big-provider typos is refused", () => {
  assert.equal(blockedEmailTypo("naomi@gmsil.com"), "naomi@gmail.com");
  assert.equal(blockedEmailTypo("a@uahoo.com"), "a@yahoo.com");
  assert.equal(blockedEmailTypo("a@zigo.nl"), null);
  assert.equal(blockedEmailTypo("a@gmail.com"), null);
});
