// Online SQLite backup (consistent while the relayer runs).
//   docker compose exec -T relayer node scripts-backup.mjs /data/backup/relayer-<stamp>.sqlite
import { DatabaseSync, backup } from "node:sqlite";
const out = process.argv[2];
if (!out) { console.error("usage: scripts-backup.mjs <dest>"); process.exit(1); }
const db = new DatabaseSync(`${process.env.ME_DATA_DIR ?? "/data/"}relayer.sqlite`);
await backup(db, out);
db.close();
console.log("backup", out);
