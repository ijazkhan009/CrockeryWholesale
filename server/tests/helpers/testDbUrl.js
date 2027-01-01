require("dotenv").config();

// Tests run against a "crockery_test" Postgres schema on the same Supabase
// database as dev/prod — isolated purely by schema name, the same way
// test.db used to isolate the old SQLite setup from dev.db.
function toTestSchema(url) {
  if (!url) return url;
  return /schema=[^&]+/.test(url)
    ? url.replace(/schema=[^&]+/, "schema=crockery_test")
    : `${url}${url.includes("?") ? "&" : "?"}schema=crockery_test`;
}

module.exports = {
  testDatabaseUrl: toTestSchema(process.env.DATABASE_URL),
  testDirectUrl: toTestSchema(process.env.DIRECT_URL),
};
