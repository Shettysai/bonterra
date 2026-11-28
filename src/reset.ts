import { reset } from "./db.js";
const args = process.argv.slice(2);
if (args.length !== 2 || args[0] !== "--db") {
  console.error(
    "Usage: npm run reset -- --db ./assistance.sqlite3 (replaces all exercise data)",
  );
  process.exit(1);
}
reset(args[1]);
console.error(`Seeded synthetic fixtures in ${args[1]}`);
