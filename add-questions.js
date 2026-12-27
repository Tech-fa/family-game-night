// Adds the starter questions to the game. Safe to run again: existing ones are skipped.
//   node add-questions.js
// Start the app once first so the database exists.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// category: [question, answer, points]
const SETS = {
  'Kids first': [
    ['How many legs does a spider have?', '8', 10],
    ['What is the name of the snowman in Frozen?', 'Olaf', 10],
    ['What is a baby kangaroo called?', 'A joey', 10],
    ['What color do you get when you mix blue and yellow?', 'Green', 10],
    ['Which planet is known as the Red Planet?', 'Mars', 10],
    ['How many days are there in a leap year?', '366', 20],
  ],
  'Food': [
    ['What is the main ingredient in hummus?', 'Chickpeas', 10],
    ['Which fruit wears its seeds on the outside?', 'Strawberry', 10],
    ['Which nut is used to make marzipan?', 'Almonds', 20],
    ['Which country grows the most coffee?', 'Brazil', 20],
    ['Which spice comes from the crocus flower and is one of the most expensive in the world?', 'Saffron', 20],
    ['The croissant is based on an older pastry from which country?', 'Austria', 30],
  ],
  'Around the world': [
    ['What is the smallest country in the world?', 'Vatican City', 10],
    ['What is the capital of Australia?', 'Canberra', 20],
    ['Which big city sits on two continents, Europe and Asia?', 'Istanbul', 20],
    ['Which country has the most lakes?', 'Canada', 20],
    ['Which language has the most native speakers?', 'Mandarin Chinese', 20],
    ['Only two countries have a square flag. Name one.', 'Switzerland or Vatican City', 30],
  ],
  'Movies and music': [
    ["In The Lion King, what is the name of Simba's father?", 'Mufasa', 10],
    ['Freddie Mercury was the lead singer of which band?', 'Queen', 10],
    ['Who released the album Thriller?', 'Michael Jackson', 10],
    ['How many strings does a violin have?', '4', 20],
    ['What was the first full-length movie made entirely with computer animation?', 'Toy Story', 20],
    ['Which famous composer kept writing music after going deaf?', 'Beethoven', 20],
  ],
  'Animals': [
    ['What is a group of lions called?', 'A pride', 10],
    ['Which bird lays the largest egg?', 'The ostrich', 10],
    ['What is the only mammal that can truly fly?', 'The bat', 20],
    ['How many hearts does an octopus have?', '3', 20],
    ['Which animal has cube-shaped poop?', 'The wombat', 30],
  ],
  'Science': [
    ['Which gas do plants take in from the air to make food?', 'Carbon dioxide', 10],
    ['Which star is closest to Earth?', 'The Sun', 20],
    ['What is the largest organ of the human body?', 'The skin', 20],
    ['Which planet is the hottest?', 'Venus', 30],
    ['How many bones does an adult human have?', '206', 30],
  ],
  'History and sports': [
    ['Who was the first person to walk on the Moon?', 'Neil Armstrong', 10],
    ['Who painted the Mona Lisa?', 'Leonardo da Vinci', 10],
    ['How many rings are on the Olympic flag?', '5', 10],
    ['In tennis, what word is used for a score of zero?', 'Love', 10],
    ['In what year did the Berlin Wall fall?', '1989', 20],
    ['Which of the Seven Wonders of the Ancient World is still standing?', 'The Great Pyramid of Giza', 20],
    ['How long is a marathon, to the nearest kilometer?', '42 km (about 26 miles)', 30],
  ],
  'Challenge': [
    ['Cookie face: one player per team. Move a cookie from your forehead to your mouth without using your hands.', 'First to eat the cookie wins', 20],
    ['Cup tower: two players per team. Build the tallest tower of cups you can in 60 seconds.', 'Tallest tower standing when time is up wins', 20],
    ['Line up: ten players per team. Line up by birthday, January to December, without talking.', 'First team in the right order wins', 20],
    ['Act it out: one player acts like a family member. Their team has 60 seconds to guess who.', 'Points for a correct guess. Then the other team has a turn', 20],
    ['Hum it: one player hums a famous song. Their team has 30 seconds to name it.', 'Points for a correct guess. Then the other team has a turn', 20],
  ],
  'Final question': [
    ['Counting its overseas territories, which country covers the most time zones?', 'France, with 12', 50],
    ['How many keys are on a standard piano?', '88', 50],
  ],
};

const file = path.join(process.env.DATA_DIR || path.join(import.meta.dirname, 'data'), 'game.db');
if (!fs.existsSync(file)) { console.error('No database yet. Start the app once with "node server.js", then run this again.'); process.exit(1); }
const db = new DatabaseSync(file);
db.exec('PRAGMA busy_timeout = 5000; BEGIN IMMEDIATE');
const has = db.prepare('SELECT 1 FROM questions WHERE prompt=?'), add = db.prepare('INSERT INTO questions (category,prompt,answer,points) VALUES (?,?,?,?)');
let n = 0, skipped = 0;
for (const [category, list] of Object.entries(SETS)) for (const [prompt, answer, points] of list) {
  if (has.get(prompt)) { skipped++; continue; }
  add.run(category, prompt, answer, points); n++;
}
db.exec('COMMIT');
console.log(`Added ${n} questions, skipped ${skipped} already there.`);
