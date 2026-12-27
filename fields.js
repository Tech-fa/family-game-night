// The public form. Edit, add or remove questions here, then restart.
// tally: true  -> short answers, counted up for Family Feud
// quiz         -> how a personal answer turns into a trivia question
export const AGES = ['Under 12', '12 to 17', '18 to 35', '36 to 55', '56 and over'];

export const SECTIONS = [
  { title: 'About you', hint: 'These become "Who is it?" questions. Skip any you like.', fields: [
    { key: 'secret_fact', label: "What's something most of the family doesn't know about you?", long: true, quiz: 'Who told us this about themselves?' },
    { key: 'funny_story', label: "What's a funny or embarrassing story you're happy to share?", long: true, quiz: 'Whose story is this?' },
    { key: 'first_job', label: 'What was your first job, or what did you want to be as a kid?', quiz: 'Whose first job or childhood dream job was this?' },
    { key: 'talent', label: 'Do you have a hidden talent?', quiz: 'Whose hidden talent is this?' },
    { key: 'memory', label: "What's your favorite family memory?", long: true, quiz: 'Whose favorite family memory is this?' },
    { key: 'song', label: 'Which song always gets you singing or dancing?', quiz: 'Whose favorite song is this?' },
  ] },
  { title: 'Two truths and a lie', hint: 'Make the lie believable.', fields: [
    { key: 'truth1', label: 'First truth' },
    { key: 'truth2', label: 'Second truth' },
    { key: 'lie', label: 'The lie' },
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
