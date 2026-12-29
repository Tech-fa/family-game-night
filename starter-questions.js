// Starter questions. The app adds any that are missing when it starts.
// Safe to run again: existing prompts are skipped.
// Challenge prompts that are no longer in the list are removed only if they were never asked.

export const OLD_CHALLENGES = [
  'Cookie face: one player per team. Move a cookie from your forehead to your mouth without using your hands.',
  'Cup tower: two players per team. Build the tallest tower of cups you can in 60 seconds.',
  'Line up: ten players per team. Line up by birthday, January to December, without talking.',
  'Act it out: one player acts like a family member. Their team has 60 seconds to guess who.',
  'Hum it: one player hums a famous song. Their team has 30 seconds to name it.',
];

// category: [question, answer, points]
export const SETS = {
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
  'General knowledge': [
    ['How many continents are there?', '7', 10],
    ['What is the largest ocean on Earth?', 'The Pacific Ocean', 10],
    ['What is the capital of France?', 'Paris', 10],
    ['How many days are there in a week?', '7', 10],
    ['What do bees make?', 'Honey', 10],
    ['How many hours are in a day?', '24', 10],
    ['What is the freezing point of water in Celsius?', '0', 20],
    ['What is the tallest animal in the world?', 'The giraffe', 20],
    ['How many sides does a hexagon have?', '6', 20],
    ['What is the hardest natural substance on Earth?', 'Diamond', 30],
  ],
  'Shia Islam': [
    ['Who is the first Imam in Twelver Shia Islam?', 'Imam Ali ibn Abi Talib', 10],
    ['In which city is the shrine of Imam Ali?', 'Najaf', 10],
    ['In which city is the shrine of Imam Husayn?', 'Karbala', 10],
    ['On which day of Muharram is Ashura commemorated?', 'The 10th', 10],
    ['Who was the father of Imam Husayn?', 'Imam Ali', 10],
    ['What title meaning Commander of the Faithful is often used for Imam Ali?', "Amir al-Mu'minin", 20],
    ['How many Imams do Twelver Shia Muslims follow?', '12', 20],
    ['Who is the twelfth Imam in Twelver Shia Islam?', 'Imam Muhammad al-Mahdi', 20],
    ['In which battle was Imam Husayn martyred?', 'The Battle of Karbala', 20],
    ['What does Arbaeen commemorate?', 'The 40th day after the martyrdom of Imam Husayn', 30],
  ],
  'Lebanese culture': [
    ['What is the capital of Lebanon?', 'Beirut', 10],
    ['Which tree is the symbol of Lebanon and appears on the flag?', 'The cedar', 10],
    ['What sea lies on the western coast of Lebanon?', 'The Mediterranean Sea', 10],
    ['What is the Lebanese dish of parsley, bulgur, tomato, and mint called?', 'Tabbouleh', 10],
    ['What is the chickpea and tahini dip called?', 'Hummus', 10],
    ['What is strained yogurt called in Lebanese cooking?', 'Labneh', 20],
    ['What is the thyme flatbread often eaten for breakfast called?', 'Manakish', 20],
    ['What is kibbeh usually made with?', 'Bulgur and minced meat', 20],
    ['In which city are the Roman temples of Baalbek?', 'Baalbek', 20],
    ['What is the currency of Lebanon?', 'The Lebanese pound', 30],
  ],
  'Challenge': [
    ['Bottle flip: one player per team. Flip a bottle and land it standing up. First team to land it wins.', 'First team to land the bottle wins', 20],
    ['Cookie on the forehead: one player per team. Move a cookie from your forehead to your mouth without using your hands.', 'First to eat the cookie wins', 20],
    ['Line up: 10 people stand in a row by the day of their birth, January 1 to December 31, regardless of age, without talking.', 'First team in the right order wins', 20],
    ['Don\'t laugh: one player from each team faces the other. No touching. Take turns trying to make the other person laugh. The first to laugh loses.', 'The team whose player does not laugh wins', 20],
    ['Whisper: the host whispers a short phrase to one player on each team. They whisper it down the line. First team to say the phrase correctly wins.', 'First team to say the phrase correctly wins', 20],
  ],
  'Final question': [
    ['Counting its overseas territories, which country covers the most time zones?', 'France, with 12', 50],
    ['How many keys are on a standard piano?', '88', 50],
  ],
};

export function seedQuestions(db) {
  const has = db.prepare('SELECT 1 FROM questions WHERE prompt=?');
  const add = db.prepare('INSERT INTO questions (category,prompt,answer,points) VALUES (?,?,?,?)');
  const drop = db.prepare('DELETE FROM questions WHERE prompt=? AND used=0 AND category=?');
  let n = 0, skipped = 0, removed = 0;
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const prompt of OLD_CHALLENGES) removed += drop.run(prompt, 'Challenge').changes;
    for (const [category, list] of Object.entries(SETS)) for (const [prompt, answer, points] of list) {
      if (has.get(prompt)) { skipped++; continue; }
      add.run(category, prompt, answer, points); n++;
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return { n, skipped, removed };
}
