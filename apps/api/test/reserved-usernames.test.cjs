const test = require("node:test");
const assert = require("node:assert/strict");
const { isReservedUsername } = require("../dist/common/reserved-usernames.js");

test("celebrities, social networks and staff names are unavailable, also when disguised", () => {
  for (const name of ["facebook", "my_facebook", "faceb00k", "lnstagram", "1nstagram", "tik_tok", "youtuube", "whatsapp_help", "wasl_team", "ahmad_official",
    "messi", "messi_10", "real_messi", "ronaldo7", "leo_messi", "mo_salah", "elon_musk", "e1on_musk", "nancy_ajram", "amr_diab", "fairuz", "abo_flah", "admin1", "support", "123456", "_____"]) {
    assert.equal(isReservedUsername(name), true, name);
  }
});

test("ordinary names stay available", () => {
  for (const name of ["abo_samra", "abo_samra_up", "mahmoud_alaya", "ahmad_alami", "louay_najjar", "sara_homsi", "mona_shami", "mohamed_ali", "salahuddin", "ahmad_salah",
    "nancy_haddad", "omar1990", "khaled_99", "steamer_joe", "applepie", "rana_trabelsi", "yasmin_k", "hadi_sami", "ali_hassan", "mustafa_kemal", "ragheb_k", "shahida", "samir77"]) {
    assert.equal(isReservedUsername(name), false, name);
  }
});
