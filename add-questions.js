// Adds the starter questions to the game. Safe to run again: existing ones are skipped.
//   node add-questions.js
// Start the app once first so the database exists. The app also adds missing starter questions when it starts.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { seedQuestions } from './starter-questions.js';

const file = path.join(process.env.DATA_DIR || path.join(import.meta.dirname, 'data'), 'game.db');
if (!fs.existsSync(file)) { console.error('No database yet. Start the app once with "node server.js", then run this again.'); process.exit(1); }
const db = new DatabaseSync(file);
db.exec('PRAGMA busy_timeout = 5000');
const { n, skipped, removed } = seedQuestions(db);
console.log(`Added ${n} questions, skipped ${skipped} already there, removed ${removed} unused old challenges.`);
