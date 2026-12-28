// The public form. Edit, add or remove questions here, then restart.
// tally: true  -> short answers, counted up for Family Feud
// quiz         -> how a personal answer turns into a trivia question
export const AGES = ['Under 12', '12 to 17', '18 to 35', '36 to 55', '56 and over'];

export const SECTIONS = [
  { title: 'About you', hint: 'These become "Who is it?" questions. Skip any you like.', fields: [
    { key: 'kid_name', label: 'What were you called as a kid?', quiz: 'Who was called this as a kid?' },
    { key: 'kid_trouble', label: 'What did you get in trouble for as a kid?', long: true, quiz: 'Who got in trouble for this?' },
    { key: 'habit', label: 'What is something you do that the family always teases you for?', quiz: 'Who does this?' },
    { key: 'secret_fact', label: "What's something most of the family doesn't know about you?", long: true, quiz: 'Who told us this about themselves?' },
    { key: 'funny_story', label: "What's a funny or embarrassing story you're happy to share?", long: true, quiz: 'Whose story is this?' },
    { key: 'talent', label: 'Do you have a hidden talent? Brag a little.', quiz: 'Whose hidden talent is this?' },
    { key: 'memory', label: "What's a family moment you still laugh about?", long: true, quiz: 'Whose family memory is this?' },
  ] },
  { title: 'Family survey', hint: 'Short answers, a word or a name. We count these for Family Feud.', fields: [
    { key: 'late', label: 'Who in the family is always late?', tally: true },
    { key: 'funniest', label: 'Who is the funniest?', tally: true },
    { key: 'loudest', label: 'Who is the loudest?', tally: true },
    { key: 'cook', label: 'Who is the best cook?', tally: true },
    { key: 'dish', label: 'Which dish has to be at every family gathering?', tally: true },
    { key: 'argue', label: 'What does the family argue about most?', tally: true },
    { key: 'phrase', label: 'What phrase do you hear most at family gatherings?', tally: true },
  ] },
];
export const FIELDS = SECTIONS.flatMap(s => s.fields);
